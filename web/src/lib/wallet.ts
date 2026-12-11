import { getAddress, getNetworkDetails, isConnected, requestAccess, signTransaction } from "@stellar/freighter-api";
import { TESTNET_PASSPHRASE } from "./constants";

export type WalletErrorKind = "not_installed" | "rejected" | "wrong_network" | "failed";

export class WalletError extends Error {
  constructor(
    public kind: WalletErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "WalletError";
  }
}

/** Arayüzün cüzdandan ihtiyacı olan tek şey. Testlerde sahtesi verilir. */
export interface Wallet {
  /** Kullanıcıdan izin ister, adresi döner. */
  connect(): Promise<string>;
  /** İzin daha önce verildiyse sessizce adresi döner, yoksa null. */
  restore(): Promise<string | null>;
  sign(xdr: string, address: string, networkPassphrase: string): Promise<string>;
}

function isRejection(message: string): boolean {
  return /reject|declin|denied|cancel/i.test(message);
}

/**
 * Eklenti sayfaya biraz geç enjekte edilebilir (özellikle sayfa yenilenince).
 * Bulana kadar kısa aralıklarla birkaç kez dener; hiç bulamazsa false döner.
 */
async function detect(check: () => Promise<{ isConnected: boolean; error?: unknown }>, sleep: (ms: number) => Promise<void>, attempts: number): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await check();
      if (!r.error && r.isConnected) return true;
    } catch {
      /* eklenti yanıt vermedi: tekrar dene */
    }
    if (i < attempts - 1) await sleep(500);
  }
  return false;
}

export interface FreighterOptions {
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
}

export function createFreighter(options: FreighterOptions = {}): Wallet {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = options.attempts ?? 6; // ~3 saniye
  return {
  async connect() {
    if (!(await detect(isConnected, sleep, attempts))) {
      throw new WalletError("not_installed", "Freighter wallet was not found in this browser.");
    }
    const access = await requestAccess();
    if (access.error || !access.address) {
      const msg = access.error?.message ?? "";
      throw new WalletError(isRejection(msg) ? "rejected" : "failed", msg || "Could not connect to the wallet.");
    }
    const net = await getNetworkDetails();
    if (!net.error && net.networkPassphrase !== TESTNET_PASSPHRASE) {
      throw new WalletError("wrong_network", "Switch Freighter to Testnet and try again.");
    }
    return access.address;
  },

  async restore() {
    try {
      if (!(await detect(isConnected, sleep, attempts))) return null;
      const a = await getAddress();
      return a.error || !a.address ? null : a.address;
    } catch {
      return null;
    }
  },

  async sign(xdr, address, networkPassphrase) {
    const res = await signTransaction(xdr, { networkPassphrase, address });
    if (res.error || !res.signedTxXdr) {
      const msg = res.error?.message ?? "";
      throw new WalletError(isRejection(msg) ? "rejected" : "failed", msg || "The wallet could not sign the payment.");
    }
    return res.signedTxXdr;
  },
  };
}

export const freighter: Wallet = createFreighter();
