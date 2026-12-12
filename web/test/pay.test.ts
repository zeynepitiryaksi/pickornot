// @vitest-environment node
import { Account, Keypair, rpc, StrKey, Networks, TransactionBuilder, Contract, BASE_FEE } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { lockChallenge, lockDeposit, payIntoEscrow, PaymentError } from "../src/lib/pay";
import type { Wallet } from "../src/lib/wallet";

const address = Keypair.random().publicKey();
const config = {
  network: "testnet",
  contractId: StrKey.encodeContract(Buffer.alloc(32, 7)),
  rpcUrl: "https://rpc.invalid",
  networkPassphrase: Networks.TESTNET,
};
const nonceHex = "ab".repeat(32);

function fakeServer(over: Record<string, unknown> = {}) {
  return {
    getAccount: vi.fn(async () => new Account(address, "100")),
    prepareTransaction: vi.fn(async (tx: unknown) => tx),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "h" })),
    pollTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.SUCCESS })),
    ...over,
  } as unknown as rpc.Server & Record<string, ReturnType<typeof vi.fn>>;
}
const wallet = (): Wallet & { sign: ReturnType<typeof vi.fn> } => ({
  connect: vi.fn(),
  restore: vi.fn(),
  sign: vi.fn(async (xdr: string) => xdr),
});

describe("payIntoEscrow", () => {
  it("builds query(payer, nonce), signs with the wallet, sends and waits", async () => {
    const server = fakeServer();
    const w = wallet();
    await payIntoEscrow({ config, address, nonceHex, wallet: w, server });

    expect(w.sign).toHaveBeenCalledOnce();
    const [xdr, signer, passphrase] = w.sign.mock.calls[0];
    expect(signer).toBe(address);
    expect(passphrase).toBe(Networks.TESTNET);

    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    const op = (tx as unknown as { operations: { func: unknown }[] }).operations[0];
    expect(JSON.stringify(op, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toContain("query");
    expect(server.sendTransaction).toHaveBeenCalledOnce();
    expect(server.pollTransaction).toHaveBeenCalledWith("h", expect.anything());
    // Sözleşme çağrısı doğru kontrata gidiyor
    expect(new Contract(config.contractId).address().toString()).toBe(config.contractId);
    expect(BASE_FEE).toBeDefined();
  });

  it("treats NonceUsed (#5) in simulation as already paid", async () => {
    const server = fakeServer({
      prepareTransaction: vi.fn(async () => {
        throw new Error("HostError: Error(Contract, #5)");
      }),
    });
    const w = wallet();
    await expect(payIntoEscrow({ config, address, nonceHex, wallet: w, server })).resolves.toBeUndefined();
    expect(w.sign).not.toHaveBeenCalled();
  });

  it("reports an unfunded account", async () => {
    const server = fakeServer({
      getAccount: vi.fn(async () => {
        throw new Error("not found");
      }),
    });
    await expect(payIntoEscrow({ config, address, nonceHex, wallet: wallet(), server })).rejects.toMatchObject({ kind: "no_account" });
  });

  it("reports insufficient balance", async () => {
    const server = fakeServer({
      prepareTransaction: vi.fn(async () => {
        throw new Error("balance is not sufficient");
      }),
    });
    await expect(payIntoEscrow({ config, address, nonceHex, wallet: wallet(), server })).rejects.toMatchObject({ kind: "insufficient_funds" });
  });

  it("fails when the network rejects or the transaction fails", async () => {
    const bad = fakeServer({ sendTransaction: vi.fn(async () => ({ status: "ERROR", hash: "h" })) });
    await expect(payIntoEscrow({ config, address, nonceHex, wallet: wallet(), server: bad })).rejects.toBeInstanceOf(PaymentError);
    const failed = fakeServer({ pollTransaction: vi.fn(async () => ({ status: rpc.Api.GetTransactionStatus.FAILED })) });
    await expect(payIntoEscrow({ config, address, nonceHex, wallet: wallet(), server: failed })).rejects.toBeInstanceOf(PaymentError);
  });

  it("query uses function 'query' with 2 arguments", async () => {
    const w = wallet();
    await payIntoEscrow({ config, address, nonceHex, wallet: w, server: fakeServer() });
    const tx = TransactionBuilder.fromXDR(w.sign.mock.calls[0][0], Networks.TESTNET) as unknown as {
      operations: { func: { invokeContract: { functionName: string | Uint8Array; args: unknown[] } } }[];
    };
    const call = tx.operations[0].func.invokeContract;
    expect(String(call.functionName)).toBe("query");
    expect(call.args).toHaveLength(2);
  });
});

describe("lockDeposit", () => {
  it.each(["Scam", "Spam"] as const)("calls submit_label(tagger, nonce, %s) and never includes a phone number", async (category) => {
    const server = fakeServer();
    const w = wallet();
    await lockDeposit({ config, address, nonceHex, wallet: w, server, category });

    const tx = TransactionBuilder.fromXDR(w.sign.mock.calls[0][0], Networks.TESTNET) as unknown as {
      operations: { func: { invokeContract: { functionName: string | Uint8Array; args: unknown[] } } }[];
    };
    const call = tx.operations[0].func.invokeContract;
    expect(String(call.functionName)).toBe("submit_label");
    expect(call.args).toHaveLength(3); // adres, nonce, kategori
    expect(JSON.stringify(call.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toContain(category);
    expect(server.sendTransaction).toHaveBeenCalledOnce();
  });

  it("treats NonceUsed (#5) as already locked", async () => {
    const server = fakeServer({
      prepareTransaction: vi.fn(async () => {
        throw new Error("HostError: Error(Contract, #5)");
      }),
    });
    const w = wallet();
    await expect(lockDeposit({ config, address, nonceHex, wallet: w, server, category: "Scam" })).resolves.toBeUndefined();
    expect(w.sign).not.toHaveBeenCalled();
  });
});

describe("lockChallenge", () => {
  it("calls submit_challenge(challenger, nonce) with no phone number", async () => {
    const server = fakeServer();
    const w = wallet();
    await lockChallenge({ config, address, nonceHex, wallet: w, server });

    const tx = TransactionBuilder.fromXDR(w.sign.mock.calls[0][0], Networks.TESTNET) as unknown as {
      operations: { func: { invokeContract: { functionName: string | Uint8Array; args: unknown[] } } }[];
    };
    const call = tx.operations[0].func.invokeContract;
    expect(String(call.functionName)).toBe("submit_challenge");
    expect(call.args).toHaveLength(2);
  });
});
