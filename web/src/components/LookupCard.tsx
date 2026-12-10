import { useId } from "react";
import { FEE_XLM } from "../lib/constants";
import { COUNTRIES, phoneHint, type Country, type PhoneCheck } from "../lib/phone";
import { Check, Chevron } from "./icons";

export type Progress = "paying" | "looking" | null;

interface Props {
  country: Country;
  onCountry: (c: Country) => void;
  value: string;
  onValue: (v: string) => void;
  check: PhoneCheck;
  walletConnected: boolean;
  connecting: boolean;
  progress: Progress;
  onSubmit: () => void;
  onConnect: () => void;
}

export function LookupCard(p: Props) {
  const id = useId();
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

      {busy ? (
        <>
          <ol className="progress" aria-live="polite">
            <li className={p.progress === "paying" ? "active" : "done"}>
              <span className="step-icon">{p.progress === "paying" ? <span className="spinner" /> : <Check width={14} height={14} />}</span>
              <span>Paying {FEE_XLM} XLM into escrow…</span>
            </li>
            <li className={p.progress === "looking" ? "active" : "pending"}>
              <span className="step-icon">{p.progress === "looking" ? <span className="spinner" /> : <span className="ring" />}</span>
              <span>Looking up the number…</span>
            </li>
          </ol>
          <p className="helper">
            {p.progress === "paying" ? "Confirm the payment in your wallet. " : "This takes a few seconds. "}Keep this tab open.
          </p>
        </>
      ) : (
        <>
          <button type="submit" className="btn btn-primary btn-block" disabled={!valid || p.connecting}>
            {!p.walletConnected && valid ? (p.connecting ? "Connecting…" : "Connect wallet to continue") : "Check number"}
          </button>
          <p className="helper">
            {FEE_XLM} XLM per lookup. No record found? You're not charged.
          </p>
        </>
      )}
    </form>
  );
}
