import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/lib/api";
import { describeError, formatReportDate, runSession, shortAddress, type Session } from "../src/lib/flow";
import { PaymentError } from "../src/lib/pay";
import { WalletError } from "../src/lib/wallet";

const found = { status: "found", category: "Scam", labeledAt: 1 } as const;
const mk = (): Session => ({ phone: "+905550001111", salt: "5a".repeat(32), nonce: "9c".repeat(32), paid: false });

describe("runSession", () => {
  it("pays once, then looks up", async () => {
    const order: string[] = [];
    const deps = {
      pay: vi.fn(async () => void order.push("pay")),
      submit: vi.fn(async () => (order.push("lookup"), found)),
      sleep: vi.fn(async () => undefined),
    };
    const s = mk();
    const onPaid = vi.fn();
    await expect(runSession(deps, s, { onPaid })).resolves.toEqual(found);
    expect(order).toEqual(["pay", "lookup"]);
    expect(s.paid).toBe(true);
    expect(onPaid).toHaveBeenCalledOnce();
  });

  it("pays with the nonce but sends only phone and salt to the server", async () => {
    const deps = { pay: vi.fn(async () => undefined), submit: vi.fn(async () => found), sleep: vi.fn() };
    const s = mk();
    await runSession(deps, s);
    expect(deps.pay).toHaveBeenCalledWith(s.nonce);
    expect(deps.submit).toHaveBeenCalledWith(s.phone, s.salt);
    expect(deps.submit.mock.calls[0]).not.toContain(s.nonce);
  });

  it("retries with the same salt, so the server derives the same nonce", async () => {
    const submit = vi.fn().mockRejectedValueOnce(new ApiError("chain_error", "x", 502)).mockResolvedValueOnce(found);
    const deps = { pay: vi.fn(async () => undefined), submit, sleep: vi.fn() };
    const s = mk();
    await expect(runSession(deps, s)).rejects.toBeInstanceOf(ApiError);
    await runSession(deps, s);
    expect(deps.pay).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0][1]).toBe(submit.mock.calls[1][1]);
  });

  it("does not pay again on retry of a paid session", async () => {
    const deps = { pay: vi.fn(), submit: vi.fn(async () => found), sleep: vi.fn() };
    const s = { ...mk(), paid: true };
    await runSession(deps, s);
    expect(deps.pay).not.toHaveBeenCalled();
  });

  it("keeps paid=false when payment fails, so retry pays", async () => {
    const deps = {
      pay: vi.fn().mockRejectedValueOnce(new WalletError("rejected", "no")).mockResolvedValueOnce(undefined),
      submit: vi.fn(async () => found),
      sleep: vi.fn(),
    };
    const s = mk();
    await expect(runSession(deps, s)).rejects.toBeInstanceOf(WalletError);
    expect(s.paid).toBe(false);
    await runSession(deps, s);
    expect(deps.pay).toHaveBeenCalledTimes(2);
  });

  it("retries payment_not_found a few times while the payment becomes visible", async () => {
    const lookup = vi
      .fn()
      .mockRejectedValueOnce(new ApiError("payment_not_found", "x", 402))
      .mockRejectedValueOnce(new ApiError("payment_not_found", "x", 402))
      .mockResolvedValueOnce(found);
    const deps = { pay: vi.fn(), submit: lookup, sleep: vi.fn(async () => undefined) };
    await expect(runSession(deps, mk())).resolves.toEqual(found);
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(deps.sleep).toHaveBeenCalledTimes(2);
  });

  it("gives up after the retries", async () => {
    const lookup = vi.fn().mockRejectedValue(new ApiError("payment_not_found", "x", 402));
    const deps = { pay: vi.fn(), submit: lookup, sleep: vi.fn(async () => undefined) };
    const s = mk();
    await expect(runSession(deps, s)).rejects.toMatchObject({ kind: "payment_not_found" });
    expect(lookup).toHaveBeenCalledTimes(4);
    expect(s.paid).toBe(true); // ödendi: "Try again" tekrar ödetmez
  });

  it.each(["payment_already_used", "rate_limited", "chain_error"] as const)("does not retry %s", async (kind) => {
    const lookup = vi.fn().mockRejectedValue(new ApiError(kind, "x"));
    await expect(runSession({ pay: vi.fn(), submit: lookup, sleep: vi.fn() }, mk())).rejects.toMatchObject({ kind });
    expect(lookup).toHaveBeenCalledOnce();
  });
});

describe("describeError", () => {
  it("matches the designed error cards", () => {
    expect(describeError(new ApiError("payment_not_found", ""))).toMatchObject({ title: "Payment not found", action: "retry" });
    expect(describeError(new ApiError("payment_already_used", ""))).toMatchObject({
      title: "This payment was already used",
      action: "restart",
      actionLabel: "Start new lookup",
    });
    expect(describeError(new ApiError("rate_limited", ""))).toMatchObject({
      title: "Too many requests, please wait a moment",
      waitSeconds: 30,
    });
  });
  it("explains wallet and payment failures without blaming the user", () => {
    expect(describeError(new WalletError("rejected", "")).body).toMatch(/Nothing was charged/);
    expect(describeError(new PaymentError("insufficient_funds", "")).title).toBe("Not enough XLM");
    expect(describeError(new Error("boom")).title).toBe("Something went wrong");
  });
});

describe("describeError (tag mode)", () => {
  it("talks about deposits and reports, not payments and lookups", () => {
    expect(describeError(new ApiError("payment_not_found", ""), "tag").title).toBe("Deposit not found");
    expect(describeError(new ApiError("payment_already_used", ""), "tag")).toMatchObject({
      title: "This deposit was already used",
      actionLabel: "Start new report",
    });
    expect(describeError(new WalletError("rejected", ""), "tag").body).toMatch(/Nothing was locked/);
    expect(describeError(new PaymentError("insufficient_funds", ""), "tag").body).toMatch(/5 XLM/);
  });
  it("lookup mode keeps the original wording", () => {
    expect(describeError(new ApiError("payment_not_found", "")).title).toBe("Payment not found");
  });
});

describe("helpers", () => {
  it("shortens addresses", () => {
    expect(shortAddress("GBDEABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPIYRB")).toBe("GBDE…IYRB");
  });
  it("formats the report date", () => {
    expect(formatReportDate(Date.UTC(2026, 11, 8, 12) / 1000)).toBe("8 Dec 2026");
  });
});
