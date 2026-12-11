import { Address, scValToNative, type rpc } from "@stellar/stellar-sdk";
import type { PublicConfig } from "./api";
import { invokeWithWallet, PaymentError, readContract } from "./pay";
import type { Wallet } from "./wallet";

/** Stroop (1 XLM = 10.000.000) -> okunur XLM: 800000n -> "0.08". Gereksiz sıfırlar atılır. */
export function formatXlm(stroops: bigint): string {
  const neg = stroops < 0n;
  const abs = neg ? -stroops : stroops;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** Etiketleyenin çekilmemiş kazancı (stroop). Herkese açık okuma; anahtar gerekmez. */
export async function readEarnings(opts: { config: PublicConfig; address: string; server?: rpc.Server }): Promise<bigint> {
  const v = await readContract({
    config: opts.config,
    address: opts.address,
    server: opts.server,
    fn: "earnings",
    args: [new Address(opts.address).toScVal()],
  });
  if (typeof v !== "bigint") throw new PaymentError("failed", "Unexpected answer from the network.");
  return v;
}

/** claim(tagger): biriken kazancın tamamını cüzdana çeker. Çekilen miktarı (stroop) döner. */
export async function claimEarnings(opts: {
  config: PublicConfig;
  address: string;
  wallet: Wallet;
  server?: rpc.Server;
}): Promise<bigint> {
  const ret = await invokeWithWallet({
    config: opts.config,
    address: opts.address,
    wallet: opts.wallet,
    server: opts.server,
    fn: "claim",
    args: [new Address(opts.address).toScVal()],
  });
  const amount = ret === undefined ? undefined : scValToNative(ret);
  if (typeof amount !== "bigint") throw new PaymentError("failed", "The withdrawal finished but the amount is unknown.");
  return amount;
}
