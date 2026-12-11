import { useEffect, useRef } from "react";
import type { TagResult } from "../lib/api";
import { DEPOSIT_XLM } from "../lib/constants";
import { formatE164 } from "../lib/phone";
import type { Category } from "../lib/pay";
import { Check } from "./icons";

interface Props {
  phone: string;
  category: Category;
  result: TagResult;
  onReset: () => void;
}

export function ReportResultCard({ phone, category, result, onReset }: Props) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  const added = result.status === "added";

  return (
    <section className="card result" aria-live="polite">
      <h1 ref={head} tabIndex={-1} className={`verdict ${added ? "verdict-green" : "verdict-amber"}`}>
        {added ? <Check width={26} height={26} /> : null}
        <span>{added ? "Number reported" : "Already on the list"}</span>
      </h1>
      <p className="result-number">{formatE164(phone)}</p>
      {added ? (
        <>
          <p className="result-line">Reported as {category === "Scam" ? "a scam" : "spam"}</p>
          <p className="result-sub">You earn 80% of every lookup of this number.</p>
          <div className="ledger">
            <strong>{DEPOSIT_XLM} XLM locked</strong>
            <span>Challenge window: 7 days</span>
          </div>
        </>
      ) : (
        <>
          <p className="result-line">Someone reported this number first.</p>
          <p className="result-sub">Each number has a single report.</p>
          <div className="ledger ledger-green">
            <strong>Refunded: {DEPOSIT_XLM} XLM</strong>
            <span>Released from escrow</span>
          </div>
        </>
      )}
      <button type="button" className="btn btn-primary btn-block" onClick={onReset}>
        Report another number
      </button>
    </section>
  );
}
