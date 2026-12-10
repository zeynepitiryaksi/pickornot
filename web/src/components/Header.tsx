import { useEffect, useRef, useState } from "react";
import { shortAddress } from "../lib/flow";
import { Chevron, LogoMark } from "./icons";

interface Props {
  address: string | null;
  connecting: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}

export function Header({ address, connecting, onConnect, onDisconnect }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <header className="header">
      <div className="brand">
        <LogoMark />
        <span className="wordmark">PickOrNot</span>
      </div>
      <div className="header-right">
        <span className="badge">Testnet</span>
        {address ? (
          <div className="wallet-menu" ref={ref}>
            <button
              type="button"
              className="btn btn-wallet"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              title={address}
            >
              <span className="dot" aria-hidden="true" />
              <span className="mono-ish">{shortAddress(address)}</span>
              <Chevron />
            </button>
            {open && (
              <div className="menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    void navigator.clipboard?.writeText(address).catch(() => undefined);
                    setOpen(false);
                  }}
                >
                  Copy address
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onDisconnect();
                  }}
                >
                  Disconnect
                </button>
              </div>
            )}
          </div>
        ) : (
          <button type="button" className="btn btn-outline" onClick={onConnect} disabled={connecting}>
            {connecting ? "Connecting…" : "Connect wallet"}
          </button>
        )}
      </div>
    </header>
  );
}
