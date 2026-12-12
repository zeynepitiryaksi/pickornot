import { Address, BASE_FEE, Contract, nativeToScVal, rpc, scValToNative, Transaction, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { PublicConfig } from "./api";
import type { Wallet } from "./wallet";

export class PaymentError extends Error {
  constructor(
    public kind: "insufficient_funds" | "no_account" | "nothing_to_claim" | "nothing_to_release" | "failed",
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

export type Category = "Spam" | "Scam";

interface EscrowOpts {
  config: PublicConfig;
  address: string;
  nonceHex: string;
  wallet: Wallet;
  server?: rpc.Server;
}

/** Sözleşmede query(payer, nonce) çağırır: sorgu ücreti emanete kilitlenir. */
export function payIntoEscrow(opts: EscrowOpts): Promise<void> {
  return callEscrow("query", [], opts);
}

/**
 * Sözleşmede submit_label(tagger, nonce, category) çağırır: depozito emanete kilitlenir.
 * Numara ya da anahtar BURADA YOK; etiketi sunucu yazar.
 */
export function lockDeposit(opts: EscrowOpts & { category: Category }): Promise<void> {
  // Birim değerli enum, sözleşmede [Sembol] biçimindedir.
  const category = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(opts.category)]);
  return callEscrow("submit_label", [category], opts);
}

/**
 * Sözleşmede submit_challenge(challenger, nonce) çağırır: itiraz teminatı emanete kilitlenir.
 * Numara ya da anahtar BURADA YOK; itirazı sunucu işler.
 */
export function lockChallenge(opts: EscrowOpts): Promise<void> {
  return callEscrow("submit_challenge", [], opts);
}

/**
 * Emanet çağrısı: ilk iki argüman (adres, nonce) ortaktır.
 * Sözleşme hatası #5 (NonceUsed): önceki deneme aslında sonuçlanmış, para zaten emanette; başarı sayılır.
 */
async function callEscrow(fn: "query" | "submit_label" | "submit_challenge", extraArgs: xdr.ScVal[], opts: EscrowOpts): Promise<void> {
  const { config, address, nonceHex, wallet, server } = opts;
  await invokeWithWallet({
    config,
    address,
    wallet,
    server,
    fn,
    args: [new Address(address).toScVal(), nativeToScVal(hexToBytes(nonceHex), { type: "bytes" }), ...extraArgs],
    tolerate: /Error\(Contract, #5\)/,
  });
}

/**
 * Cüzdanla imzalanan sözleşme çağrısı: işlemi kur -> simüle et/hazırla -> imzala -> gönder -> sonucu bekle.
 * Dönen değer: işlemin dönüş değeri (yoksa undefined).
 * `tolerate`: hazırlama hatası bu desenle eşleşirse hata sayılmaz ve undefined döner.
 */
export async function invokeWithWallet(opts: {
  config: PublicConfig;
  address: string;
  wallet: Wallet;
  server?: rpc.Server;
  fn: string;
  args: xdr.ScVal[];
  tolerate?: RegExp;
}): Promise<xdr.ScVal | undefined> {
  const { config, address, wallet, fn, args } = opts;
  const server = opts.server ?? new rpc.Server(config.rpcUrl);

  let account;
  try {
    account = await server.getAccount(address);
  } catch {
    throw new PaymentError("no_account", "This wallet has no Testnet account yet. Fund it with Friendbot first.");
  }

  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(new Contract(config.contractId).call(fn, ...args))
    .setTimeout(120)
    .build();

  let prepared;
  try {
    prepared = await server.prepareTransaction(tx);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (opts.tolerate?.test(msg)) return undefined;
    // NothingToClaim (#8)
    if (/Error\(Contract, #8\)/.test(msg)) {
      throw new PaymentError("nothing_to_claim", "There is nothing to withdraw yet.");
    }
    // DepositNotReleasable (#14)
    if (/Error\(Contract, #14\)/.test(msg)) {
      throw new PaymentError("nothing_to_release", "There is no deposit to release yet.");
    }
    // İşlem simülasyonu, bakiye yetmediğinde token transferinde hata verir.
    if (/balance|insufficient|underfunded/i.test(msg)) {
      throw new PaymentError("insufficient_funds", "Not enough XLM in this wallet.");
    }
    throw new PaymentError("failed", "The request could not be prepared.");
  }

  const signedXdr = await wallet.sign(prepared.toXDR(), address, config.networkPassphrase);
  const signed = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase) as Transaction;

  const sent = await server.sendTransaction(signed);
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    throw new PaymentError("failed", "The network did not accept the request.");
  }

  const done = await server.pollTransaction(sent.hash, { attempts: 30, sleepStrategy: () => 1000 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new PaymentError("failed", "The request did not go through.");
  }
  return done.returnValue;
}

/** Salt okuma: simüle eder, imza ya da ücret gerekmez. */
export async function readContract(opts: {
  config: PublicConfig;
  address: string;
  server?: rpc.Server;
  fn: string;
  args: xdr.ScVal[];
}): Promise<unknown> {
  const server = opts.server ?? new rpc.Server(opts.config.rpcUrl);
  const account = await server.getAccount(opts.address);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: opts.config.networkPassphrase })
    .addOperation(new Contract(opts.config.contractId).call(opts.fn, ...opts.args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new PaymentError("failed", "Could not read from the network.");
  if (!rpc.Api.isSimulationSuccess(sim) || sim.result === undefined) {
    throw new PaymentError("failed", "Could not read from the network.");
  }
  return scValToNative(sim.result.retval);
}
