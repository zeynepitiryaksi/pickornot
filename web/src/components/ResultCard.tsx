import { useEffect, useRef } from "react";
import { FEE_XLM } from "../lib/constants";
import { formatE164 } from "../lib/phone";
import { formatReportDate } from "../lib/flow";
import type { LookupResult } from "../lib/api";
import { Check, Warning } from "./icons";

interface Props {
  phone: string;
  result: LookupResult;
  onReset: () => void;
}

export function ResultCard({ phone, result, onReset }: Props) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);

  const found = result.status === "found";
  const tone = !found ? "green" : result.category === "Scam" ? "red" : "amber";
  const word = found ? result.category : "No record found";

  return (
    <>
      <section className="card result" aria-live="polite">
        <h1 ref={head} tabIndex={-1} className={`verdict verdict-${tone}`}>
          {found ? <Warning width={26} height={26} /> : <Check width={26} height={26} />}
          <span>{word}</span>
        </h1>
        <p className="result-number">{formatE164(phone)}</p>
        {found ? (
          <>
            <p className="result-line">Reported as {result.category === "Scam" ? "a scam" : "spam"}</p>
            <p className="result-sub">Reported on {formatReportDate(result.labeledAt)}</p>
            <div className="ledger">
              <strong>{FEE_XLM} XLM paid</strong>
              <span>Most goes to the reporter</span>
            </div>
          </>
        ) : (
          <>
            <p className="result-line">Nothing reported for this number.</p>
            <p className="result-sub">No report doesn't guarantee a caller is safe.</p>
            <div className="ledger ledger-green">
              <strong>Refunded: {FEE_XLM} XLM</strong>
              <span>Released from escrow</span>
            </div>
          </>
        )}
        <button type="button" className="btn btn-primary btn-block" onClick={onReset}>
          Check another number
        </button>
      </section>
      {found && (
        <p className="aside">
          {result.category === "Scam"
            ? "Don't share codes, passwords or card details with this caller."
            : "Likely an unwanted sales or promotional call."}
        </p>
      )}
    </>
  );
}
