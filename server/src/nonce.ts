import { createHash } from "node:crypto";

/** Alan ayırıcı: nonce hash'i başka bir amaçla üretilen hash'lerle karışmaz. */
export const NONCE_DOMAIN = "pickornot:nonce:v1:";

export class InvalidSaltError extends Error {
  constructor() {
    super("salt 64 karakterlik hex olmalı.");
    this.name = "InvalidSaltError";
  }
}

/**
 * Tarayıcının ürettiği 32 baytlık rastgele salt (64 karakter hex). Küçük harfe çevrilir:
 * web de sunucu da hash'i aynı metinle hesaplamalı.
 */
export function parseSalt(input: unknown): string {
  if (typeof input !== "string" || !/^[0-9a-fA-F]{64}$/.test(input)) throw new InvalidSaltError();
  return input.toLowerCase();
}

/**
 * Zincire yazılan nonce:
 *   SHA256("pickornot:nonce:v1:" + E.164 numara + ":" + salt), 64 karakter hex.
 *
 * Nonce artık numaraya ve yalnızca istemci ile sunucunun bildiği salt'a bağlıdır.
 * Zinciri izleyen biri bir nonce görse bile salt'ı bilmeden o ödemeyi kendi
 * numarası için kullanamaz: sunucu emaneti, istekteki numara ve salt'tan kendi
 * hesapladığı nonce ile arar.
 *
 * `e164`: normalizePhone çıktısı. Web aynı biçimi üretmeli (docs/test-vectors/nonce-v1.json).
 */
export function deriveNonce(e164: string, salt: string): string {
  return createHash("sha256").update(`${NONCE_DOMAIN}${e164}:${salt}`).digest("hex");
}
