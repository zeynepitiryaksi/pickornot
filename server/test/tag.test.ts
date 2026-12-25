import { Account, Address, Keypair, Networks, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/api.js";
import { ChainError, createChain, parseTagRecord, type Chain, type RpcLike, type TagRecord } from "../src/chain.js";
import { InvalidSaltError, deriveNonce } from "../src/nonce.js";
import { InvalidPhoneError, normalizePhone } from "../src/phone.js";
import { phoneKey } from "../src/phoneKey.js";
import { PaymentAlreadyUsedError, PaymentNotFoundError, tagNumber } from "../src/service.js";

const SECRET = Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex");
const PHONE = "+90 555 000 11 11";
const NONCE = "ef".repeat(32); // zincir istemcisi testlerinde düz değer
const SALT = "12".repeat(32);
const DERIVED = deriveNonce(normalizePhone("+90 555 000 11 11"), SALT);
const KEY = "01".repeat(32);
const admin = Keypair.random();
const taggerG = Keypair.random().publicKey();
const contractId = StrKey.encodeContract(Buffer.alloc(32, 7));

// ---------------------------------------------------------------- zincir katmanı
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const entry = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
const variant = (name: string) => xdr.ScVal.scvVec([sym(name)]);
const tagSc = (status: string) =>
  xdr.ScVal.scvMap([
    entry("category", variant("Scam")),
    entry("deposit", nativeToScVal(50_000_000n, { type: "i128" })),
    entry("status", variant(status)),
    entry("tagger", new Address(taggerG).toScVal()),
  ]);
const simOk = (retval: xdr.ScVal) =>
  ({
    id: "1",
    latestLedger: 1,
    events: [],
    _parsed: true,
    transactionData: {},
    minResourceFee: "100",
    result: { auth: [], retval },
  }) as never;

function fakeRpc(over: Partial<Record<keyof RpcLike, unknown>> = {}) {
  const calls = { getAccount: 0 };
  const base = {
    getAccount: vi.fn(async () => {
      calls.getAccount++;
      return new Account(admin.publicKey(), "100");
    }),
    simulateTransaction: vi.fn(async () => simOk(xdr.ScVal.scvVoid())),
    prepareTransaction: vi.fn(async (tx: unknown) => tx),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "tag123" })),
    pollTransaction: vi.fn(async () => ({ status: "SUCCESS", returnValue: xdr.ScVal.scvBool(true) })),
  };
  return { rpc: { ...base, ...over } as unknown as RpcLike, calls, mocks: base };
}
const chainWith = (r: RpcLike) =>
  createChain({ rpc: r, contractId, networkPassphrase: Networks.TESTNET, admin, pollAttempts: 1 });

describe("parseTagRecord / getTag", () => {
  it("başvuruyu doğru okur", () => {
    expect(parseTagRecord(tagSc("Open"))).toEqual({
      tagger: taggerG,
      category: "Scam",
      deposit: 50_000_000n,
      status: "Open",
    });
  });

  it("Option None için null verir, bilinmeyen durumu reddeder", () => {
    expect(parseTagRecord(xdr.ScVal.scvVoid())).toBeNull();
    expect(() => parseTagRecord(tagSc("Nope"))).toThrow(ChainError);
  });

  it("get_tag simülasyonu ile okur; kayıt yoksa null", async () => {
    const found = fakeRpc({ simulateTransaction: vi.fn(async () => simOk(tagSc("Applied"))) });
    expect((await chainWith(found.rpc).getTag(NONCE))?.status).toBe("Applied");
    expect(await chainWith(fakeRpc().rpc).getTag(NONCE)).toBeNull();
  });

  it("geçersiz nonce'ta ağa hiç gitmez", async () => {
    const { rpc: r, calls } = fakeRpc();
    await expect(chainWith(r).getTag("xyz")).rejects.toThrow(ChainError);
    expect(calls.getAccount).toBe(0);
  });
});

describe("settleLabel", () => {
  it("settle_label çağırır, admin ile imzalar; true = yazıldı", async () => {
    const f = fakeRpc();
    const res = await chainWith(f.rpc).settleLabel(NONCE, KEY);
    expect(res).toEqual({ txHash: "tag123", applied: true });

    const sent = f.mocks.sendTransaction.mock.calls[0] as unknown as [
      { signatures: unknown[]; operations: Array<{ func: xdr.HostFunction }> },
    ];
    expect(sent[0].signatures).toHaveLength(1);
    const func = sent[0].operations[0]!.func as xdr.HostFunctionInvokeContract;
    expect(String(func.invokeContract.functionName)).toBe("settle_label");
    expect(func.invokeContract.args).toHaveLength(2);
  });

  it("false = numara zaten etiketliydi, depozito iade edildi", async () => {
    const f = fakeRpc({
      pollTransaction: vi.fn(async () => ({ status: "SUCCESS", returnValue: xdr.ScVal.scvBool(false) })),
    });
    expect((await chainWith(f.rpc).settleLabel(NONCE, KEY)).applied).toBe(false);
  });

  it("beklenmeyen dönüş değerini reddeder", async () => {
    const f = fakeRpc({
      pollTransaction: vi.fn(async () => ({ status: "SUCCESS", returnValue: xdr.ScVal.scvVoid() })),
    });
    await expect(chainWith(f.rpc).settleLabel(NONCE, KEY)).rejects.toThrow(ChainError);
  });

  it("ağ ya da işlem hatasında ChainError fırlatır", async () => {
    const rejected = fakeRpc({ sendTransaction: vi.fn(async () => ({ status: "ERROR", hash: "dead" })) });
    await expect(chainWith(rejected.rpc).settleLabel(NONCE, KEY)).rejects.toThrow(ChainError);
    const failed = fakeRpc({ pollTransaction: vi.fn(async () => ({ status: "FAILED" })) });
    await expect(chainWith(failed.rpc).settleLabel(NONCE, KEY)).rejects.toMatchObject({ txHash: "tag123" });
  });
});

// ---------------------------------------------------------------- servis katmanı
const openTag: TagRecord = { tagger: "GTAGGER", category: "Scam", deposit: 50_000_000n, status: "Open" };

function fakeChain(over: Partial<Chain> = {}) {
  const chain = {
    getQuery: vi.fn(async () => null),
    settleQuery: vi.fn(async () => ({ txHash: "q", label: null })),
    getTag: vi.fn(async () => openTag as TagRecord | null),
    settleLabel: vi.fn(async () => ({ txHash: "tx1", applied: true })),
    ...over,
  };
  return chain as Chain & typeof chain;
}

describe("tagNumber", () => {
  it("depozito emanetteyse etiketi yazar; kategori ve adres DÖNMEZ", async () => {
    const chain = fakeChain();
    const res = await tagNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);
    expect(res).toEqual({ status: "added" });
    expect(JSON.stringify(res)).not.toMatch(/GTAGGER|Scam/);
  });

  it("zincire doğru HMAC anahtarıyla gider (ham numara değil)", async () => {
    const chain = fakeChain();
    await tagNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);
    expect(chain.settleLabel).toHaveBeenCalledWith(DERIVED, phoneKey(SECRET, PHONE));
  });

  it("numara zaten etiketliyse 'already_labeled, iade edildi' döner", async () => {
    const chain = fakeChain({ settleLabel: vi.fn(async () => ({ txHash: "tx2", applied: false })) });
    const res = await tagNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);
    expect(res).toEqual({ status: "already_labeled", refunded: true });
  });

  it("depozito yoksa reddeder ve sonuçlandırmaya girmez", async () => {
    const chain = fakeChain({ getTag: vi.fn(async () => null) });
    await expect(tagNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow(PaymentNotFoundError);
    expect(chain.settleLabel).not.toHaveBeenCalled();
  });

  it.each(["Applied", "Refunded"] as const)("başvuru zaten %s ise reddeder", async (status) => {
    const chain = fakeChain({ getTag: vi.fn(async () => ({ ...openTag, status })) });
    await expect(tagNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow(PaymentAlreadyUsedError);
    expect(chain.settleLabel).not.toHaveBeenCalled();
  });

  it("geçersiz numarada ya da salt'ta zincire hiç gitmez", async () => {
    const chain = fakeChain();
    await expect(tagNumber({ chain, hmacSecret: SECRET }, "05550001111", SALT)).rejects.toThrow(InvalidPhoneError);
    await expect(tagNumber({ chain, hmacSecret: SECRET }, PHONE, "kısa")).rejects.toThrow(InvalidSaltError);
    expect(chain.getTag).not.toHaveBeenCalled();
  });

  it("hata sonrası kilit açılır; aynı salt ile yeniden denenebilir", async () => {
    const settle = vi
      .fn()
      .mockRejectedValueOnce(new Error("ağ hatası"))
      .mockResolvedValueOnce({ txHash: "tx3", applied: true });
    const chain = fakeChain({ settleLabel: settle });
    await expect(tagNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow("ağ hatası");
    await expect(tagNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).resolves.toEqual({ status: "added" });
  });
});

// ---------------------------------------------------------------- HTTP katmanı
const apps: Array<{ close: () => Promise<undefined> }> = [];
async function makeApp(chain: Chain = fakeChain(), limits?: { tag?: number }) {
  const app = await buildApp({
    chain,
    hmacSecret: SECRET,
    publicConfig: { contractId: "C", rpcUrl: "https://rpc", networkPassphrase: "P" },
    webOrigin: "http://localhost:5173",
    limits,
  });
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});
const post = (app: Awaited<ReturnType<typeof makeApp>>, payload: unknown) =>
  app.inject({ method: "POST", url: "/api/tag", payload: payload as object });

describe("POST /api/tag", () => {
  it("200 added", async () => {
    const res = await post(await makeApp(), { phone: PHONE, salt: SALT });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "added" });
  });

  it("200 already_labeled", async () => {
    const chain = fakeChain({ settleLabel: vi.fn(async () => ({ txHash: "t", applied: false })) });
    const res = await post(await makeApp(chain), { phone: PHONE, salt: SALT });
    expect(res.json()).toEqual({ status: "already_labeled", refunded: true });
  });

  it("402 depozito yok, 409 zaten kullanılmış", async () => {
    const none = await post(await makeApp(fakeChain({ getTag: vi.fn(async () => null) })), { phone: PHONE, salt: SALT });
    expect(none.statusCode).toBe(402);
    expect(none.json().error).toBe("payment_not_found");

    const used = await post(
      await makeApp(fakeChain({ getTag: vi.fn(async () => ({ ...openTag, status: "Applied" as const })) })),
      { phone: PHONE, salt: SALT },
    );
    expect(used.statusCode).toBe(409);
  });

  it("400 geçersiz numara / nonce / fazladan alan", async () => {
    const app = await makeApp();
    expect((await post(app, { phone: "05550001111", salt: SALT })).json().error).toBe("invalid_phone");
    expect((await post(app, { phone: PHONE, salt: "zz" })).json().error).toBe("invalid_request");
    expect((await post(app, { phone: PHONE, salt: SALT, category: "Scam" })).statusCode).toBe(400);
  });

  it("502 zincir hatası", async () => {
    const chain = fakeChain({
      settleLabel: vi.fn(async () => {
        throw new ChainError("boom", "txh");
      }),
    });
    const res = await post(await makeApp(chain), { phone: PHONE, salt: SALT });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toBe("chain_error");
  });

  it("dakikada en fazla 5 istek (varsayılan); aşılınca 429", async () => {
    const app = await makeApp(fakeChain(), { tag: 2 });
    expect((await post(app, { phone: PHONE, salt: SALT })).statusCode).toBe(200);
    expect((await post(app, { phone: PHONE, salt: "aa".repeat(32) })).statusCode).toBe(200);
    expect((await post(app, { phone: PHONE, salt: "bb".repeat(32) })).statusCode).toBe(429);
  });
});
