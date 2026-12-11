// @vitest-environment node
import { Account, Keypair, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { claimEarnings, formatXlm, readEarnings } from "../src/lib/earnings";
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
const simOk = (retval: unknown) =>
  ({ id: "1", latestLedger: 1, events: [], _parsed: true, transactionData: {}, minResourceFee: "100", result: { auth: [], retval } }) as never;

function fakeServer(over: Record<string, unknown> = {}) {
  return {
    getAccount: vi.fn(async () => new Account(address, "100")),
    simulateTransaction: vi.fn(async () => simOk(i128(800_000n))),
    prepareTransaction: vi.fn(async (tx: unknown) => tx),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "h" })),
    pollTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.SUCCESS, returnValue: i128(800_000n) })),
    ...over,
  } as unknown as rpc.Server & Record<string, ReturnType<typeof vi.fn>>;
}
const wallet = (): Wallet & { sign: ReturnType<typeof vi.fn> } => ({
  connect: vi.fn(),
  restore: vi.fn(),
  sign: vi.fn(async (xdr: string) => xdr),
});

describe("formatXlm", () => {
  it.each([
    [0n, "0"],
    [800_000n, "0.08"],
    [10_000_000n, "1"],
    [12_345_678n, "1.2345678"],
    [1n, "0.0000001"],
    [1_600_000n, "0.16"],
    [500_000_000n, "50"],
  ])("%s stroop -> %s XLM", (stroops, text) => {
    expect(formatXlm(stroops)).toBe(text);
  });
});

describe("readEarnings", () => {
  it("earnings(who) simülasyonundan bakiyeyi okur, imza istemez", async () => {
    const server = fakeServer();
    expect(await readEarnings({ config, address, server })).toBe(800_000n);
    expect(server.sendTransaction).not.toHaveBeenCalled();
  });

  it("beklenmeyen yanıtı reddeder", async () => {
    const server = fakeServer({ simulateTransaction: vi.fn(async () => simOk(nativeToScVal("x"))) });
    await expect(readEarnings({ config, address, server })).rejects.toBeInstanceOf(PaymentError);
  });
});

describe("claimEarnings", () => {
  it("claim(tagger) çağırır, cüzdanla imzalar ve çekilen miktarı döner", async () => {
    const server = fakeServer();
    const w = wallet();
    expect(await claimEarnings({ config, address, wallet: w, server })).toBe(800_000n);

    const tx = TransactionBuilder.fromXDR(w.sign.mock.calls[0][0], Networks.TESTNET) as unknown as {
      operations: { func: { invokeContract: { functionName: string | Uint8Array; args: unknown[] } } }[];
    };
    const call = tx.operations[0].func.invokeContract;
    expect(String(call.functionName)).toBe("claim");
    expect(call.args).toHaveLength(1);
  });

  it("çekilecek kazanç yoksa (#8) anlaşılır hata verir ve imza istemez", async () => {
    const server = fakeServer({
      prepareTransaction: vi.fn(async () => {
        throw new Error("HostError: Error(Contract, #8)");
      }),
    });
    const w = wallet();
    await expect(claimEarnings({ config, address, wallet: w, server })).rejects.toMatchObject({ kind: "nothing_to_claim" });
    expect(w.sign).not.toHaveBeenCalled();
  });

  it("işlem başarısız olursa hata verir", async () => {
    const server = fakeServer({ pollTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.FAILED })) });
    await expect(claimEarnings({ config, address, wallet: wallet(), server })).rejects.toBeInstanceOf(PaymentError);
  });
});
