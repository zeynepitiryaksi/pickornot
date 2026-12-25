import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  fetchConfig as realFetchConfig,
  lookup as realLookup,
  tag as realTag,
  challenge as realChallenge,
  type ChallengeResult,
  type LookupResult,
  type PublicConfig,
  type TagResult,
} from "./lib/api";
import { describeError, runSession, type Session, type UiError } from "./lib/flow";
import { deriveNonce, randomSaltHex } from "./lib/nonce";
import { claimEarnings as realClaim, readEarnings as realRead } from "./lib/earnings";
import { lockChallenge as realLockChallenge, lockDeposit as realLock, payIntoEscrow as realPay, type Category } from "./lib/pay";
import { COUNTRIES, toE164, type Country } from "./lib/phone";
import { freighter, WalletError, type Wallet } from "./lib/wallet";
import { EarningsPanel } from "./components/EarningsPanel";
import { DepositsPanel } from "./components/DepositsPanel";
import { readDeposits as realReadDeposits, releaseDeposits as realRelease, type DepositSummary } from "./lib/deposits";
import { ErrorCard } from "./components/ErrorCard";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { LookupCard, type Progress } from "./components/LookupCard";
import { ReportResultCard } from "./components/ReportResultCard";
import { ChallengeResultCard } from "./components/ChallengeResultCard";
import { ResultCard } from "./components/ResultCard";
import { FlowAnimation } from "./components/FlowAnimation";
import { TrustChips } from "./components/TrustChips";
import { Steps } from "./components/Steps";
import { Tabs, type Mode } from "./components/Tabs";

type EscrowArgs = { config: PublicConfig; address: string; nonceHex: string; wallet: Wallet };

export interface AppDeps {
  wallet: Wallet;
  fetchConfig: () => Promise<PublicConfig>;
  lookup: (phone: string, salt: string) => Promise<LookupResult>;
  tag: (phone: string, salt: string) => Promise<TagResult>;
  challenge: (phone: string, salt: string) => Promise<ChallengeResult>;
  lockChallenge: (opts: EscrowArgs) => Promise<void>;
  pay: (opts: EscrowArgs) => Promise<void>;
  lock: (opts: EscrowArgs & { category: Category }) => Promise<void>;
  readEarnings: (opts: { config: PublicConfig; address: string }) => Promise<bigint>;
  claim: (opts: { config: PublicConfig; address: string; wallet: Wallet }) => Promise<bigint>;
  readDeposits: (opts: { config: PublicConfig; address: string }) => Promise<DepositSummary>;
  release: (opts: { config: PublicConfig; address: string; wallet: Wallet }) => Promise<bigint>;
  sleep: (ms: number) => Promise<void>;
}

const defaultDeps: AppDeps = {
  wallet: freighter,
  fetchConfig: () => realFetchConfig(),
  lookup: (phone, salt) => realLookup(phone, salt),
  tag: (phone, salt) => realTag(phone, salt),
  challenge: (phone, salt) => realChallenge(phone, salt),
  lockChallenge: realLockChallenge,
  pay: realPay,
  lock: realLock,
  readEarnings: realRead,
  claim: realClaim,
  readDeposits: realReadDeposits,
  release: realRelease,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

type View =
  | { name: "form" }
  | { name: "progress"; step: Exclude<Progress, null> }
  | { name: "result"; phone: string; result: LookupResult }
  | { name: "reported"; phone: string; category: Category; result: TagResult }
  | { name: "challenged"; phone: string; result: ChallengeResult }
  | { name: "error"; error: UiError };

type Theme = "light" | "dark";

function initialTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function walletNotice(e: unknown): { text: string; link?: boolean } {
  if (e instanceof WalletError) {
    if (e.kind === "not_installed") return { text: "Freighter wallet not found. Install and unlock it, allow it on this site, then reload this page.", link: true };
    if (e.kind === "rejected") return { text: "Connection cancelled." };
    return { text: e.message };
  }
  return { text: "Could not connect to the wallet." };
}

const HERO: Record<Mode, { title: string; sub: string }> = {
  check: {
    title: "Know before you pick up.",
    sub: "Check any unknown number. Pay a tiny fee only if it's on the list.",
  },
  report: {
    title: "Report a number. Earn from it.",
    sub: "Lock a small deposit. You earn 80% every time someone looks the number up.",
  },
  challenge: {
    title: "Think a report is wrong?",
    sub: "Lock a deposit and challenge it. If the referee agrees, you win half of the reporter's deposit.",
  },
  earnings: {
    title: "Your earnings.",
    sub: "Every lookup of a number you reported pays you 80% of the fee.",
  },
};

export function App({ deps = defaultDeps }: { deps?: AppDeps }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; link?: boolean } | null>(null);
  const [mode, setMode] = useState<Mode>("check");
  const [country, setCountry] = useState<Country>(COUNTRIES[0]);
  const [value, setValue] = useState("");
  const [category, setCategory] = useState<Category>("Scam");
  const [view, setView] = useState<View>({ name: "form" });
  const config = useRef<PublicConfig | null>(null);
  const session = useRef<Session | null>(null);
  /** Oturumun hangi modda ve hangi kategoriyle başladığı; "Try again" aynısını sürdürür. */
  const sessionMeta = useRef<{ mode: Exclude<Mode, "earnings">; category: Category }>({ mode: "check", category: "Scam" });

  useEffect(() => {
    let alive = true;
    void deps.wallet.restore().then((a) => alive && a && setAddress(a));
    void deps.fetchConfig().then(
      (c) => (config.current = c),
      () => undefined, // başarısızsa işlem başlarken yeniden denenir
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
    async (s: Session, cfg: PublicConfig, payer: string, m: Exclude<Mode, "earnings">, cat: Category) => {
      setView({ name: "progress", step: s.paid ? "looking" : "paying" });
      const onPaid = () => setView({ name: "progress", step: "looking" });
      try {
        if (m === "check") {
          const result = await runSession<LookupResult>(
            {
              pay: (nonce) => deps.pay({ config: cfg, address: payer, nonceHex: nonce, wallet: deps.wallet }),
              submit: deps.lookup,
              sleep: deps.sleep,
            },
            s,
            { onPaid },
          );
          setView({ name: "result", phone: s.phone, result });
        } else if (m === "challenge") {
          const result = await runSession<ChallengeResult>(
            {
              pay: (nonce) => deps.lockChallenge({ config: cfg, address: payer, nonceHex: nonce, wallet: deps.wallet }),
              submit: deps.challenge,
              sleep: deps.sleep,
            },
            s,
            { onPaid },
          );
          setView({ name: "challenged", phone: s.phone, result });
        } else {
          const result = await runSession<TagResult>(
            {
              pay: (nonce) => deps.lock({ config: cfg, address: payer, nonceHex: nonce, wallet: deps.wallet, category: cat }),
              submit: deps.tag,
              sleep: deps.sleep,
            },
            s,
            { onPaid },
          );
          setView({ name: "reported", phone: s.phone, category: cat, result });
        }
      } catch (e) {
        setView({ name: "error", error: describeError(e, m === "check" ? "lookup" : m === "challenge" ? "challenge" : "tag") });
      }
    },
    [deps],
  );

  const check = toE164(country.dial, value);

  const getConfig = useCallback(async () => {
    if (!config.current) config.current = await deps.fetchConfig();
    return config.current;
  }, [deps]);
  const readBalance = useCallback(
    (cfg: PublicConfig, addr: string) => deps.readEarnings({ config: cfg, address: addr }),
    [deps],
  );
  const claimBalance = useCallback(
    (cfg: PublicConfig, addr: string) => deps.claim({ config: cfg, address: addr, wallet: deps.wallet }),
    [deps],
  );

  const readDep = useCallback(
    (cfg: PublicConfig, addr: string) => deps.readDeposits({ config: cfg, address: addr }),
    [deps],
  );
  const releaseDep = useCallback(
    (cfg: PublicConfig, addr: string) => deps.release({ config: cfg, address: addr, wallet: deps.wallet }),
    [deps],
  );

  /** Çift tıklamada ikinci bir oturum (ve ikinci bir ödeme) başlamasın: salt hesaplaması asenkron. */
  const starting = useRef(false);

  const start = async () => {
    if (!check.ok || !address || mode === "earnings" || starting.current) return;
    starting.current = true;
    try {
      await begin(check.e164, address, mode);
    } finally {
      starting.current = false;
    }
  };

  const begin = async (e164: string, payer: string, m: Exclude<Mode, "earnings">) => {
    let cfg = config.current;
    if (!cfg) {
      try {
        cfg = config.current = await deps.fetchConfig();
      } catch {
        setView({ name: "error", error: describeError(new ApiError("network", "unreachable"), m === "check" ? "lookup" : m === "challenge" ? "challenge" : "tag") });
        return;
      }
    }
    // Nonce numaraya ve rastgele bir salt'a bağlıdır; salt zincire yazılmaz (bkz. lib/nonce.ts).
    const salt = randomSaltHex();
    const s: Session = { phone: e164, salt, nonce: await deriveNonce(e164, salt), paid: false };
    session.current = s;
    sessionMeta.current = { mode: m, category };
    await run(s, cfg, payer, m, category);
  };

  const reset = () => {
    session.current = null;
    setValue("");
    setView({ name: "form" });
  };

  const switchMode = (m: Mode) => {
    session.current = null;
    setValue("");
    setMode(m);
  };

  const onErrorAction = (action: UiError["action"]) => {
    const s = session.current;
    const cfg = config.current;
    if (action === "retry" && s && cfg && address) void run(s, cfg, address, sessionMeta.current.mode, sessionMeta.current.category);
    else if (action === "retry" && !s) setView({ name: "form" });
    else if (action === "retry") void start();
    else {
      session.current = null;
      setView({ name: "form" });
    }
  };

  const progress: Progress = view.name === "progress" ? view.step : null;
  const showForm = view.name === "form" || view.name === "progress";
  const formMode = mode === "earnings" ? null : mode;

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
          {showForm && (
            <>
              <Tabs mode={mode} onChange={switchMode} disabled={view.name === "progress"} />
              {mode === "check" && <p className="eyebrow">Pay-per-lookup spam and scam check</p>}
              <h1 className="hero-title">{HERO[mode].title}</h1>
              <p className="hero-sub">{HERO[mode].sub}</p>
              {formMode === null ? (
                <>
                <EarningsPanel
                  address={address}
                  connecting={connecting}
                  onConnect={() => void connect()}
                  getConfig={getConfig}
                  read={readBalance}
                  claim={claimBalance}
                />
                {address && <DepositsPanel address={address} getConfig={getConfig} read={readDep} release={releaseDep} />}
                </>
              ) : (
              <LookupCard
                mode={formMode}
                country={country}
                onCountry={setCountry}
                value={value}
                onValue={setValue}
                check={check}
                category={category}
                onCategory={setCategory}
                walletConnected={address !== null}
                connecting={connecting}
                progress={progress}
                onSubmit={() => void start()}
                onConnect={() => void connect()}
              />
              )}
              {formMode !== null && <Steps mode={formMode} />}
              {mode === "check" && <TrustChips />}
              {mode === "check" && <FlowAnimation />}
            </>
          )}
          {view.name === "result" && <ResultCard phone={view.phone} result={view.result} onReset={reset} />}
          {view.name === "reported" && (
            <ReportResultCard phone={view.phone} category={view.category} result={view.result} onReset={reset} />
          )}
          {view.name === "challenged" && <ChallengeResultCard phone={view.phone} result={view.result} onReset={reset} />}
          {view.name === "error" && <ErrorCard error={view.error} onAction={() => onErrorAction(view.error.action)} />}
        </div>
      </main>
      <Footer theme={theme} onToggleTheme={toggleTheme} />
    </div>
  );
}
