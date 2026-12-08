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
