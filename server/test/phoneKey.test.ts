import { describe, expect, it } from "vitest";
import { InvalidPhoneError } from "../src/phone.js";
import { phoneKey, phoneKeyFromE164 } from "../src/phoneKey.js";

// Sabit test gizlisi: 00 01 02 ... 1f (32 bayt). Yalnızca testte kullanılır.
const SECRET = Buffer.from(
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
  "hex",
);
const OTHER_SECRET = Buffer.alloc(32, 0xab);

describe("phoneKeyFromE164", () => {
  // Beklenen değerler sunucu kodundan BAĞIMSIZ olarak Python'un hmac/hashlib
  // modülüyle hesaplandı: HMAC-SHA256(SECRET, "pickornot:v1:" + numara).
  it("bağımsız hesaplanmış bilinen-cevap vektörleriyle eşleşir", () => {
    expect(phoneKeyFromE164(SECRET, "+905550000000")).toBe(
      "693eb138ea901fc5aba4929313758bbb8e53419c0fa5b1f0159545a2ff681ae0",
    );
    expect(phoneKeyFromE164(SECRET, "+14155550123")).toBe(
      "b59b77998c30d533e042e1ac0489d52bdac2580dd492b416a953a2eb014e8f52",
    );
  });

  it("64 karakterlik küçük harf hex üretir (32 bayt)", () => {
    expect(phoneKeyFromE164(SECRET, "+905550000000")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("aynı girdi her zaman aynı anahtarı verir", () => {
    expect(phoneKeyFromE164(SECRET, "+905550000000")).toBe(
      phoneKeyFromE164(SECRET, "+905550000000"),
    );
  });

  it("farklı numara ya da farklı gizli farklı anahtar verir", () => {
    const a = phoneKeyFromE164(SECRET, "+905550000000");
    expect(phoneKeyFromE164(SECRET, "+905550000001")).not.toBe(a);
    expect(phoneKeyFromE164(OTHER_SECRET, "+905550000000")).not.toBe(a);
  });

  it("çıktı ham numarayı içermez", () => {
    const key = phoneKeyFromE164(SECRET, "+905550000000");
    expect(key).not.toContain("905550000000");
  });
});

describe("phoneKey", () => {
  it("farklı yazılmış aynı numara aynı anahtarı üretir", () => {
    expect(phoneKey(SECRET, "+90 555 000 00 00")).toBe(phoneKey(SECRET, "+90(555)000-00-00"));
    expect(phoneKey(SECRET, "+90 555 000 00 00")).toBe(
      "693eb138ea901fc5aba4929313758bbb8e53419c0fa5b1f0159545a2ff681ae0",
    );
  });

  it("geçersiz numarada anahtar üretmez", () => {
    expect(() => phoneKey(SECRET, "05550000000")).toThrow(InvalidPhoneError);
  });
});
