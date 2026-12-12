import { useId } from "react";
import { CHALLENGE_DEPOSIT_XLM, DEPOSIT_XLM, FEE_XLM } from "../lib/constants";
import { COUNTRIES, phoneHint, type Country, type PhoneCheck } from "../lib/phone";
import type { Category } from "../lib/pay";
import { Chevron } from "./icons";
import { ProgressList } from "./ProgressList";
import type { Mode } from "./Tabs";

export type Progress = "paying" | "looking" | null;

interface Props {
  mode: Exclude<Mode, "earnings">;
  country: Country;
  onCountry: (c: Country) => void;
  value: string;
  onValue: (v: string) => void;
  check: PhoneCheck;
  category: Category;
  onCategory: (c: Category) => void;
  walletConnected: boolean;
  connecting: boolean;
  progress: Progress;
  onSubmit: () => void;
  onConnect: () => void;
}

export function LookupCard(p: Props) {
  const id = useId();
  const report = p.mode === "report";
  const challenge = p.mode === "challenge";
  const busy = p.progress !== null;
  const valid = p.check.ok;
  const hint = !p.check.ok && p.value.trim() !== "" ? phoneHint(p.check.reason) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !valid) return;
    if (!p.walletConnected) p.onConnect();
    else p.onSubmit();
  };

  return (
    <form className="card lookup" onSubmit={submit} noValidate>
      <label htmlFor={id} className="label">
        Phone number
      </label>
      <div className={`field${hint ? " field-error" : ""}`}>
        <div className="cc">
          <span className="cc-iso">{p.country.iso}</span>
          <span className="cc-dial">+{p.country.dial}</span>
          <Chevron />
          <select
            aria-label="Country code"
            value={p.country.iso}
            disabled={busy}
            onChange={(e) => p.onCountry(COUNTRIES.find((c) => c.iso === e.target.value) ?? COUNTRIES[0])}
          >
            {COUNTRIES.map((c) => (
              <option key={c.iso} value={c.iso}>
                {c.iso} +{c.dial} · {c.name}
              </option>
            ))}
          </select>
        </div>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          spellCheck={false}
          placeholder={p.country.placeholder}
          value={p.value}
          disabled={busy}
          onChange={(e) => p.onValue(e.target.value)}
          aria-invalid={hint ? true : undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
      </div>
      {hint && (
        <p id={`${id}-hint`} className="hint-error">
          {hint}
        </p>
      )}

      {report && (
        <fieldset className="kind" disabled={busy}>
          <legend className="label">What kind of number is it?</legend>
          <div className="kind-options">
            {(["Scam", "Spam"] as const).map((c) => (
              <label key={c} className={`kind-option kind-${c.toLowerCase()}${p.category === c ? " kind-selected" : ""}`}>
                <input type="radio" name={`${id}-kind`} value={c} checked={p.category === c} onChange={() => p.onCategory(c)} />
                <strong>{c}</strong>
                <span>{c === "Scam" ? "Tries to steal money or data" : "Unwanted sales or promo calls"}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {busy ? (
        <ProgressList
          step={p.progress ?? "paying"}
          payingText={
            challenge
              ? `Locking ${CHALLENGE_DEPOSIT_XLM} XLM deposit…`
              : report
                ? `Locking ${DEPOSIT_XLM} XLM deposit…`
                : `Paying ${FEE_XLM} XLM into escrow…`
          }
          lookingText={challenge ? "Filing the challenge…" : report ? "Adding the number to the list…" : "Looking up the number…"}
          hint={`${p.progress === "paying" ? "Confirm the request in your wallet. " : "This takes a few seconds. "}Keep this tab open.`}
        />
      ) : (
        <>
          <button type="submit" className="btn btn-primary btn-block" disabled={!valid || p.connecting}>
            {!p.walletConnected && valid
              ? p.connecting
                ? "Connecting…"
                : "Connect wallet to continue"
              : challenge
                ? "Challenge report"
                : report
                  ? "Report number"
                  : "Check number"}
          </button>
          <p className="helper">
            {challenge
              ? `${CHALLENGE_DEPOSIT_XLM} XLM deposit. If the referee agrees the report is unfair, you get it back plus half of the reporter's deposit.`
              : report
                ? `${DEPOSIT_XLM} XLM deposit, locked while your report stands. You earn 80% of every lookup.`
                : `${FEE_XLM} XLM per lookup. No record found? You're not charged.`}
          </p>
          {challenge && (
            <p className="helper helper-note">
              Only challenge reports you know are wrong. If the referee keeps the report, you lose your deposit.
            </p>
          )}
          {report && <p className="helper helper-note">Only report numbers used for scams or spam, never a private person.</p>}
        </>
      )}
    </form>
  );
}
