import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchConfig as realFetchConfig, lookup as realLookup, type LookupResult, type PublicConfig } from "./lib/api";
import { describeError, runSession, type Session, type UiError } from "./lib/flow";
import { randomNonceHex } from "./lib/nonce";
import { payIntoEscrow as realPay } from "./lib/pay";
import { COUNTRIES, toE164, type Country } from "./lib/phone";
import { freighter, WalletError, type Wallet } from "./lib/wallet";
import { ErrorCard } from "./components/ErrorCard";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { LookupCard, type Progress } from "./components/LookupCard";
import { ResultCard } from "./components/ResultCard";
import { Steps } from "./components/Steps";

export interface AppDeps {
  wallet: Wallet;
  fetchConfig: () => Promise<PublicConfig>;
  lookup: (phone: string, nonce: string) => Promise<LookupResult>;
  pay: (opts: { config: PublicConfig; address: string; nonceHex: string; wallet: Wallet }) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
}

const defaultDeps: AppDeps = {
  wallet: freighter,
  fetchConfig: () => realFetchConfig(),
  lookup: (phone, nonce) => realLookup(phone, nonce),
  pay: realPay,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

type View =
  | { name: "form" }
  | { name: "progress"; step: Exclude<Progress, null> }
  | { name: "result"; phone: string; result: LookupResult }
  | { name: "error"; error: UiError };

type Theme = "light" | "dark";

function initialTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function walletNotice(e: unknown): { text: string; link?: boolean } {
  if (e instanceof WalletError) {
    if (e.kind === "not_installed") return { text: "Freighter wallet not found. Install it, then reload this page.", link: true };
    if (e.kind === "rejected") return { text: "Connection cancelled." };
    return { text: e.message };
  }
  return { text: "Could not connect to the wallet." };
}

export function App({ deps = defaultDeps }: { deps?: AppDeps }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; link?: boolean } | null>(null);
  const [country, setCountry] = useState<Country>(COUNTRIES[0]);
  const [value, setValue] = useState("");
  const [view, setView] = useState<View>({ name: "form" });
  const config = useRef<PublicConfig | null>(null);
  const session = useRef<Session | null>(null);

  useEffect(() => {
    let alive = true;
    void deps.wallet.restore().then((a) => alive && a && setAddress(a));
    void deps.fetchConfig().then(
      (c) => (config.current = c),
      () => undefined, // başarısızsa sorgu başlarken yeniden denenir
    );
    return () => {
      alive = false;
    };
  }, [deps]);

  const toggleTheme = useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("pickornot-theme", next);
    } catch {
      /* depolama kapalıysa yalnızca bu oturumda geçerli */
    }
  }, [theme]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setNotice(null);
    try {
      setAddress(await deps.wallet.connect());
    } catch (e) {
      setNotice(walletNotice(e));
    } finally {
      setConnecting(false);
    }
  }, [deps]);

  const run = useCallback(
    async (s: Session, cfg: PublicConfig, payer: string) => {
      setView({ name: "progress", step: s.paid ? "looking" : "paying" });
      try {
        const result = await runSession(
          {
            pay: (nonce) => deps.pay({ config: cfg, address: payer, nonceHex: nonce, wallet: deps.wallet }),
            lookup: deps.lookup,
            sleep: deps.sleep,
          },
          s,
          { onPaid: () => setView({ name: "progress", step: "looking" }) },
        );
        setView({ name: "result", phone: s.phone, result });
      } catch (e) {
        setView({ name: "error", error: describeError(e) });
      }
    },
    [deps],
  );

  const check = toE164(country.dial, value);

  const start = async () => {
    if (!check.ok || !address) return;
    let cfg = config.current;
    if (!cfg) {
      try {
        cfg = config.current = await deps.fetchConfig();
      } catch {
        setView({ name: "error", error: describeError(new ApiError("network", "unreachable")) });
        return;
      }
    }
    session.current = { phone: check.e164, nonce: randomNonceHex(), paid: false };
    await run(session.current, cfg, address);
  };

  const reset = () => {
    session.current = null;
    setValue("");
    setView({ name: "form" });
  };

  const onErrorAction = (action: UiError["action"]) => {
    const s = session.current;
    const cfg = config.current;
    if (action === "retry" && s && cfg && address) void run(s, cfg, address);
    else if (action === "retry" && !s) setView({ name: "form" });
    else if (action === "retry") void start();
    else {
      session.current = null;
      setView({ name: "form" });
    }
  };

  const progress: Progress = view.name === "progress" ? view.step : null;

  return (
    <div className="app">
      <Header address={address} connecting={connecting} onConnect={connect} onDisconnect={() => setAddress(null)} />
      {notice && (
        <div className="notice" role="alert">
          <span>
            {notice.text}{" "}
            {notice.link && (
              <a href="https://www.freighter.app" target="_blank" rel="noreferrer">
                freighter.app
              </a>
            )}
          </span>
          <button type="button" className="notice-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      <main className="main">
        <div className="column">
          {(view.name === "form" || view.name === "progress") && (
            <>
              <h1 className="hero-title">Know before you pick up.</h1>
              <p className="hero-sub">Check any unknown number. Pay a tiny fee only if it's on the list.</p>
              <LookupCard
                country={country}
                onCountry={setCountry}
                value={value}
                onValue={setValue}
                check={check}
                walletConnected={address !== null}
                connecting={connecting}
                progress={progress}
                onSubmit={() => void start()}
                onConnect={() => void connect()}
              />
              <Steps />
            </>
          )}
          {view.name === "result" && <ResultCard phone={view.phone} result={view.result} onReset={reset} />}
          {view.name === "error" && <ErrorCard error={view.error} onAction={() => onErrorAction(view.error.action)} />}
        </div>
      </main>
      <Footer theme={theme} onToggleTheme={toggleTheme} />
    </div>
  );
}
