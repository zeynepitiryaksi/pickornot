import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App, type AppDeps } from "../src/App";
import { ApiError } from "../src/lib/api";
import { WalletError } from "../src/lib/wallet";

const ADDRESS = "GBDEABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPIYRB";
const config = { network: "testnet", contractId: "C", rpcUrl: "https://rpc", networkPassphrase: "P" };

function makeDeps(over: Partial<AppDeps> = {}): AppDeps {
  return {
    wallet: { connect: vi.fn(async () => ADDRESS), restore: vi.fn(async () => null), sign: vi.fn() },
    fetchConfig: vi.fn(async () => config),
    lookup: vi.fn(async () => ({ status: "found", category: "Scam", labeledAt: Date.UTC(2026, 11, 8, 12) / 1000 }) as const),
    pay: vi.fn(async () => undefined),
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
    expect(deps.lookup).toHaveBeenCalledWith("+905550001111", payArgs.nonceHex);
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

  it("uses a fresh nonce for every lookup", async () => {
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

  it("retry after a transient chain error reuses the paid nonce", async () => {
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
});
