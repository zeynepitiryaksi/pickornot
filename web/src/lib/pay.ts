import { Address, BASE_FEE, Contract, nativeToScVal, rpc, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import type { PublicConfig } from "./api";
import type { Wallet } from "./wallet";

export class PaymentError extends Error {
  constructor(
    public kind: "insufficient_funds" | "no_account" | "failed",
    message: string,
  ) {
    super(message);
    this.name = "PaymentError";
  }
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * Sözleşmede query(payer, nonce) çağırır: ücret emanete kilitlenir.
 * Adımlar: işlemi kur -> simüle et/hazırla -> cüzdanda imzala -> gönder -> sonucu bekle.
 */
export async function payIntoEscrow(opts: {
  config: PublicConfig;
  address: string;
  nonceHex: string;
  wallet: Wallet;
  server?: rpc.Server;
}): Promise<void> {
  const { config, address, nonceHex, wallet } = opts;
  const server = opts.server ?? new rpc.Server(config.rpcUrl);

  let account;
  try {
    account = await server.getAccount(address);
  } catch {
    throw new PaymentError("no_account", "This wallet has no Testnet account yet. Fund it with Friendbot first.");
  }

  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(
      new Contract(config.contractId).call(
        "query",
        new Address(address).toScVal(),
        nativeToScVal(hexToBytes(nonceHex), { type: "bytes" }),
      ),
    )
    .setTimeout(120)
    .build();

  let prepared;
  try {
    prepared = await server.prepareTransaction(tx);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Sözleşme hatası #5 = NonceUsed: önceki deneme aslında sonuçlanmış, ücret zaten emanette.
    if (/Error\(Contract, #5\)/.test(msg)) return;
    // İşlem simülasyonu, bakiye yetmediğinde token transferinde hata verir.
    if (/balance|insufficient|underfunded/i.test(msg)) {
      throw new PaymentError("insufficient_funds", "Not enough XLM in this wallet.");
    }
    throw new PaymentError("failed", "The payment could not be prepared.");
  }

  const signedXdr = await wallet.sign(prepared.toXDR(), address, config.networkPassphrase);
  const signed = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase) as Transaction;

  const sent = await server.sendTransaction(signed);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new PaymentError("failed", "The network did not accept the payment.");
  }

  const done = await server.pollTransaction(sent.hash, { attempts: 30, sleepStrategy: () => 1000 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new PaymentError("failed", "The payment did not go through.");
  }
}
