import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

const GOOD_SECRET = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const base = { STELLAR_NETWORK: "testnet", HMAC_SECRET: GOOD_SECRET };

describe("loadConfig", () => {
  it("geçerli ortamı kabul eder ve gizliyi bayta çevirir", () => {
    const cfg = loadConfig(base);
    expect(cfg.hmacSecret.length).toBe(32);
    expect(cfg.hmacSecret.toString("hex")).toBe(GOOD_SECRET);
  });

  it("testnet dışındaki ağı reddeder (yalnızca Testnet kuralı)", () => {
    expect(() => loadConfig({ ...base, STELLAR_NETWORK: "mainnet" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, STELLAR_NETWORK: undefined })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, STELLAR_NETWORK: "public" })).toThrow(ConfigError);
  });

  it("eksik ya da boş HMAC_SECRET'ı reddeder", () => {
    expect(() => loadConfig({ ...base, HMAC_SECRET: undefined })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, HMAC_SECRET: "" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, HMAC_SECRET: "   " })).toThrow(ConfigError);
  });

  it("hex olmayan gizliyi reddeder", () => {
    expect(() => loadConfig({ ...base, HMAC_SECRET: "z".repeat(64) })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, HMAC_SECRET: GOOD_SECRET + "a" })).toThrow(ConfigError); // tek haneli
  });

  it("32 bayttan kısa gizliyi reddeder", () => {
    expect(() => loadConfig({ ...base, HMAC_SECRET: "abcdef0123456789" })).toThrow(ConfigError);
  });

  it("belli ki rastgele olmayan gizliyi reddeder", () => {
    expect(() => loadConfig({ ...base, HMAC_SECRET: "00".repeat(32) })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, HMAC_SECRET: "ab".repeat(32) })).toThrow(ConfigError);
  });

  it("hata mesajı gizli değeri içermez", () => {
    try {
      loadConfig({ ...base, HMAC_SECRET: "abcdef0123456789" });
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("abcdef0123456789");
    }
  });
});
