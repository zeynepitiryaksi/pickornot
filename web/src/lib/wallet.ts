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

export const freighter: Wallet = {
  async connect() {
    const conn = await isConnected();
    if (conn.error || !conn.isConnected) {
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
      const conn = await isConnected();
      if (conn.error || !conn.isConnected) return null;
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
