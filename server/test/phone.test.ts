import { describe, expect, it } from "vitest";
import { InvalidPhoneError, normalizePhone } from "../src/phone.js";

describe("normalizePhone", () => {
  it("boşluk, tire, nokta ve parantezleri atar", () => {
    expect(normalizePhone("+90 555 000 00 00")).toBe("+905550000000");
    expect(normalizePhone("+90-555-000-00-00")).toBe("+905550000000");
    expect(normalizePhone("+1 (415) 555.0123")).toBe("+14155550123");
    expect(normalizePhone("  +905550000000  ")).toBe("+905550000000");
  });

  it("farklı yazımlar aynı sonucu verir", () => {
    const a = normalizePhone("+90 555 000 00 00");
    const b = normalizePhone("+90(555)0000000");
    expect(a).toBe(b);
  });

  it("başında + olmayan numarayı reddeder (ülke tahmini yok)", () => {
    expect(() => normalizePhone("05550000000")).toThrow(InvalidPhoneError);
    expect(() => normalizePhone("905550000000")).toThrow(InvalidPhoneError);
    expect(() => normalizePhone("")).toThrow(InvalidPhoneError);
  });

  it("harf ve garip karakterleri reddeder", () => {
    expect(() => normalizePhone("+90 555 abc 00 00")).toThrow(InvalidPhoneError);
    expect(() => normalizePhone("+90555000000;")).toThrow(InvalidPhoneError);
    expect(() => normalizePhone("++905550000000")).toThrow(InvalidPhoneError);
  });

  it("ülke kodu 0 ile başlayamaz", () => {
    expect(() => normalizePhone("+0905550000000")).toThrow(InvalidPhoneError);
  });

  it("uzunluk sınırları: 8-15 rakam", () => {
    expect(() => normalizePhone("+9055500")).toThrow(InvalidPhoneError); // 7 rakam
    expect(normalizePhone("+90555000")).toBe("+90555000"); // 8 rakam
    expect(normalizePhone("+123456789012345")).toBe("+123456789012345"); // 15 rakam
    expect(() => normalizePhone("+1234567890123456")).toThrow(InvalidPhoneError); // 16 rakam
  });

  it("metin olmayan girdiyi reddeder", () => {
    expect(() => normalizePhone(905550000000 as unknown as string)).toThrow(InvalidPhoneError);
    expect(() => normalizePhone(undefined as unknown as string)).toThrow(InvalidPhoneError);
  });
});
