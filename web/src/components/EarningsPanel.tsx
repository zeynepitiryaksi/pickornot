import { useCallback, useEffect, useState } from "react";
import type { PublicConfig } from "../lib/api";
import { formatXlm } from "../lib/earnings";
import { PaymentError } from "../lib/pay";
import { WalletError } from "../lib/wallet";

interface Props {
  address: string | null;
  connecting: boolean;
  onConnect: () => void;
  getConfig: () => Promise<PublicConfig>;
  read: (config: PublicConfig, address: string) => Promise<bigint>;
  claim: (config: PublicConfig, address: string) => Promise<bigint>;
}

type Load = { state: "loading" } | { state: "ready"; balance: bigint } | { state: "error" };

function claimMessage(e: unknown): string {
  if (e instanceof WalletError && e.kind === "rejected") return "You declined the request in your wallet. Nothing was withdrawn.";
  if (e instanceof PaymentError && e.kind === "nothing_to_claim") return "There is nothing to withdraw yet.";
  if (e instanceof PaymentError && e.kind === "no_account") return e.message;
  return "The withdrawal didn't go through. Nothing was withdrawn. Try again in a moment.";
}

export function EarningsPanel({ address, connecting, onConnect, getConfig, read, claim }: Props) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [claiming, setClaiming] = useState(false);
  const [withdrawn, setWithdrawn] = useState<bigint | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!address) return;
    setLoad({ state: "loading" });
    try {
      const cfg = await getConfig();
      setLoad({ state: "ready", balance: await read(cfg, address) });
    } catch {
      setLoad({ state: "error" });
    }
  }, [address, getConfig, read]);

  useEffect(() => {
    setWithdrawn(null);
    setError(null);
    void refresh();
  }, [refresh]);

  if (!address) {
    return (
      <section className="card earnings">
        <p className="earn-label">Connect your wallet to see what your reports have earned.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={onConnect} disabled={connecting}>
          {connecting ? "Connecting…" : "Connect wallet"}
        </button>
      </section>
    );
  }

  const withdraw = async () => {
    setClaiming(true);
    setError(null);
    setWithdrawn(null);
    try {
      const cfg = await getConfig();
      const amount = await claim(cfg, address);
      setWithdrawn(amount);
      setLoad({ state: "ready", balance: 0n });
      void refresh().then(() => undefined);
    } catch (e) {
      setError(claimMessage(e));
    } finally {
      setClaiming(false);
    }
  };

  const balance = load.state === "ready" ? load.balance : null;
  const empty = balance !== null && balance <= 0n;

  return (
    <section className="card earnings" aria-live="polite">
      <p className="earn-label">Available to withdraw</p>
      <p className="earn-amount">
        {load.state === "loading" && "…"}
        {load.state === "error" && "—"}
        {balance !== null && (
          <>
            {formatXlm(balance)} <span>XLM</span>
          </>
        )}
      </p>

      {load.state === "error" && (
        <p className="hint-error" role="alert">
          Couldn't read your earnings from the network.{" "}
          <button type="button" className="link-btn" onClick={() => void refresh()}>
            Try again
          </button>
        </p>
      )}
      {withdrawn !== null && <p className="earn-ok">Withdrawn {formatXlm(withdrawn)} XLM to your wallet.</p>}
      {error && (
        <p className="hint-error" role="alert">
          {error}
        </p>
      )}

      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={claiming || balance === null || empty}
        onClick={() => void withdraw()}
      >
        {claiming
          ? "Confirm in your wallet…"
          : empty
            ? "Nothing to withdraw yet"
            : balance !== null
              ? `Withdraw ${formatXlm(balance)} XLM`
              : "Withdraw"}
      </button>
      <p className="helper">Every lookup of a number you reported adds 80% of the fee here.</p>
      <p className="helper helper-note">
        Your 5 XLM deposits are separate: they stay locked while the report stands.{" "}
        <button type="button" className="link-btn" onClick={() => void refresh()} disabled={claiming}>
          Refresh
        </button>
      </p>
    </section>
  );
}
