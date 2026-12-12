import { Address, scValToNative, type rpc } from "@stellar/stellar-sdk";
import type { PublicConfig } from "./api";
import { invokeWithWallet, PaymentError, readContract } from "./pay";
import type { Wallet } from "./wallet";

/** Sözleşmedeki DepositSummary (stroop; zamanlar unix saniye). */
export interface DepositSummary {
  releasable: bigint;
  locked: bigint;
  /** En yakın açılış zamanı (unix sn); kilitli yoksa 0. */
  nextUnlock: number;
}

/** Etiketleyenin depozito özeti. Herkese açık okuma; anahtar gerekmez. */
export async function readDeposits(opts: { config: PublicConfig; address: string; server?: rpc.Server }): Promise<DepositSummary> {
  const v = (await readContract({
    config: opts.config,
    address: opts.address,
    server: opts.server,
    fn: "deposits",
    args: [new Address(opts.address).toScVal()],
  })) as { releasable?: unknown; locked?: unknown; next_unlock?: unknown } | null;
  if (!v || typeof v.releasable !== "bigint" || typeof v.locked !== "bigint" || (typeof v.next_unlock !== "bigint" && typeof v.next_unlock !== "number")) {
    throw new PaymentError("failed", "Unexpected answer from the network.");
  }
  return { releasable: v.releasable, locked: v.locked, nextUnlock: Number(v.next_unlock) };
}

/** release_all(tagger): süresi dolmuş tüm depozitoları cüzdana iade ettirir. İade edilen miktarı (stroop) döner. */
export async function releaseDeposits(opts: {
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
    fn: "release_all",
    args: [new Address(opts.address).toScVal()],
  });
  const amount = ret === undefined ? undefined : scValToNative(ret);
  if (typeof amount !== "bigint") throw new PaymentError("failed", "The release finished but the amount is unknown.");
  return amount;
}

/** Açılış zamanı için kısa tarih: "Dec 19, 2026". */
export function formatUnlock(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
