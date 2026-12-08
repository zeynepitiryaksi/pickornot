import { createHmac } from "node:crypto";
import { normalizePhone } from "./phone.js";

/** Alan ayırıcı: aynı gizli anahtar başka bir amaçla kullanılsa bile çıktılar karışmaz. */
const DOMAIN = "pickornot:v1:";

/**
 * Normalleştirilmiş E.164 numarasından zincirdeki anahtarı üretir:
 * HMAC-SHA256(secret, "pickornot:v1:" + numara), 64 karakter hex (32 bayt).
 *
 * Ham numara veya düz hash zincire ASLA yazılmaz; yalnızca bu değer yazılır.
 * Gizli anahtarı bilmeyen biri numaradan anahtarı hesaplayamaz.
 */
export function phoneKeyFromE164(secret: Buffer, e164: string): string {
  return createHmac("sha256", secret).update(DOMAIN + e164).digest("hex");
}

/** Kullanıcı girdisini normalleştirip anahtarı üretir. */
export function phoneKey(secret: Buffer, input: string): string {
  return phoneKeyFromE164(secret, normalizePhone(input));
}
