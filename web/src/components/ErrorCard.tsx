import { useEffect, useRef, useState } from "react";
import type { UiError } from "../lib/flow";
import { Card, Clock, SearchMinus, Warning, WalletIcon } from "./icons";

const ICONS = { search: SearchMinus, card: Card, clock: Clock, wallet: WalletIcon, alert: Warning } as const;

interface Props {
  error: UiError;
  onAction: () => void;
}

export function ErrorCard({ error, onAction }: Props) {
  const [left, setLeft] = useState(error.waitSeconds ?? 0);
  const head = useRef<HTMLHeadingElement>(null);
  const Icon = ICONS[error.icon];

  useEffect(() => head.current?.focus(), []);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  return (
    <section className="card error-card" role="alert">
      <span className="error-icon">
        <Icon width={22} height={22} />
      </span>
      <h1 ref={head} tabIndex={-1}>
        {error.title}
      </h1>
      <p>{error.body}</p>
      <button type="button" className="btn btn-primary btn-block" disabled={left > 0} onClick={onAction}>
        {left > 0 ? `Try again in ${left}s` : error.actionLabel}
      </button>
    </section>
  );
}
