import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NONCE_DOMAIN, deriveNonce, randomSaltHex } from "../src/lib/nonce";
import { toE164 } from "../src/lib/phone";

interface Vectors {
  domain: string;
  vectors: Array<{ name: string; e164: string; salt: string; nonce: string }>;
  equivalentInputs: Array<{ e164: string; server: string[]; web: Array<{ dial: string; national: string }> }>;
}

/** Sunucu testi de AYNI dosyayı okur: iki taraf aynı numarayı ve aynı hash'i üretmeli. */
const V = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../docs/test-vectors/nonce-v1.json"), "utf8"),
) as Vectors;

describe("nonce türetme (sunucuyla ortak test vektörü)", () => {
  it("alan ayırıcı belgedekiyle aynı", () => {
    expect(NONCE_DOMAIN).toBe(V.domain);
  });

  it.each(V.vectors)("$name: web vektördeki nonce'u üretir", async ({ e164, salt, nonce }) => {
    expect(await deriveNonce(e164, salt)).toBe(nonce);
  });

  it.each(V.equivalentInputs)("farklı yazımlar aynı E.164'ü ve aynı nonce'u verir: $e164", async ({ e164, web }) => {
    const vector = V.vectors.find((v) => v.e164 === e164);
    expect(vector).toBeDefined();
    for (const { dial, national } of web) {
      const check = toE164(dial, national);
      expect(check).toEqual({ ok: true, e164 });
      if (check.ok && vector) expect(await deriveNonce(check.e164, vector.salt)).toBe(vector.nonce);
    }
  });
});

describe("randomSaltHex", () => {
  it("32 bayt, küçük harfli 64 karakter hex", () => {
    expect(randomSaltHex()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("her çağrıda farklı", () => {
    const salts = new Set(Array.from({ length: 50 }, () => randomSaltHex()));
    expect(salts.size).toBe(50);
  });

  it("aynı numara farklı salt ile farklı nonce verir", async () => {
    const [a, b] = [randomSaltHex(), randomSaltHex()];
    expect(await deriveNonce("+905550001111", a)).not.toBe(await deriveNonce("+905550001111", b));
  });
});
