import { ApiError } from "./api";
import { PaymentError } from "./pay";
import { WalletError } from "./wallet";

/**
 * Bir sorgunun ömrü boyunca aynı kalır: yeniden denemede aynı salt (dolayısıyla aynı nonce)
 * kullanılır, tekrar ödenmez. `nonce` zincire yazılır; `salt` yalnızca sunucuya gider.
 */
export interface Session {
  phone: string;
  salt: string;
  nonce: string;
  paid: boolean;
}

/** `pay`: emanete para/depozito yatırır (nonce ile). `submit`: sunucuya numarayı ve salt'ı gönderir; nonce'u sunucu hesaplar. */
export interface FlowDeps<R> {
  pay(nonce: string): Promise<void>;
  submit(phone: string, salt: string): Promise<R>;
  sleep(ms: number): Promise<void>;
}

/** Ödeme zincirde görünene kadar sunucu 402 verebilir: kısa aralıklarla yeniden dene. */
const NOT_FOUND_RETRIES = 3;
const NOT_FOUND_DELAY_MS = 1500;

export async function runSession<R>(
  deps: FlowDeps<R>,
  session: Session,
  hooks: { onPaid?: () => void } = {},
): Promise<R> {
  if (!session.paid) {
    await deps.pay(session.nonce);
    session.paid = true;
    hooks.onPaid?.();
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await deps.submit(session.phone, session.salt);
    } catch (e) {
      const retryable = e instanceof ApiError && e.kind === "payment_not_found" && attempt < NOT_FOUND_RETRIES;
      if (!retryable) throw e;
      await deps.sleep(NOT_FOUND_DELAY_MS);
    }
  }
}

export type ErrorIcon = "search" | "card" | "clock" | "wallet" | "alert";
export type ErrorAction = "retry" | "restart";

export interface UiError {
  icon: ErrorIcon;
  title: string;
  body: string;
  action: ErrorAction;
  actionLabel: string;
  /** Doluysa düğme bu kadar saniye sonra açılır. */
  waitSeconds?: number;
}

export type Mode = "lookup" | "tag" | "challenge";

/** `mode`: hata metinleri sorguda "payment", etiket eklemede "deposit" der. */
export function describeError(e: unknown, mode: Mode = "lookup"): UiError {
  const tag = mode === "tag" || mode === "challenge";
  const noun = mode === "challenge" ? "challenge" : "report";
  if (e instanceof ApiError) {
    switch (e.kind) {
      case "payment_not_found":
        return {
          icon: "search",
          title: tag ? "Deposit not found" : "Payment not found",
          body: tag
            ? `We couldn't find your deposit in escrow. Check your wallet, then try again.`
            : "We couldn't find your payment in escrow. Check your wallet, then try again.",
          action: "retry",
          actionLabel: "Try again",
        };
      case "payment_already_used":
        return {
          icon: "card",
          title: tag ? "This deposit was already used" : "This payment was already used",
          body: tag
            ? `Each deposit covers one ${noun}. Start a new one to ${noun} this number.`
            : "Each payment covers one lookup. Start a new one to check this number.",
          action: "restart",
          actionLabel: tag ? `Start new ${noun}` : "Start new lookup",
        };
      case "rate_limited":
        return {
          icon: "clock",
          title: "Too many requests, please wait a moment",
          body: "You've checked several numbers quickly. You can try again shortly.",
          action: "retry",
          actionLabel: "Try again",
          waitSeconds: 30,
        };
      case "chain_error":
        return {
          icon: "alert",
          title: "The lookup didn't finish",
          body: tag
            ? "The network was slow to answer. Try again in a moment. The same deposit is never locked twice."
            : "The network was slow to answer. Try again in a moment. The same payment is never charged twice.",
          action: "retry",
          actionLabel: "Try again",
        };
      case "network":
        return {
          icon: "alert",
          title: "Can't reach the server",
          body: "Check your connection and try again.",
          action: "retry",
          actionLabel: "Try again",
        };
      case "invalid_phone":
        return {
          icon: "alert",
          title: "That number isn't valid",
          body: "Check the number and the country code, then try again.",
          action: "restart",
          actionLabel: "Back",
        };
      default:
        return {
          icon: "alert",
          title: "Something went wrong",
          body: "Please try again in a moment.",
          action: "retry",
          actionLabel: "Try again",
        };
    }
  }
  if (e instanceof WalletError) {
    switch (e.kind) {
      case "rejected":
        return {
          icon: "wallet",
          title: tag ? "Deposit cancelled" : "Payment cancelled",
          body: tag
            ? "You declined the request in your wallet. Nothing was locked."
            : "You declined the request in your wallet. Nothing was charged.",
          action: "retry",
          actionLabel: "Try again",
        };
      case "wrong_network":
        return {
          icon: "wallet",
          title: "Wrong network",
          body: "Switch Freighter to Testnet, then try again.",
          action: "retry",
          actionLabel: "Try again",
        };
      default:
        return {
          icon: "wallet",
          title: "Wallet problem",
          body: tag
            ? "Your wallet couldn't complete the request. Nothing was locked."
            : "Your wallet couldn't complete the request. Nothing was charged.",
          action: "retry",
          actionLabel: "Try again",
        };
    }
  }
  if (e instanceof PaymentError) {
    if (e.kind === "insufficient_funds" || e.kind === "no_account") {
      return {
        icon: "wallet",
        title: "Not enough XLM",
        body: tag
          ? "The deposit is 5 XLM. Add Testnet XLM to this wallet with Friendbot, then try again."
          : "Add Testnet XLM to this wallet with Friendbot, then try again.",
        action: "retry",
        actionLabel: "Try again",
      };
    }
    return {
      icon: "alert",
      title: tag ? "Deposit didn't go through" : "Payment didn't go through",
      body: tag ? "Nothing was locked. Try again in a moment." : "Nothing was charged. Try again in a moment.",
      action: "retry",
      actionLabel: "Try again",
    };
  }
  return {
    icon: "alert",
    title: "Something went wrong",
    body: "Please try again in a moment.",
    action: "retry",
    actionLabel: "Try again",
  };
}

export function shortAddress(a: string): string {
  return a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

export function formatReportDate(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
