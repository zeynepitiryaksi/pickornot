import { describe, expect, it, vi } from "vitest";
import type { Chain, Label, QueryRecord } from "../src/chain.js";
import { InvalidSaltError, deriveNonce } from "../src/nonce.js";
import { InvalidPhoneError, normalizePhone } from "../src/phone.js";
import { phoneKey } from "../src/phoneKey.js";
import {
  PaymentAlreadyUsedError,
  PaymentNotFoundError,
  lookupNumber,
} from "../src/service.js";

const SECRET = Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex");
const PHONE = "+90 555 000 11 11";
/** Tarayıcının ürettiği salt. Zincirdeki nonce bundan ve numaradan türetilir. */
const SALT = "ab".repeat(32);
const NONCE = deriveNonce(normalizePhone(PHONE), SALT);

const open: QueryRecord = { payer: "GPAYER", amount: 1_000_000n, status: "Open" };
const label: Label = {
  tagger: "GTAGGER",
  category: "Scam",
  deposit: 50_000_000n,
  createdAt: 1_700_000_000n,
  status: "Active",
};

function fakeChain(over: Partial<Chain> = {}) {
  const chain = {
    getQuery: vi.fn(async () => open as QueryRecord | null),
    settleQuery: vi.fn(async () => ({ txHash: "tx1", label: label as Label | null })),
    ...over,
  };
  return chain as Chain & typeof chain;
}

describe("lookupNumber", () => {
  it("ödeme açıksa ve kayıt varsa sonucu döndürür; etiketleyen adresini SIZDIRMAZ", async () => {
    const chain = fakeChain();
    const res = await lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);

    expect(res).toEqual({ status: "found", category: "Scam", labeledAt: 1_700_000_000 });
    expect(JSON.stringify(res)).not.toContain("GTAGGER");
  });

  it("zincire doğru HMAC anahtarıyla gider (ham numara değil)", async () => {
    const chain = fakeChain();
    await lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);

    const expectedKey = phoneKey(SECRET, PHONE);
    expect(chain.settleQuery).toHaveBeenCalledWith(NONCE, expectedKey);
    expect(expectedKey).not.toContain("5550001111");
  });

  it("kayıt yoksa 'bulunamadı, iade edildi' döner", async () => {
    const chain = fakeChain({ settleQuery: vi.fn(async () => ({ txHash: "tx2", label: null })) });
    const res = await lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);
    expect(res).toEqual({ status: "not_found", refunded: true });
  });

  it("ödeme yoksa reddeder ve çözmeye hiç girmez (ödeme olmadan sonuç yok)", async () => {
    const chain = fakeChain({ getQuery: vi.fn(async () => null) });
    await expect(lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow(
      PaymentNotFoundError,
    );
    expect(chain.settleQuery).not.toHaveBeenCalled();
  });

  it.each(["Charged", "Refunded"] as const)(
    "ödeme zaten %s ise reddeder (aynı ödeme iki kez kullanılamaz)",
    async (status) => {
      const chain = fakeChain({ getQuery: vi.fn(async () => ({ ...open, status })) });
      await expect(lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow(
        PaymentAlreadyUsedError,
      );
      expect(chain.settleQuery).not.toHaveBeenCalled();
    },
  );

  it("geçersiz numarada ya da salt'ta zincire hiç gitmez", async () => {
    const chain = fakeChain();
    await expect(lookupNumber({ chain, hmacSecret: SECRET }, "05550001111", SALT)).rejects.toThrow(
      InvalidPhoneError,
    );
    await expect(lookupNumber({ chain, hmacSecret: SECRET }, PHONE, "kısa")).rejects.toThrow(
      InvalidSaltError,
    );
    expect(chain.getQuery).not.toHaveBeenCalled();
  });

  it("aynı nonce aynı anda iki kez gelirse ikincisini reddeder", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const chain = fakeChain({
      settleQuery: vi.fn(async () => {
        await gate;
        return { txHash: "tx3", label };
      }),
    });

    const first = lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);
    await new Promise((r) => setTimeout(r, 10)); // ilk istek çözme aşamasına girsin
    await expect(lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow(
      PaymentAlreadyUsedError,
    );
    release();
    await expect(first).resolves.toMatchObject({ status: "found" });
  });

  it("çözme hata verirse kilit açılır; kullanıcı aynı nonce ile yeniden deneyebilir", async () => {
    const settle = vi
      .fn()
      .mockRejectedValueOnce(new Error("ağ hatası"))
      .mockResolvedValueOnce({ txHash: "tx4", label });
    const chain = fakeChain({ settleQuery: settle });

    await expect(lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow("ağ hatası");
    await expect(lookupNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).resolves.toMatchObject({
      status: "found",
    });
  });
});
