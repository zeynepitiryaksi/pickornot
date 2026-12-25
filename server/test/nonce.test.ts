import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { InvalidSaltError, NONCE_DOMAIN, deriveNonce, parseSalt } from "../src/nonce.js";
import { normalizePhone } from "../src/phone.js";

interface Vectors {
  domain: string;
  vectors: Array<{ name: string; e164: string; salt: string; nonce: string }>;
  equivalentInputs: Array<{ e164: string; server: string[]; web: unknown[] }>;
}

/** Web testi de AYNI dosyayı okur: iki taraf aynı numarayı ve aynı hash'i üretmeli. */
const V = JSON.parse(
  readFileSync(new URL("../../docs/test-vectors/nonce-v1.json", import.meta.url), "utf8"),
) as Vectors;

describe("nonce türetme (ortak test vektörü)", () => {
  it("alan ayırıcı belgedekiyle aynı", () => {
    expect(NONCE_DOMAIN).toBe(V.domain);
  });

  it.each(V.vectors)("$name: sunucu vektördeki nonce'u üretir", ({ e164, salt, nonce }) => {
    expect(deriveNonce(e164, salt)).toBe(nonce);
    expect(nonce).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each(V.equivalentInputs)("farklı yazımlar aynı E.164'e normalleşir: $e164", ({ e164, server }) => {
    for (const input of server) expect(normalizePhone(input)).toBe(e164);
  });

  it("farklı numara ya da farklı salt farklı nonce verir", () => {
    expect(new Set(V.vectors.map((v) => v.nonce)).size).toBe(V.vectors.length);
  });
});

describe("parseSalt", () => {
  it("64 karakter hex kabul eder ve küçük harfe çevirir", () => {
    expect(parseSalt("AB".repeat(32))).toBe("ab".repeat(32));
  });

  it.each([
    ["kısa", "abcd"],
    ["uzun", "a".repeat(65)],
    ["hex olmayan", "g".repeat(64)],
    ["boş", ""],
    ["metin değil", 12345 as unknown],
    ["yok", undefined],
  ])("geçersiz salt reddedilir: %s", (_n, v) => {
    expect(() => parseSalt(v)).toThrow(InvalidSaltError);
  });

  it("büyük ve küçük harfli aynı salt aynı nonce'u verir", () => {
    const e164 = "+905550001111";
    expect(deriveNonce(e164, parseSalt("AB".repeat(32)))).toBe(deriveNonce(e164, parseSalt("ab".repeat(32))));
  });
});
