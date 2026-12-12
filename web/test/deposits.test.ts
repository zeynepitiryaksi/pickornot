// @vitest-environment node
import { Account, Keypair, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { formatUnlock, readDeposits, releaseDeposits } from "../src/lib/deposits";
import { PaymentError } from "../src/lib/pay";
import type { Wallet } from "../src/lib/wallet";

const address = Keypair.random().publicKey();
const config = {
  network: "testnet",
  contractId: StrKey.encodeContract(Buffer.alloc(32, 7)),
  rpcUrl: "https://rpc.invalid",
  networkPassphrase: Networks.TESTNET,
};
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const summaryScVal = (releasable: bigint, locked: bigint, next: bigint) =>
  xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: nativeToScVal("locked", { type: "symbol" }), val: i128(locked) }),
    new xdr.ScMapEntry({ key: nativeToScVal("next_unlock", { type: "symbol" }), val: nativeToScVal(next, { type: "u64" }) }),
    new xdr.ScMapEntry({ key: nativeToScVal("releasable", { type: "symbol" }), val: i128(releasable) }),
  ]);
const simOk = (retval: unknown) =>
  ({ id: "1", latestLedger: 1, events: [], _parsed: true, transactionData: {}, minResourceFee: "100", result: { auth: [], retval } }) as never;

function fakeServer(over: Record<string, unknown> = {}) {
  return {
    getAccount: vi.fn(async () => new Account(address, "100")),
    simulateTransaction: vi.fn(async () => simOk(summaryScVal(50_000_000n, 100_000_000n, 1_800_000_000n))),
    prepareTransaction: vi.fn(async (tx: unknown) => tx),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "h" })),
    pollTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.SUCCESS, returnValue: i128(50_000_000n) })),
    ...over,
  } as unknown as rpc.Server & Record<string, ReturnType<typeof vi.fn>>;
}
const wallet = (): Wallet & { sign: ReturnType<typeof vi.fn> } => ({
  connect: vi.fn(),
  restore: vi.fn(),
  sign: vi.fn(async (x: string) => x),
});

describe("readDeposits", () => {
  it("deposits(who) özetini okur, imza istemez", async () => {
    const server = fakeServer();
    expect(await readDeposits({ config, address, server })).toEqual({
      releasable: 50_000_000n,
      locked: 100_000_000n,
      nextUnlock: 1_800_000_000,
    });
    expect(server.sendTransaction).not.toHaveBeenCalled();
  });

  it("beklenmeyen yanıtı reddeder", async () => {
    const server = fakeServer({ simulateTransaction: vi.fn(async () => simOk(nativeToScVal("x"))) });
    await expect(readDeposits({ config, address, server })).rejects.toBeInstanceOf(PaymentError);
  });
});

describe("releaseDeposits", () => {
  it("release_all(tagger) çağırır, imzalar ve iade edilen miktarı döner", async () => {
    const server = fakeServer();
    const w = wallet();
    expect(await releaseDeposits({ config, address, wallet: w, server })).toBe(50_000_000n);

    const tx = TransactionBuilder.fromXDR(w.sign.mock.calls[0][0], Networks.TESTNET) as unknown as {
      operations: { func: { invokeContract: { functionName: string | Uint8Array; args: unknown[] } } }[];
    };
    const call = tx.operations[0].func.invokeContract;
    expect(String(call.functionName)).toBe("release_all");
    expect(call.args).toHaveLength(1);
  });

  it("iade edilecek depozito yoksa (#14) anlaşılır hata verir ve imza istemez", async () => {
    const server = fakeServer({
      prepareTransaction: vi.fn(async () => {
        throw new Error("HostError: Error(Contract, #14)");
      }),
    });
    const w = wallet();
    await expect(releaseDeposits({ config, address, wallet: w, server })).rejects.toMatchObject({ kind: "nothing_to_release" });
    expect(w.sign).not.toHaveBeenCalled();
  });
});

describe("formatUnlock", () => {
  it("UTC tarihi döner", () => {
    expect(formatUnlock(1_800_000_000)).toBe("Jan 15, 2027");
  });
});
