import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@stellar/freighter-api", () => ({
  isConnected: vi.fn(),
  requestAccess: vi.fn(),
  getAddress: vi.fn(),
  getNetworkDetails: vi.fn(),
  signTransaction: vi.fn(),
}));

import * as api from "@stellar/freighter-api";
import { TESTNET_PASSPHRASE } from "../src/lib/constants";
import { createFreighter, WalletError } from "../src/lib/wallet";

const m = vi.mocked(api);
const sleep = vi.fn(async () => undefined);
const wallet = () => createFreighter({ sleep, attempts: 4 });

beforeEach(() => {
  vi.resetAllMocks();
  m.getNetworkDetails.mockResolvedValue({ network: "TESTNET", networkUrl: "", networkPassphrase: TESTNET_PASSPHRASE });
  m.requestAccess.mockResolvedValue({ address: "GADDR" });
});

describe("createFreighter().connect", () => {
  it("bağlanır ve adresi döner", async () => {
    m.isConnected.mockResolvedValue({ isConnected: true });
    await expect(wallet().connect()).resolves.toBe("GADDR");
    expect(sleep).not.toHaveBeenCalled();
  });

  it("eklenti geç hazır olursa bekleyip tekrar dener", async () => {
    m.isConnected
      .mockResolvedValueOnce({ isConnected: false })
      .mockRejectedValueOnce(new Error("no response"))
      .mockResolvedValueOnce({ isConnected: true });
    await expect(wallet().connect()).resolves.toBe("GADDR");
    expect(m.isConnected).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("hiç bulunamazsa sınırlı denemeden sonra not_installed verir", async () => {
    m.isConnected.mockResolvedValue({ isConnected: false });
    await expect(wallet().connect()).rejects.toMatchObject({ kind: "not_installed" });
    expect(m.isConnected).toHaveBeenCalledTimes(4);
    expect(m.requestAccess).not.toHaveBeenCalled();
  });

  it("izin reddedilirse rejected verir", async () => {
    m.isConnected.mockResolvedValue({ isConnected: true });
    m.requestAccess.mockResolvedValue({ address: "", error: { code: -4, message: "The user rejected this request." } });
    await expect(wallet().connect()).rejects.toMatchObject({ kind: "rejected" });
  });

  it("Testnet dışı ağda wrong_network verir", async () => {
    m.isConnected.mockResolvedValue({ isConnected: true });
    m.getNetworkDetails.mockResolvedValue({ network: "PUBLIC", networkUrl: "", networkPassphrase: "Public Global Stellar Network ; September 2015" });
    await expect(wallet().connect()).rejects.toBeInstanceOf(WalletError);
    await expect(wallet().connect()).rejects.toMatchObject({ kind: "wrong_network" });
  });
});

describe("createFreighter().restore / sign", () => {
  it("izin daha önce verildiyse adresi sessizce döner", async () => {
    m.isConnected.mockResolvedValue({ isConnected: true });
    m.getAddress.mockResolvedValue({ address: "GBACK" });
    await expect(wallet().restore()).resolves.toBe("GBACK");
    expect(m.requestAccess).not.toHaveBeenCalled();
  });

  it("eklenti yoksa null döner ve hata fırlatmaz", async () => {
    m.isConnected.mockResolvedValue({ isConnected: false });
    await expect(wallet().restore()).resolves.toBeNull();
  });

  it("imzayı döner; reddedilirse rejected verir", async () => {
    m.signTransaction.mockResolvedValueOnce({ signedTxXdr: "SIGNED", signerAddress: "GADDR" });
    await expect(wallet().sign("XDR", "GADDR", TESTNET_PASSPHRASE)).resolves.toBe("SIGNED");

    m.signTransaction.mockResolvedValueOnce({ signedTxXdr: "", signerAddress: "", error: { code: -4, message: "User declined access" } });
    await expect(wallet().sign("XDR", "GADDR", TESTNET_PASSPHRASE)).rejects.toMatchObject({ kind: "rejected" });
  });
});
