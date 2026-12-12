import { useEffect, useRef } from "react";
import type { ChallengeResult } from "../lib/api";
import { CHALLENGE_DEPOSIT_XLM } from "../lib/constants";
import { formatE164 } from "../lib/phone";
import { Check } from "./icons";

interface Props {
  phone: string;
  result: ChallengeResult;
  onReset: () => void;
}

export function ChallengeResultCard({ phone, result, onReset }: Props) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  const filed = result.status === "challenged";

  return (
    <section className="card result" aria-live="polite">
      <h1 ref={head} tabIndex={-1} className={`verdict ${filed ? "verdict-green" : "verdict-amber"}`}>
        {filed ? <Check width={26} height={26} /> : null}
        <span>{filed ? "Challenge filed" : "Can't challenge this one"}</span>
      </h1>
      <p className="result-number">{formatE164(phone)}</p>
      {filed ? (
        <>
          <p className="result-line">The report is now under review.</p>
          <p className="result-sub">Until the referee decides, lookups of this number return no result and are refunded.</p>
          <div className="ledger">
            <strong>{CHALLENGE_DEPOSIT_XLM} XLM locked</strong>
            <span>Waiting for the referee</span>
          </div>
        </>
      ) : (
        <>
          <p className="result-line">There is no open report you can challenge.</p>
          <p className="result-sub">
            The number may have no report, the window may be over, the report may already be disputed, or it may be your own.
          </p>
          <div className="ledger ledger-green">
            <strong>Refunded: {CHALLENGE_DEPOSIT_XLM} XLM</strong>
            <span>Released from escrow</span>
          </div>
        </>
      )}
      <button type="button" className="btn btn-primary btn-block" onClick={onReset}>
        Challenge another number
      </button>
    </section>
  );
}
