import { describe, expect, it, vi } from "vitest";
import { ApiError, challenge, fetchConfig, lookup, tag } from "../src/lib/api";

const json = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("lookup", () => {
  it("returns found", async () => {
    const f = json(200, { status: "found", category: "Scam", labeledAt: 1765152000 });
    await expect(lookup("+905550001111", "a".repeat(64), f, "")).resolves.toEqual({
      status: "found",
      category: "Scam",
      labeledAt: 1765152000,
    });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/lookup");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ phone: "+905550001111", salt: "a".repeat(64) });
  });
  it("returns not_found", async () => {
    await expect(lookup("+1", "n", json(200, { status: "not_found", refunded: true }), "")).resolves.toEqual({
      status: "not_found",
      refunded: true,
    });
  });
  it.each([
    [402, "payment_not_found"],
    [409, "payment_already_used"],
    [429, "rate_limited"],
    [502, "chain_error"],
    [400, "invalid_phone"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const f = json(status, { error: kind, message: "x" });
    await expect(lookup("+1", "n", f, "")).rejects.toMatchObject({ kind });
  });
  it("maps by status when the body has no known code", async () => {
    await expect(lookup("+1", "n", json(402, {}), "")).rejects.toMatchObject({ kind: "payment_not_found" });
    await expect(lookup("+1", "n", json(500, {}), "")).rejects.toMatchObject({ kind: "unknown" });
  });
  it("reports network failures", async () => {
    const f = vi.fn().mockRejectedValue(new TypeError("fail"));
    await expect(lookup("+1", "n", f, "")).rejects.toMatchObject({ kind: "network" });
  });
  it("rejects an unexpected 200 body", async () => {
    await expect(lookup("+1", "n", json(200, { status: "wat" }), "")).rejects.toBeInstanceOf(ApiError);
    await expect(lookup("+1", "n", json(200, { status: "found", category: "Other", labeledAt: 1 }), "")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("fetchConfig", () => {
  it("returns the public config", async () => {
    const cfg = { network: "testnet", contractId: "C", rpcUrl: "https://rpc", networkPassphrase: "P" };
    await expect(fetchConfig(json(200, cfg), "")).resolves.toEqual(cfg);
  });
  it("rejects an incomplete config", async () => {
    await expect(fetchConfig(json(200, { network: "testnet" }), "")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("request body", () => {
  it.each([
    ["lookup", lookup, { status: "not_found", refunded: true }],
    ["tag", tag, { status: "added" }],
    ["challenge", challenge, { status: "challenged" }],
  ] as const)("%s sends { phone, salt } and never a nonce", async (_n, fn, reply) => {
    const f = json(200, reply);
    await fn("+905550001111", "c".repeat(64), f, "");
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(Object.keys(body).sort()).toEqual(["phone", "salt"]);
  });

  it("maps invalid_salt from the server", async () => {
    const f = json(400, { error: "invalid_salt", message: "x" });
    await expect(lookup("+905550001111", "zz", f, "")).rejects.toMatchObject({ kind: "invalid_salt", status: 400 });
  });
});

describe("tag", () => {
  it("returns added and sends only phone and salt", async () => {
    const f = json(200, { status: "added" });
    await expect(tag("+905550001111", "a".repeat(64), f, "")).resolves.toEqual({ status: "added" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("/api/tag");
    expect(JSON.parse(init.body)).toEqual({ phone: "+905550001111", salt: "a".repeat(64) });
  });
  it("returns already_labeled", async () => {
    await expect(tag("+1", "n", json(200, { status: "already_labeled", refunded: true }), "")).resolves.toEqual({
      status: "already_labeled",
      refunded: true,
    });
  });
  it("maps errors like lookup does", async () => {
    await expect(tag("+1", "n", json(402, { error: "payment_not_found" }), "")).rejects.toMatchObject({ kind: "payment_not_found" });
    await expect(tag("+1", "n", json(409, {}), "")).rejects.toMatchObject({ kind: "payment_already_used" });
    await expect(tag("+1", "n", json(200, { status: "wat" }), "")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("challenge", () => {
  it("posts to /api/challenge and returns challenged", async () => {
    const f = json(200, { status: "challenged" });
    await expect(challenge("+905550001111", "a".repeat(64), f, "")).resolves.toEqual({ status: "challenged" });
    expect(f.mock.calls[0][0]).toBe("/api/challenge");
  });

  it("returns not_challengeable with refund", async () => {
    const f = json(200, { status: "not_challengeable", refunded: true });
    await expect(challenge("+1", "n", f, "")).resolves.toEqual({ status: "not_challengeable", refunded: true });
  });

  it("maps 402 and rejects odd answers", async () => {
    await expect(challenge("+1", "n", json(402, { error: "payment_not_found" }), "")).rejects.toMatchObject({ kind: "payment_not_found" });
    await expect(challenge("+1", "n", json(200, { status: "??" }), "")).rejects.toBeInstanceOf(ApiError);
  });
});
