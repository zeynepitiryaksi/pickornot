export interface Country {
  iso: string;
  dial: string; // ülke kodu, + olmadan
  name: string;
  placeholder: string;
}

export const COUNTRIES: Country[] = [
  { iso: "TR", dial: "90", name: "Türkiye", placeholder: "5XX XXX XX XX" },
  { iso: "US", dial: "1", name: "United States", placeholder: "XXX XXX XXXX" },
  { iso: "GB", dial: "44", name: "United Kingdom", placeholder: "7XXX XXXXXX" },
  { iso: "DE", dial: "49", name: "Deutschland", placeholder: "15X XXXXXXXX" },
];

export type PhoneCheck =
  | { ok: true; e164: string }
  | { ok: false; reason: "empty" | "invalid_chars" | "too_short" | "too_long" };

/**
 * Ülke kodu + yazılan numaradan E.164 üretir ("+905550001111").
 * Sunucudaki normalizePhone ile aynı kurallar: 8-15 rakam, başında + .
 * Ulusal numaranın başındaki trunk "0" (0555...) atılır; ABD/Kanada'da (+1) yoktur.
 */
export function toE164(dial: string, national: string): PhoneCheck {
  const raw = national.trim();
  if (raw === "") return { ok: false, reason: "empty" };
  if (!/^[0-9\s\-().]+$/.test(raw)) return { ok: false, reason: "invalid_chars" };
  let digits = raw.replace(/\D/g, "");
  if (digits === "") return { ok: false, reason: "empty" };
  if (dial !== "1" && digits.startsWith("0")) digits = digits.slice(1);
  const total = dial.length + digits.length;
  if (total < 8) return { ok: false, reason: "too_short" };
  if (total > 15) return { ok: false, reason: "too_long" };
  return { ok: true, e164: `+${dial}${digits}` };
}

/** Gösterim için okunur biçim: +90 555 000 11 11. Bilinmeyen ülkede olduğu gibi gruplar. */
export function formatE164(e164: string): string {
  const country = COUNTRIES.find((c) => e164.startsWith(`+${c.dial}`));
  if (!country) return e164;
  const rest = e164.slice(1 + country.dial.length);
  if (country.dial === "90" && rest.length === 10) {
    return `+90 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6, 8)} ${rest.slice(8)}`;
  }
  if (country.dial === "1" && rest.length === 10) {
    return `+1 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`;
  }
  return `+${country.dial} ${rest}`;
}

export function phoneHint(reason: Extract<PhoneCheck, { ok: false }>["reason"]): string | null {
  switch (reason) {
    case "empty":
      return null;
    case "invalid_chars":
      return "Use digits only (spaces and dashes are fine).";
    case "too_short":
      return "That number looks too short.";
    case "too_long":
      return "That number looks too long.";
  }
}
