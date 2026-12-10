/** 32 rastgele bayt, 64 karakter hex. Her sorgu için yeni ve tek kullanımlık. */
export function randomNonceHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
