/**
 * Emanet nonce'u. Zincirde herkes nonce'u görür, bu yüzden nonce numaraya ve yalnızca
 * tarayıcı ile sunucunun bildiği bir salt'a bağlıdır:
 *
 *   nonce = SHA256("pickornot:nonce:v1:" + E.164 + ":" + salt)
 *
 * Salt zincire YAZILMAZ ve loglanmaz; sunucuya yalnızca { phone, salt } gider, nonce'u sunucu
 * kendisi hesaplar. Böylece zinciri izleyen biri başkasının emanetini başka bir numarayla kullanamaz.
 *
 * Sunucudaki server/src/nonce.ts ile birebir aynı olmalı (docs/test-vectors/nonce-v1.json).
 */
export const NONCE_DOMAIN = "pickornot:nonce:v1:";

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** 32 rastgele bayt, 64 karakter küçük harfli hex. Her işlem için yeni; yeniden denemede aynısı kullanılır. */
export function randomSaltHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

/** `e164`: toE164() çıktısı ("+" ve rakamlar). `salt`: randomSaltHex() çıktısı. */
export async function deriveNonce(e164: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${NONCE_DOMAIN}${e164}:${salt}`);
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}
