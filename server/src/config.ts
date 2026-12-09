import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface Config {
  /** Numara -> anahtar HMAC'i için 32+ baytlık gizli değer. */
  hmacSecret: Buffer;
}

const MIN_SECRET_BYTES = 32;

/**
 * Ortam değişkenlerini doğrular. Hatalıysa sunucu hiç başlamaz (sessizce
 * zayıf bir anahtarla çalışmaktan iyidir).
 *
 * Kural: yalnızca Testnet. STELLAR_NETWORK=testnet değilse reddedilir.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const network = env.STELLAR_NETWORK;
  if (network !== "testnet") {
    throw new ConfigError("STELLAR_NETWORK=testnet olmalı. Bu proje yalnızca Testnet'te çalışır.");
  }

  const secretHex = env.HMAC_SECRET?.trim();
  if (!secretHex) {
    throw new ConfigError("HMAC_SECRET tanımlı değil.");
  }
  if (!/^[0-9a-fA-F]+$/.test(secretHex) || secretHex.length % 2 !== 0) {
    throw new ConfigError("HMAC_SECRET hex (0-9, a-f) olmalı.");
  }
  const hmacSecret = Buffer.from(secretHex, "hex");
  if (hmacSecret.length < MIN_SECRET_BYTES) {
    throw new ConfigError(`HMAC_SECRET en az ${MIN_SECRET_BYTES} bayt (${MIN_SECRET_BYTES * 2} hex karakter) olmalı.`);
  }
  if (hmacSecret.every((b) => b === hmacSecret[0])) {
    throw new ConfigError("HMAC_SECRET rastgele görünmüyor (tüm baytlar aynı).");
  }

  return { hmacSecret };
}

export interface ChainConfig {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
  /** Hakem/sunucu hesabı. Gizli anahtar yalnızca bellekte tutulur, asla loglanmaz. */
  adminKeypair: Keypair;
}

const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";

/**
 * Zincir bağlantı ayarları. Yalnızca Testnet: ağ parolası Testnet'inkinden
 * farklıysa reddedilir. Hata mesajları gizli değerleri içermez.
 */
export function loadChainConfig(
  env: Record<string, string | undefined> = process.env,
): ChainConfig {
  const passphrase = env.NETWORK_PASSPHRASE?.trim() || Networks.TESTNET;
  if (passphrase !== Networks.TESTNET) {
    throw new ConfigError("NETWORK_PASSPHRASE Testnet'inki olmalı. Bu proje yalnızca Testnet'te çalışır.");
  }

  const rpcUrl = env.SOROBAN_RPC_URL?.trim() || DEFAULT_RPC_URL;
  if (!rpcUrl.startsWith("https://")) {
    throw new ConfigError("SOROBAN_RPC_URL https:// ile başlamalı.");
  }

  const contractId = env.CONTRACT_ID?.trim();
  if (!contractId || !StrKey.isValidContract(contractId)) {
    throw new ConfigError("CONTRACT_ID tanımlı değil ya da geçerli bir sözleşme adresi (C...) değil.");
  }

  const secret = env.ADMIN_SECRET_KEY?.trim();
  if (!secret || !StrKey.isValidEd25519SecretSeed(secret)) {
    throw new ConfigError("ADMIN_SECRET_KEY tanımlı değil ya da geçerli bir gizli anahtar (S...) değil.");
  }

  return {
    rpcUrl,
    networkPassphrase: passphrase,
    contractId,
    adminKeypair: Keypair.fromSecret(secret),
  };
}

export interface HttpConfig {
  port: number;
  /** CORS için izin verilen web arayüzü adresi. */
  webOrigin: string;
}

/** HTTP sunucu ayarları. Varsayılanlar yerel geliştirme içindir (Vite: 5173). */
export function loadHttpConfig(env: Record<string, string | undefined> = process.env): HttpConfig {
  const portText = env.PORT?.trim() || "8787";
  const port = Number(portText);
  if (!/^[0-9]+$/.test(portText) || port < 1 || port > 65535) {
    throw new ConfigError("PORT 1-65535 arasında bir sayı olmalı.");
  }

  const webOrigin = env.WEB_ORIGIN?.trim() || "http://localhost:5173";
  let url: URL;
  try {
    url = new URL(webOrigin);
  } catch {
    throw new ConfigError("WEB_ORIGIN geçerli bir adres olmalı (örn. http://localhost:5173).");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== webOrigin) {
    throw new ConfigError("WEB_ORIGIN yalnızca köken olmalı: http(s)://alan-adı[:port], sonunda / ya da yol olmadan.");
  }
  return { port, webOrigin };
}
