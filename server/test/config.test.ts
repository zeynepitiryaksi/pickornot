import { describe, expect, it } from "vitest";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { ConfigError, loadChainConfig, loadConfig, loadHttpConfig } from "../src/config.js";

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

describe("loadChainConfig", () => {
  const adminSecret = Keypair.random().secret();
  const contractId = StrKey.encodeContract(Buffer.alloc(32, 5));
  const good = { CONTRACT_ID: contractId, ADMIN_SECRET_KEY: adminSecret };

  it("geçerli ayarları kabul eder; varsayılanlar Testnet'tir", () => {
    const cfg = loadChainConfig(good);
    expect(cfg.contractId).toBe(contractId);
    expect(cfg.rpcUrl).toBe("https://soroban-testnet.stellar.org");
    expect(cfg.networkPassphrase).toBe("Test SDF Network ; September 2015");
    expect(cfg.adminKeypair.secret()).toBe(adminSecret);
  });

  it("Testnet dışı ağ parolasını reddeder", () => {
    const mainnet = "Public Global Stellar Network ; September 2015";
    expect(() => loadChainConfig({ ...good, NETWORK_PASSPHRASE: mainnet })).toThrow(ConfigError);
  });

  it("https olmayan RPC adresini reddeder", () => {
    expect(() => loadChainConfig({ ...good, SOROBAN_RPC_URL: "http://localhost:8000" })).toThrow(ConfigError);
  });

  it("eksik/geçersiz sözleşme adresini reddeder", () => {
    expect(() => loadChainConfig({ ADMIN_SECRET_KEY: adminSecret })).toThrow(ConfigError);
    expect(() => loadChainConfig({ ...good, CONTRACT_ID: "CABC" })).toThrow(ConfigError);
  });

  it("eksik/geçersiz gizli anahtarı reddeder ve mesajda göstermez", () => {
    expect(() => loadChainConfig({ CONTRACT_ID: contractId })).toThrow(ConfigError);
    try {
      loadChainConfig({ ...good, ADMIN_SECRET_KEY: "SBOZUKANAHTAR" });
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("SBOZUKANAHTAR");
    }
  });
});

describe("loadHttpConfig", () => {
  it("varsayılanlar yerel geliştirme içindir", () => {
    expect(loadHttpConfig({})).toEqual({ port: 8787, webOrigin: "http://localhost:5173" });
  });

  it("geçerli değerleri kabul eder", () => {
    expect(loadHttpConfig({ PORT: "3000", WEB_ORIGIN: "https://pickornot.example" })).toEqual({
      port: 3000,
      webOrigin: "https://pickornot.example",
    });
  });

  it("geçersiz portu reddeder", () => {
    for (const bad of ["0", "70000", "abc", "-1", "80.5"]) {
      expect(() => loadHttpConfig({ PORT: bad })).toThrow(ConfigError);
    }
  });

  it("köken dışı WEB_ORIGIN değerlerini reddeder (yol, sonda /, joker)", () => {
    for (const bad of ["*", "localhost:5173", "http://localhost:5173/", "http://localhost:5173/app", "ftp://x.example"]) {
      expect(() => loadHttpConfig({ WEB_ORIGIN: bad })).toThrow(ConfigError);
    }
  });
});
