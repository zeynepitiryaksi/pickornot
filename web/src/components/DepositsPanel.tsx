import { useCallback, useEffect, useState } from "react";
import type { PublicConfig } from "../lib/api";
import { formatUnlock, type DepositSummary } from "../lib/deposits";
import { formatXlm } from "../lib/earnings";
import { PaymentError } from "../lib/pay";
import { WalletError } from "../lib/wallet";

interface Props {
  address: string;
  getConfig: () => Promise<PublicConfig>;
  read: (config: PublicConfig, address: string) => Promise<DepositSummary>;
  release: (config: PublicConfig, address: string) => Promise<bigint>;
}

type Load = { state: "loading" } | { state: "ready"; summary: DepositSummary } | { state: "error" };

function releaseMessage(e: unknown): string {
  if (e instanceof WalletError && e.kind === "rejected") return "You declined the request in your wallet. Nothing was released.";
  if (e instanceof PaymentError && (e.kind === "nothing_to_release" || e.kind === "no_account")) return e.message;
  return "The release didn't go through. Nothing was released. Try again in a moment.";
}

export function DepositsPanel({ address, getConfig, read, release }: Props) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [busy, setBusy] = useState(false);
  const [released, setReleased] = useState<bigint | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoad({ state: "loading" });
    try {
      const cfg = await getConfig();
      setLoad({ state: "ready", summary: await read(cfg, address) });
    } catch {
      setLoad({ state: "error" });
    }
  }, [address, getConfig, read]);

  useEffect(() => {
    setReleased(null);
    setError(null);
    void refresh();
  }, [refresh]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setReleased(null);
    try {
      const cfg = await getConfig();
      const amount = await release(cfg, address);
      setReleased(amount);
      await refresh();
    } catch (e) {
      setError(releaseMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const s = load.state === "ready" ? load.summary : null;
  const none = s !== null && s.releasable <= 0n;
  const nothingAtAll = s !== null && s.releasable <= 0n && s.locked <= 0n;

  return (
    <section className="card deposits" aria-live="polite" aria-label="Your deposits">
      <h2 className="deposits-title">Your deposits</h2>
      {load.state === "loading" && <p className="helper">Loading…</p>}
      {load.state === "error" && (
        <p className="hint-error" role="alert">
          Couldn't read your deposits from the network.{" "}
          <button type="button" className="link-btn" onClick={() => void refresh()}>
            Try again
          </button>
        </p>
      )}
      {s && nothingAtAll && <p className="helper">You have no deposits yet. Report a number to lock one.</p>}
      {s && !nothingAtAll && (
        <dl className="dep-rows">
          <div>
            <dt>Ready to release</dt>
            <dd>{formatXlm(s.releasable)} XLM</dd>
          </div>
          <div>
            <dt>Locked</dt>
            <dd>{formatXlm(s.locked)} XLM</dd>
          </div>
        </dl>
      )}
      {s && s.locked > 0n && s.nextUnlock > 0 && (
        <p className="helper">Next deposit unlocks on {formatUnlock(s.nextUnlock)}. Until then anyone can challenge that report.</p>
      )}
      {released !== null && <p className="earn-ok">Released {formatXlm(released)} XLM to your wallet.</p>}
      {error && (
        <p className="hint-error" role="alert">
          {error}
        </p>
      )}
      {s && !nothingAtAll && (
        <button type="button" className="btn btn-primary btn-block" disabled={busy || none} onClick={() => void run()}>
          {busy ? "Confirm in your wallet…" : none ? "Nothing to release yet" : `Release ${formatXlm(s.releasable)} XLM`}
        </button>
      )}
    </section>
  );
}
