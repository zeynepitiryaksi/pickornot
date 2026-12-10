import { describe, expect, it } from "vitest";
import { formatE164, toE164 } from "../src/lib/phone";

describe("toE164", () => {
  it("builds E.164 from country code and a spaced number", () => {
    expect(toE164("90", "555 000 11 11")).toEqual({ ok: true, e164: "+905550001111" });
  });
  it("drops the national trunk 0 (0555...)", () => {
    expect(toE164("90", "0555 000 11 11")).toEqual({ ok: true, e164: "+905550001111" });
  });
  it("keeps zeros for +1 and strips dashes/parens/dots", () => {
    expect(toE164("1", "(415) 555-0123")).toEqual({ ok: true, e164: "+14155550123" });
  });
  it("gives the same result however the number is written", () => {
    const a = toE164("90", "555 000 11 11");
    const b = toE164("90", "555-000-11-11");
    const c = toE164("90", "5550001111");
    expect(a).toEqual(b);
    expect(a).toEqual(c);
  });
  it("rejects empty, letters, too short and too long", () => {
    expect(toE164("90", "  ")).toEqual({ ok: false, reason: "empty" });
    expect(toE164("90", "555abc")).toEqual({ ok: false, reason: "invalid_chars" });
    expect(toE164("90", "55")).toEqual({ ok: false, reason: "too_short" });
    expect(toE164("90", "5".repeat(14))).toEqual({ ok: false, reason: "too_long" });
  });
  it("matches the server rules: 8-15 digits in total", () => {
    expect(toE164("90", "5550001").ok).toBe(true); // 2 + 7 = 9
    expect(toE164("1", "555123").ok).toBe(false); // 1 + 6 = 7
    expect(toE164("90", "5".repeat(13)).ok).toBe(true); // 2 + 13 = 15
  });
});

describe("formatE164", () => {
  it("groups Turkish and US numbers", () => {
    expect(formatE164("+905550001111")).toBe("+90 555 000 11 11");
    expect(formatE164("+14155550123")).toBe("+1 415 555 0123");
  });
  it("falls back for other lengths and unknown countries", () => {
    expect(formatE164("+447911123456")).toBe("+44 7911123456");
    expect(formatE164("+33612345678")).toBe("+33612345678");
  });
});
