export class InvalidPhoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPhoneError";
  }
}

/**
 * Numarayı E.164 biçimine (+ülkekodu...) getirir.
 *
 * Ülke tahmini yapmamak için uluslararası biçim (başında +) zorunludur;
 * arayüz ülke kodunu ayrıca seçtirir. Boşluk, tire, nokta ve parantez atılır.
 * Aynı numara farklı yazılsa da aynı çıktıyı vermeli: aksi halde aynı numara
 * için farklı HMAC anahtarı çıkar.
 */
export function normalizePhone(input: string): string {
  if (typeof input !== "string") {
    throw new InvalidPhoneError("Numara metin olmalı.");
  }
  const trimmed = input.trim();
  if (!trimmed.startsWith("+")) {
    throw new InvalidPhoneError("Numara ülke koduyla, + ile başlamalı (örn. +90...).");
  }
  const body = trimmed.slice(1);
  if (!/^[0-9\s\-().]+$/.test(body)) {
    throw new InvalidPhoneError("Numara yalnızca rakam, boşluk, tire, nokta ve parantez içerebilir.");
  }
  const digits = body.replace(/\D/g, "");
  if (digits.startsWith("0")) {
    throw new InvalidPhoneError("Ülke kodu 0 ile başlayamaz.");
  }
  if (digits.length < 8 || digits.length > 15) {
    throw new InvalidPhoneError("Numara 8 ile 15 rakam arasında olmalı.");
  }
  return `+${digits}`;
}
