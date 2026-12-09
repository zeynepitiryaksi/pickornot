import { Account, Address, Keypair, Networks, StrKey, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { ChainError, createChain, parseLabel, parseQueryRecord, type RpcLike } from "../src/chain.js";

const admin = Keypair.random();
const payerG = Keypair.random().publicKey();
const taggerG = Keypair.random().publicKey();
const contractId = StrKey.encodeContract(Buffer.alloc(32, 7));
const NONCE = "02".repeat(32);
const KEY = "01".repeat(32);

// --- ScVal kurucuları: sözleşmenin döndürdüğü biçimi taklit eder ---
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const entry = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
const variant = (name: string) => xdr.ScVal.scvVec([sym(name)]);
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u64 = (n: bigint) => nativeToScVal(n, { type: "u64" });

const queryRecordSc = (status: string) =>
  xdr.ScVal.scvMap([
    entry("amount", i128(1_000_000n)),
    entry("payer", new Address(payerG).toScVal()),
    entry("status", variant(status)),
  ]);

const labelSc = () =>
  xdr.ScVal.scvMap([
    entry("category", variant("Scam")),
    entry("created_at", u64(1_700_000_000n)),
    entry("deposit", i128(50_000_000n)),
    entry("status", variant("Active")),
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
  }) as unknown as rpc.Api.SimulateTransactionResponse;

function fakeRpc(over: Partial<Record<keyof RpcLike, unknown>> = {}) {
  const calls = { getAccount: 0 };
  const base = {
    getAccount: vi.fn(async () => {
      calls.getAccount++;
      return new Account(admin.publicKey(), "100");
    }),
    simulateTransaction: vi.fn(async () => simOk(xdr.ScVal.scvVoid())),
    prepareTransaction: vi.fn(async (tx: unknown) => tx),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "abc123" })),
    pollTransaction: vi.fn(async () => ({
      status: "SUCCESS",
      returnValue: xdr.ScVal.scvVoid(),
    })),
  };
  return { rpc: { ...base, ...over } as unknown as RpcLike, calls, mocks: base };
}

const chainWith = (r: RpcLike) =>
  createChain({ rpc: r, contractId, networkPassphrase: Networks.TESTNET, admin, pollAttempts: 1 });

describe("ScVal çözümleme", () => {
  it("emanet kaydını doğru okur", () => {
    expect(parseQueryRecord(queryRecordSc("Open"))).toEqual({
      payer: payerG,
      amount: 1_000_000n,
      status: "Open",
    });
  });

  it("etiketi doğru okur", () => {
    expect(parseLabel(labelSc())).toEqual({
      tagger: taggerG,
      category: "Scam",
      deposit: 50_000_000n,
      createdAt: 1_700_000_000n,
      status: "Active",
    });
  });

  it("Option None (Void) için null verir", () => {
    expect(parseQueryRecord(xdr.ScVal.scvVoid())).toBeNull();
    expect(parseLabel(xdr.ScVal.scvVoid())).toBeNull();
  });

  it("bilinmeyen durum adını reddeder", () => {
    expect(() => parseQueryRecord(queryRecordSc("Garip"))).toThrow(ChainError);
  });
});

describe("getQuery", () => {
  it("var olan emaneti döndürür", async () => {
    const { rpc: r } = fakeRpc({ simulateTransaction: vi.fn(async () => simOk(queryRecordSc("Open"))) });
    const rec = await chainWith(r).getQuery(NONCE);
    expect(rec).toEqual({ payer: payerG, amount: 1_000_000n, status: "Open" });
  });

  it("emanet yoksa null döndürür", async () => {
    const { rpc: r } = fakeRpc();
    expect(await chainWith(r).getQuery(NONCE)).toBeNull();
  });

  it("simülasyon hatasında ChainError fırlatır", async () => {
    const { rpc: r } = fakeRpc({
      simulateTransaction: vi.fn(async () => ({ id: "1", latestLedger: 1, events: [], _parsed: true, error: "boom" })),
    });
    await expect(chainWith(r).getQuery(NONCE)).rejects.toThrow(ChainError);
  });

  it("geçersiz nonce'ta ağa hiç gitmez", async () => {
    const { rpc: r, calls } = fakeRpc();
    await expect(chainWith(r).getQuery("xyz")).rejects.toThrow(ChainError);
    expect(calls.getAccount).toBe(0);
  });
});

describe("settleQuery", () => {
  it("settle_query çağırır, admin ile imzalar ve etiketi döndürür", async () => {
    const f = fakeRpc({
      pollTransaction: vi.fn(async () => ({ status: "SUCCESS", returnValue: labelSc() })),
    });
    const result = await chainWith(f.rpc).settleQuery(NONCE, KEY);

    expect(result.txHash).toBe("abc123");
    expect(result.label?.category).toBe("Scam");

    // Gönderilen işlem: settle_query fonksiyonu, tek imza (admin).
    const sent = f.mocks.sendTransaction.mock.calls[0] as unknown as [
      { signatures: unknown[]; operations: Array<{ func: xdr.HostFunction }> },
    ];
    const tx = sent[0];
    expect(tx.signatures).toHaveLength(1);
    const func = tx.operations[0]!.func as xdr.HostFunctionInvokeContract;
    expect(func.type).toBe("hostFunctionTypeInvokeContract");
    expect(String(func.invokeContract.functionName)).toBe("settle_query");
    expect(func.invokeContract.args).toHaveLength(2); // nonce + anahtar
  });

  it("kayıt yoksa label null döner (ücret zincirde iade edilir)", async () => {
    const { rpc: r } = fakeRpc();
    const result = await chainWith(r).settleQuery(NONCE, KEY);
    expect(result.label).toBeNull();
  });

  it("ağ işlemi kabul etmezse ChainError fırlatır", async () => {
    const { rpc: r } = fakeRpc({ sendTransaction: vi.fn(async () => ({ status: "ERROR", hash: "dead" })) });
    await expect(chainWith(r).settleQuery(NONCE, KEY)).rejects.toThrow(ChainError);
  });

  it("işlem başarısız olursa ChainError fırlatır ve hash'i taşır", async () => {
    const { rpc: r } = fakeRpc({ pollTransaction: vi.fn(async () => ({ status: "FAILED" })) });
    await expect(chainWith(r).settleQuery(NONCE, KEY)).rejects.toMatchObject({
      name: "ChainError",
      txHash: "abc123",
    });
  });

  it("hazırlama (simülasyon) hatasını ChainError'a çevirir", async () => {
    const { rpc: r } = fakeRpc({
      prepareTransaction: vi.fn(async () => {
        throw new Error("contract error #6");
      }),
    });
    await expect(chainWith(r).settleQuery(NONCE, KEY)).rejects.toThrow(ChainError);
  });

  it("geçersiz anahtarda ağa hiç gitmez", async () => {
    const { rpc: r, calls } = fakeRpc();
    await expect(chainWith(r).settleQuery(NONCE, "abcd")).rejects.toThrow(ChainError);
    expect(calls.getAccount).toBe(0);
  });
});
