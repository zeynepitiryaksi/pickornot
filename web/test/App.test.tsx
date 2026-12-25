import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App, type AppDeps } from "../src/App";
import { ApiError } from "../src/lib/api";
import { deriveNonce } from "../src/lib/nonce";
import { PaymentError } from "../src/lib/pay";
import { WalletError } from "../src/lib/wallet";

const ADDRESS = "GBDEABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPIYRB";
const config = { network: "testnet", contractId: "C", rpcUrl: "https://rpc", networkPassphrase: "P" };

function makeDeps(over: Partial<AppDeps> = {}): AppDeps {
  return {
    wallet: { connect: vi.fn(async () => ADDRESS), restore: vi.fn(async () => null), sign: vi.fn() },
    fetchConfig: vi.fn(async () => config),
    lookup: vi.fn(async () => ({ status: "found", category: "Scam", labeledAt: Date.UTC(2026, 11, 8, 12) / 1000 }) as const),
    tag: vi.fn(async () => ({ status: "added" }) as const),
    challenge: vi.fn(async () => ({ status: "challenged" }) as const),
    lockChallenge: vi.fn(async () => undefined),
    pay: vi.fn(async () => undefined),
    lock: vi.fn(async () => undefined),
    readEarnings: vi.fn(async () => 800_000n),
    claim: vi.fn(async () => 800_000n),
    readDeposits: vi.fn(async () => ({ releasable: 50_000_000n, locked: 100_000_000n, nextUnlock: 1_800_000_000 })),
    release: vi.fn(async () => 50_000_000n),
    sleep: vi.fn(async () => undefined),
    ...over,
  };
}

beforeEach(() => {
  document.documentElement.dataset.theme = "light";
});

async function connectAndType(user: ReturnType<typeof userEvent.setup>, number = "555 000 11 11") {
  await user.click(screen.getByRole("button", { name: "Connect wallet" }));
  await screen.findByText("GBDE…IYRB");
  await user.type(screen.getByLabelText("Phone number"), number);
}

describe("App", () => {
  it("starts with a disabled button and no wallet", () => {
    render(<App deps={makeDeps()} />);
    expect(screen.getByRole("heading", { name: "Know before you pick up." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check number" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Connect wallet" })).toBeEnabled();
    expect(screen.getByText(/0\.1 XLM per lookup/)).toBeInTheDocument();
  });

  it("asks to connect the wallet when a valid number is typed first", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(<App deps={deps} />);
    await user.type(screen.getByLabelText("Phone number"), "5550001111");
    const btn = screen.getByRole("button", { name: "Connect wallet to continue" });
    await user.click(btn);
    await screen.findByText("GBDE…IYRB");
    expect(deps.pay).not.toHaveBeenCalled();
  });

  it("pays, looks up and shows a scam result with the exact payload", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(<App deps={deps} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));

    expect(await screen.findByRole("heading", { name: "Scam" })).toBeInTheDocument();
    expect(screen.getByText("+90 555 000 11 11")).toBeInTheDocument();
    expect(screen.getByText("Reported as a scam")).toBeInTheDocument();
    expect(screen.getByText("Reported on 8 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("0.1 XLM paid")).toBeInTheDocument();

    const payArgs = vi.mocked(deps.pay).mock.calls[0][0];
    expect(payArgs.address).toBe(ADDRESS);
    expect(payArgs.nonceHex).toMatch(/^[0-9a-f]{64}$/);

    // Zincire nonce gider; sunucuya numara ve SALT gider, nonce gitmez.
    const [phone, salt] = vi.mocked(deps.lookup).mock.calls[0];
    expect(phone).toBe("+905550001111");
    expect(salt).toMatch(/^[0-9a-f]{64}$/);
    expect(salt).not.toBe(payArgs.nonceHex);
    expect(await deriveNonce("+905550001111", salt)).toBe(payArgs.nonceHex);
    // Salt cüzdana/zincire giden hiçbir çağrıda yok.
    expect(JSON.stringify(vi.mocked(deps.pay).mock.calls)).not.toContain(salt);
  });

  it("does not start a second payment when the button is clicked twice quickly", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(<App deps={deps} />);
    await connectAndType(user);
    const button = screen.getByRole("button", { name: "Check number" });
    fireEvent.click(button);
    fireEvent.click(button);
    await screen.findByRole("heading", { name: "Scam" });
    expect(deps.pay).toHaveBeenCalledTimes(1);
    expect(deps.lookup).toHaveBeenCalledTimes(1);
  });

  it("shows 'no record' with the refund line", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ lookup: vi.fn(async () => ({ status: "not_found", refunded: true }) as const) });
    render(<App deps={deps} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));
    expect(await screen.findByRole("heading", { name: "No record found" })).toBeInTheDocument();
    expect(screen.getByText("Refunded: 0.1 XLM")).toBeInTheDocument();
    expect(screen.getByText("Nothing reported for this number.")).toBeInTheDocument();
  });

  it("returns to an empty form after 'Check another number'", async () => {
    const user = userEvent.setup();
    render(<App deps={makeDeps()} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));
    await user.click(await screen.findByRole("button", { name: "Check another number" }));
    expect(screen.getByLabelText("Phone number")).toHaveValue("");
  });

  it("uses a fresh salt and nonce for every lookup", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(<App deps={deps} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));
    await user.click(await screen.findByRole("button", { name: "Check another number" }));
    await user.type(screen.getByLabelText("Phone number"), "555 000 22 22");
    await user.click(screen.getByRole("button", { name: "Check number" }));
    await screen.findByRole("button", { name: "Check another number" });
    const nonces = vi.mocked(deps.pay).mock.calls.map((c) => c[0].nonceHex);
    expect(nonces).toHaveLength(2);
    expect(nonces[0]).not.toBe(nonces[1]);
    const salts = vi.mocked(deps.lookup).mock.calls.map((c) => c[1]);
    expect(salts[0]).not.toBe(salts[1]);
  });

  it("disables retry with a countdown after a rate limit", async () => {
    const user = userEvent.setup();
    const lookup = vi
      .fn()
      .mockRejectedValueOnce(new ApiError("rate_limited", "slow down", 429))
      .mockResolvedValueOnce({ status: "not_found", refunded: true });
    const deps = makeDeps({ lookup });
    render(<App deps={deps} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));

    expect(await screen.findByText("Too many requests, please wait a moment")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again in \d+s/ })).toBeDisabled();
  });

  it("retry after a transient chain error reuses the paid nonce and salt", async () => {
    const user = userEvent.setup();
    const lookup = vi
      .fn()
      .mockRejectedValueOnce(new ApiError("chain_error", "x", 502))
      .mockResolvedValueOnce({ status: "not_found", refunded: true });
    const deps = makeDeps({ lookup });
    render(<App deps={deps} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "No record found" });
    expect(deps.pay).toHaveBeenCalledTimes(1);
    expect(lookup.mock.calls[0][1]).toBe(lookup.mock.calls[1][1]);
  });

  it("shows 'already used' and starts over with a new lookup", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ lookup: vi.fn().mockRejectedValue(new ApiError("payment_already_used", "x", 409)) });
    render(<App deps={deps} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));
    expect(await screen.findByText("This payment was already used")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start new lookup" }));
    expect(screen.getByLabelText("Phone number")).toBeInTheDocument();
  });

  it("explains a cancelled payment and does not call the server", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ pay: vi.fn().mockRejectedValue(new WalletError("rejected", "User declined")) });
    render(<App deps={deps} />);
    await connectAndType(user);
    await user.click(screen.getByRole("button", { name: "Check number" }));
    expect(await screen.findByText("Payment cancelled")).toBeInTheDocument();
    expect(deps.lookup).not.toHaveBeenCalled();
  });

  it("shows a notice when Freighter is missing", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      wallet: {
        connect: vi.fn().mockRejectedValue(new WalletError("not_installed", "x")),
        restore: vi.fn(async () => null),
        sign: vi.fn(),
      },
    });
    render(<App deps={deps} />);
    await user.click(screen.getByRole("button", { name: "Connect wallet" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Freighter wallet not found/);
    expect(screen.getByRole("link", { name: "freighter.app" })).toHaveAttribute("href", "https://www.freighter.app");
  });

  it("restores a previously connected wallet", async () => {
    const deps = makeDeps({
      wallet: { connect: vi.fn(), restore: vi.fn(async () => ADDRESS), sign: vi.fn() },
    });
    render(<App deps={deps} />);
    expect(await screen.findByText("GBDE…IYRB")).toBeInTheDocument();
  });

  it("flags an invalid number inline", async () => {
    const user = userEvent.setup();
    render(<App deps={makeDeps()} />);
    await user.type(screen.getByLabelText("Phone number"), "12ab");
    expect(screen.getByText("Use digits only (spaces and dashes are fine).")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check number" })).toBeDisabled();
  });

  it("toggles and remembers the theme", async () => {
    const user = userEvent.setup();
    render(<App deps={makeDeps()} />);
    await user.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("pickornot-theme")).toBe("dark");
    await waitFor(() => expect(screen.getByRole("button", { name: "Switch to light theme" })).toBeInTheDocument());
  });

  describe("Report a number", () => {
    async function openReport(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole("tab", { name: "Report" }));
    }

    it("switches the screen and keeps the button disabled until the number is valid", async () => {
      const user = userEvent.setup();
      render(<App deps={makeDeps()} />);
      await openReport(user);
      expect(screen.getByRole("heading", { name: /Report a number/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Report number" })).toBeDisabled();
      expect(screen.getByText(/5 XLM deposit/)).toBeInTheDocument();
      expect(screen.getByText(/never a private person/)).toBeInTheDocument();
    });

    it("locks the deposit with the chosen category, then asks the server to add the label", async () => {
      const user = userEvent.setup();
      const deps = makeDeps();
      render(<App deps={deps} />);
      await openReport(user);
      await connectAndType(user);
      await user.click(screen.getByRole("radio", { name: /Spam/ }));
      await user.click(screen.getByRole("button", { name: "Report number" }));

      expect(await screen.findByRole("heading", { name: "Number reported" })).toBeInTheDocument();
      expect(screen.getByText("Reported as spam")).toBeInTheDocument();
      expect(screen.getByText("5 XLM locked")).toBeInTheDocument();

      const args = vi.mocked(deps.lock).mock.calls[0][0];
      expect(args.category).toBe("Spam");
      expect(args.address).toBe(ADDRESS);
      const [, tagSalt] = vi.mocked(deps.tag).mock.calls[0];
      expect(deps.tag).toHaveBeenCalledWith("+905550001111", tagSalt);
      expect(await deriveNonce("+905550001111", tagSalt)).toBe(args.nonceHex);
      expect(deps.pay).not.toHaveBeenCalled();
      expect(deps.lookup).not.toHaveBeenCalled();
    });

    it("defaults to Scam", async () => {
      const user = userEvent.setup();
      const deps = makeDeps();
      render(<App deps={deps} />);
      await openReport(user);
      await connectAndType(user);
      await user.click(screen.getByRole("button", { name: "Report number" }));
      await screen.findByRole("heading", { name: "Number reported" });
      expect(vi.mocked(deps.lock).mock.calls[0][0].category).toBe("Scam");
      expect(screen.getByText("Reported as a scam")).toBeInTheDocument();
    });

    it("shows the refund when the number was already reported", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ tag: vi.fn(async () => ({ status: "already_labeled", refunded: true }) as const) });
      render(<App deps={deps} />);
      await openReport(user);
      await connectAndType(user);
      await user.click(screen.getByRole("button", { name: "Report number" }));
      expect(await screen.findByRole("heading", { name: "Already on the list" })).toBeInTheDocument();
      expect(screen.getByText("Refunded: 5 XLM")).toBeInTheDocument();
    });

    it("uses deposit wording in errors", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ tag: vi.fn().mockRejectedValue(new ApiError("payment_not_found", "x", 402)) });
      render(<App deps={deps} />);
      await openReport(user);
      await connectAndType(user);
      await user.click(screen.getByRole("button", { name: "Report number" }));
      expect(await screen.findByText("Deposit not found")).toBeInTheDocument();
    });

    it("does not lock the deposit twice when retrying after a chain error", async () => {
      const user = userEvent.setup();
      const tag = vi
        .fn()
        .mockRejectedValueOnce(new ApiError("chain_error", "x", 502))
        .mockResolvedValueOnce({ status: "added" });
      const deps = makeDeps({ tag });
      render(<App deps={deps} />);
      await openReport(user);
      await connectAndType(user);
      await user.click(screen.getByRole("button", { name: "Report number" }));
      await user.click(await screen.findByRole("button", { name: "Try again" }));
      await screen.findByRole("heading", { name: "Number reported" });
      expect(deps.lock).toHaveBeenCalledTimes(1);
      expect(tag.mock.calls[0][1]).toBe(tag.mock.calls[1][1]);
    });

    it("explains a cancelled deposit without charging", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ lock: vi.fn().mockRejectedValue(new WalletError("rejected", "no")) });
      render(<App deps={deps} />);
      await openReport(user);
      await connectAndType(user);
      await user.click(screen.getByRole("button", { name: "Report number" }));
      expect(await screen.findByText("Deposit cancelled")).toBeInTheDocument();
      expect(deps.tag).not.toHaveBeenCalled();
    });

    it("clears the typed number when switching tabs", async () => {
      const user = userEvent.setup();
      render(<App deps={makeDeps()} />);
      await user.type(screen.getByLabelText("Phone number"), "5550001111");
      await openReport(user);
      expect(screen.getByLabelText("Phone number")).toHaveValue("");
    });
  });

  describe("Earnings", () => {
    const openEarnings = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("tab", { name: "Earnings" }));

    it("asks to connect the wallet first", async () => {
      const user = userEvent.setup();
      render(<App deps={makeDeps()} />);
      await openEarnings(user);
      expect(screen.getByText(/Connect your wallet to see/)).toBeInTheDocument();
    });

    it("shows the balance in XLM and withdraws it", async () => {
      const user = userEvent.setup();
      const deps = makeDeps();
      vi.mocked(deps.readEarnings).mockResolvedValueOnce(800_000n).mockResolvedValue(0n);
      render(<App deps={deps} />);
      await user.click(screen.getByRole("button", { name: "Connect wallet" }));
      await screen.findByText("GBDE…IYRB");
      await openEarnings(user);

      expect(await screen.findByText("0.08")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Withdraw 0.08 XLM" }));

      expect(await screen.findByText("Withdrawn 0.08 XLM to your wallet.")).toBeInTheDocument();
      expect(vi.mocked(deps.claim).mock.calls[0][0]).toMatchObject({ address: ADDRESS });
      expect(await screen.findByRole("button", { name: "Nothing to withdraw yet" })).toBeDisabled();
    });

    it("disables the button when there is nothing to withdraw", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ readEarnings: vi.fn(async () => 0n) });
      render(<App deps={deps} />);
      await user.click(screen.getByRole("button", { name: "Connect wallet" }));
      await screen.findByText("GBDE…IYRB");
      await openEarnings(user);
      expect(await screen.findByRole("button", { name: "Nothing to withdraw yet" })).toBeDisabled();
      expect(deps.claim).not.toHaveBeenCalled();
    });

    it("explains a declined withdrawal and keeps the balance", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ claim: vi.fn().mockRejectedValue(new WalletError("rejected", "no")) });
      render(<App deps={deps} />);
      await user.click(screen.getByRole("button", { name: "Connect wallet" }));
      await screen.findByText("GBDE…IYRB");
      await openEarnings(user);
      await user.click(await screen.findByRole("button", { name: "Withdraw 0.08 XLM" }));
      expect(await screen.findByText(/Nothing was withdrawn/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Withdraw 0.08 XLM" })).toBeEnabled();
    });

    it("shows an error with retry when the balance cannot be read", async () => {
      const user = userEvent.setup();
      const readEarnings = vi.fn().mockRejectedValueOnce(new PaymentError("failed", "x")).mockResolvedValueOnce(800_000n);
      render(<App deps={makeDeps({ readEarnings })} />);
      await user.click(screen.getByRole("button", { name: "Connect wallet" }));
      await screen.findByText("GBDE…IYRB");
      await openEarnings(user);
      await user.click(await screen.findByRole("button", { name: "Try again" }));
      expect(await screen.findByRole("button", { name: "Withdraw 0.08 XLM" })).toBeInTheDocument();
    });
  });

  describe("deposits", () => {
    async function openDeposits(deps: AppDeps) {
      const user = userEvent.setup();
      render(<App deps={deps} />);
      await user.click(screen.getByRole("button", { name: "Connect wallet" }));
      await screen.findByText("GBDE…IYRB");
      await user.click(screen.getByRole("tab", { name: "Earnings" }));
      return user;
    }

    it("shows ready and locked amounts with the next unlock date", async () => {
      await openDeposits(makeDeps());
      expect(await screen.findByText("5 XLM")).toBeInTheDocument();
      expect(screen.getByText("10 XLM")).toBeInTheDocument();
      expect(screen.getByText(/unlocks on Jan 15, 2027/)).toBeInTheDocument();
    });

    it("releases the deposits and refreshes", async () => {
      const deps = makeDeps();
      vi.mocked(deps.readDeposits)
        .mockResolvedValueOnce({ releasable: 50_000_000n, locked: 0n, nextUnlock: 0 })
        .mockResolvedValue({ releasable: 0n, locked: 0n, nextUnlock: 0 });
      const user = await openDeposits(deps);
      await user.click(await screen.findByRole("button", { name: "Release 5 XLM" }));
      expect(await screen.findByText("Released 5 XLM to your wallet.")).toBeInTheDocument();
      expect(vi.mocked(deps.release).mock.calls[0][0]).toMatchObject({ address: ADDRESS });
      expect(await screen.findByText(/no deposits yet/)).toBeInTheDocument();
    });

    it("disables release while everything is still locked", async () => {
      const deps = makeDeps({ readDeposits: vi.fn(async () => ({ releasable: 0n, locked: 50_000_000n, nextUnlock: 1_800_000_000 })) });
      await openDeposits(deps);
      expect(await screen.findByRole("button", { name: "Nothing to release yet" })).toBeDisabled();
      expect(deps.release).not.toHaveBeenCalled();
    });

    it("explains a declined release", async () => {
      const deps = makeDeps({ release: vi.fn().mockRejectedValue(new WalletError("rejected", "no")) });
      const user = await openDeposits(deps);
      await user.click(await screen.findByRole("button", { name: "Release 5 XLM" }));
      expect(await screen.findByText(/Nothing was released/)).toBeInTheDocument();
    });

    it("offers a retry when deposits cannot be read", async () => {
      const readDeposits = vi
        .fn()
        .mockRejectedValueOnce(new PaymentError("failed", "x"))
        .mockResolvedValueOnce({ releasable: 50_000_000n, locked: 0n, nextUnlock: 0 });
      const user = await openDeposits(makeDeps({ readDeposits }));
      await user.click(await screen.findByRole("button", { name: "Try again" }));
      expect(await screen.findByRole("button", { name: "Release 5 XLM" })).toBeInTheDocument();
    });
  });

  describe("challenge", () => {
    async function openChallenge(deps: AppDeps) {
      const user = userEvent.setup();
      render(<App deps={deps} />);
      await user.click(screen.getByRole("button", { name: "Connect wallet" }));
      await screen.findByText("GBDE…IYRB");
      await user.click(screen.getByRole("tab", { name: "Challenge" }));
      await user.type(screen.getByLabelText("Phone number"), "555 000 11 11");
      return user;
    }

    it("locks a deposit, files the challenge and shows the result", async () => {
      const deps = makeDeps();
      const user = await openChallenge(deps);
      await user.click(screen.getByRole("button", { name: "Challenge report" }));

      expect(await screen.findByText("Challenge filed")).toBeInTheDocument();
      expect(screen.getByText("+90 555 000 11 11")).toBeInTheDocument();
      expect(deps.lockChallenge).toHaveBeenCalledTimes(1);
      expect(vi.mocked(deps.challenge).mock.calls[0][0]).toBe("+905550001111");
      expect(deps.pay).not.toHaveBeenCalled();
      expect(deps.lock).not.toHaveBeenCalled();
    });

    it("explains a refunded challenge", async () => {
      const deps = makeDeps({ challenge: vi.fn(async () => ({ status: "not_challengeable", refunded: true }) as const) });
      const user = await openChallenge(deps);
      await user.click(screen.getByRole("button", { name: "Challenge report" }));
      expect(await screen.findByText("Can't challenge this one")).toBeInTheDocument();
      expect(screen.getByText("Refunded: 5 XLM")).toBeInTheDocument();
    });

    it("says nothing was locked when the wallet request is declined", async () => {
      const deps = makeDeps({ lockChallenge: vi.fn().mockRejectedValue(new WalletError("rejected", "no")) });
      const user = await openChallenge(deps);
      await user.click(screen.getByRole("button", { name: "Challenge report" }));
      expect(await screen.findByText("Deposit cancelled")).toBeInTheDocument();
      expect(deps.challenge).not.toHaveBeenCalled();
    });

    it("retries with the same salt without locking twice", async () => {
      const challenge = vi
        .fn()
        .mockRejectedValueOnce(new ApiError("chain_error", "x"))
        .mockResolvedValueOnce({ status: "challenged" });
      const deps = makeDeps({ challenge });
      const user = await openChallenge(deps);
      await user.click(screen.getByRole("button", { name: "Challenge report" }));
      await user.click(await screen.findByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Challenge filed")).toBeInTheDocument();
      expect(deps.lockChallenge).toHaveBeenCalledTimes(1);
      expect(challenge.mock.calls[0][1]).toBe(challenge.mock.calls[1][1]);
    });
  });
});
