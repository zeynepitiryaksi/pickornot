import { Account, Address, Keypair, Networks, StrKey, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/api.js";
import {
  ChainError,
  createChain,
  parseChallengeSubmission,
  type Chain,
  type ChallengeSubmission,
  type RpcLike,
} from "../src/chain.js";
import { InvalidSaltError, deriveNonce } from "../src/nonce.js";
import { InvalidPhoneError, normalizePhone } from "../src/phone.js";
import { phoneKey } from "../src/phoneKey.js";
import {
  PaymentAlreadyUsedError,
  PaymentNotFoundError,
  challengeNumber,
  resolveNumber,
} from "../src/service.js";

const SECRET = Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex");
const PHONE = "+90 555 000 11 11";
const NONCE = "cd".repeat(32); // zincir istemcisi testlerinde düz değer
const SALT = "34".repeat(32);
const DERIVED = deriveNonce(normalizePhone("+90 555 000 11 11"), SALT);
const KEY = "01".repeat(32);
const admin = Keypair.random();
const challengerG = Keypair.random().publicKey();
const contractId = StrKey.encodeContract(Buffer.alloc(32, 7));

// ---------------------------------------------------------------- zincir katmanı
const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const entry = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });
const subSc = (status: string) =>
  xdr.ScVal.scvMap([
    entry("challenger", new Address(challengerG).toScVal()),
    entry("deposit", nativeToScVal(50_000_000n, { type: "i128" })),
    entry("status", xdr.ScVal.scvVec([sym(status)])),
  ]);
const simOk = (retval: xdr.ScVal) =>
  ({ id: "1", latestLedger: 1, events: [], _parsed: true, transactionData: {}, minResourceFee: "100", result: { auth: [], retval } }) as never;

function fakeRpc(over: Partial<Record<keyof RpcLike, unknown>> = {}) {
  const base = {
    getAccount: vi.fn(async () => new Account(admin.publicKey(), "100")),
    simulateTransaction: vi.fn(async () => simOk(xdr.ScVal.scvVoid())),
    prepareTransaction: vi.fn(async (tx: unknown) => tx),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "ch123" })),
    pollTransaction: vi.fn(async () => ({ status: "SUCCESS", returnValue: xdr.ScVal.scvBool(true) })),
  };
  return { rpc: { ...base, ...over } as unknown as RpcLike, mocks: base };
}
const chainWith = (r: RpcLike) =>
  createChain({ rpc: r, contractId, networkPassphrase: Networks.TESTNET, admin, pollAttempts: 1 });
const fnOf = (call: unknown) => {
  const tx = (call as [{ operations: Array<{ func: xdr.HostFunction }> }])[0];
  const f = tx.operations[0]!.func as xdr.HostFunctionInvokeContract;
  return { name: String(f.invokeContract.functionName), args: f.invokeContract.args };
};

describe("chain: itiraz", () => {
  it("başvuruyu okur; yoksa null; bozuk veriyi reddeder", async () => {
    expect(parseChallengeSubmission(subSc("Open"))).toEqual({ challenger: challengerG, deposit: 50_000_000n, status: "Open" });
    expect(parseChallengeSubmission(xdr.ScVal.scvVoid())).toBeNull();
    expect(() => parseChallengeSubmission(subSc("Nope"))).toThrow(ChainError);
    const found = fakeRpc({ simulateTransaction: vi.fn(async () => simOk(subSc("Applied"))) });
    expect((await chainWith(found.rpc).getChallengeSubmission(NONCE))?.status).toBe("Applied");
  });

  it("settle_challenge: admin imzalı, 2 argüman; true/false döner", async () => {
    const f = fakeRpc();
    expect(await chainWith(f.rpc).settleChallenge(NONCE, KEY)).toEqual({ txHash: "ch123", applied: true });
    const { name, args } = fnOf(f.mocks.sendTransaction.mock.calls[0]);
    expect(name).toBe("settle_challenge");
    expect(args).toHaveLength(2);

    const no = fakeRpc({ pollTransaction: vi.fn(async () => ({ status: "SUCCESS", returnValue: xdr.ScVal.scvBool(false) })) });
    expect((await chainWith(no.rpc).settleChallenge(NONCE, KEY)).applied).toBe(false);
  });

  it("settle_challenge beklenmeyen dönüşü reddeder", async () => {
    const bad = fakeRpc({ pollTransaction: vi.fn(async () => ({ status: "SUCCESS", returnValue: xdr.ScVal.scvVoid() })) });
    await expect(chainWith(bad.rpc).settleChallenge(NONCE, KEY)).rejects.toThrow(ChainError);
  });

  it("resolve: anahtar + bool ile çağrılır", async () => {
    const f = fakeRpc();
    await chainWith(f.rpc).resolveChallenge(KEY, true);
    const { name, args } = fnOf(f.mocks.sendTransaction.mock.calls[0]);
    expect(name).toBe("resolve");
    expect(args).toHaveLength(2);
    expect(scValToNative(args[1]!)).toBe(true);
  });
});

// ---------------------------------------------------------------- servis katmanı
const openSub: ChallengeSubmission = { challenger: "GCHALLENGER", deposit: 50_000_000n, status: "Open" };

function fakeChain(over: Partial<Chain> = {}) {
  const chain = {
    getQuery: vi.fn(async () => null),
    settleQuery: vi.fn(async () => ({ txHash: "q", label: null })),
    getTag: vi.fn(async () => null),
    settleLabel: vi.fn(async () => ({ txHash: "t", applied: true })),
    getChallengeSubmission: vi.fn(async () => openSub as ChallengeSubmission | null),
    settleChallenge: vi.fn(async () => ({ txHash: "c1", applied: true })),
    resolveChallenge: vi.fn(async () => ({ txHash: "r1" })),
    ...over,
  };
  return chain as Chain & typeof chain;
}

describe("challengeNumber", () => {
  it("teminat emanetteyse itiraz eder; itiraz edenin adresi DÖNMEZ", async () => {
    const chain = fakeChain();
    const res = await challengeNumber({ chain, hmacSecret: SECRET }, PHONE, SALT);
    expect(res).toEqual({ status: "challenged" });
    expect(JSON.stringify(res)).not.toMatch(/GCHALLENGER/);
    expect(chain.settleChallenge).toHaveBeenCalledWith(DERIVED, phoneKey(SECRET, PHONE));
  });

  it("geçersiz itirazda 'not_challengeable, iade edildi' döner", async () => {
    const chain = fakeChain({ settleChallenge: vi.fn(async () => ({ txHash: "c2", applied: false })) });
    expect(await challengeNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).toEqual({
      status: "not_challengeable",
      refunded: true,
    });
  });

  it("teminat yoksa reddeder ve sonuçlandırmaya girmez", async () => {
    const chain = fakeChain({ getChallengeSubmission: vi.fn(async () => null) });
    await expect(challengeNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow(PaymentNotFoundError);
    expect(chain.settleChallenge).not.toHaveBeenCalled();
  });

  it.each(["Applied", "Refunded"] as const)("başvuru zaten %s ise reddeder", async (status) => {
    const chain = fakeChain({ getChallengeSubmission: vi.fn(async () => ({ ...openSub, status })) });
    await expect(challengeNumber({ chain, hmacSecret: SECRET }, PHONE, SALT)).rejects.toThrow(PaymentAlreadyUsedError);
    expect(chain.settleChallenge).not.toHaveBeenCalled();
  });

  it("geçersiz numara/salt'ta zincire hiç gitmez", async () => {
    const chain = fakeChain();
    await expect(challengeNumber({ chain, hmacSecret: SECRET }, "0555", SALT)).rejects.toThrow(InvalidPhoneError);
    await expect(challengeNumber({ chain, hmacSecret: SECRET }, PHONE, "kısa")).rejects.toThrow(InvalidSaltError);
    expect(chain.getChallengeSubmission).not.toHaveBeenCalled();
  });
});

describe("resolveNumber", () => {
  it("HMAC anahtarı ve kararla zincire gider (ham numara değil)", async () => {
    const chain = fakeChain();
    await resolveNumber({ chain, hmacSecret: SECRET }, PHONE, true);
    expect(chain.resolveChallenge).toHaveBeenCalledWith(phoneKey(SECRET, PHONE), true);
    await resolveNumber({ chain, hmacSecret: SECRET }, PHONE, false);
    expect(chain.resolveChallenge).toHaveBeenLastCalledWith(phoneKey(SECRET, PHONE), false);
  });
});

// ---------------------------------------------------------------- HTTP katmanı
const apps: Array<{ close: () => Promise<undefined> }> = [];
async function makeApp(chain: Chain = fakeChain()) {
  const app = await buildApp({
    chain,
    hmacSecret: SECRET,
    publicConfig: { contractId: "C", rpcUrl: "https://rpc", networkPassphrase: "P" },
    webOrigin: "http://localhost:5173",
  });
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});
const post = (app: Awaited<ReturnType<typeof makeApp>>, payload: unknown) =>
  app.inject({ method: "POST", url: "/api/challenge", payload: payload as object });

describe("POST /api/challenge", () => {
  it("200 challenged / not_challengeable", async () => {
    const ok = await post(await makeApp(), { phone: PHONE, salt: SALT });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ status: "challenged" });

    const chain = fakeChain({ settleChallenge: vi.fn(async () => ({ txHash: "t", applied: false })) });
    expect((await post(await makeApp(chain), { phone: PHONE, salt: SALT })).json()).toEqual({
      status: "not_challengeable",
      refunded: true,
    });
  });

  it("402 teminat yok, 409 zaten kullanılmış, 400 geçersiz girdi, 502 zincir hatası", async () => {
    const none = await post(await makeApp(fakeChain({ getChallengeSubmission: vi.fn(async () => null) })), { phone: PHONE, salt: SALT });
    expect(none.statusCode).toBe(402);

    const used = await post(
      await makeApp(fakeChain({ getChallengeSubmission: vi.fn(async () => ({ ...openSub, status: "Applied" as const })) })),
      { phone: PHONE, salt: SALT },
    );
    expect(used.statusCode).toBe(409);

    const app = await makeApp();
    expect((await post(app, { phone: "05550001111", salt: SALT })).json().error).toBe("invalid_phone");
    expect((await post(app, { phone: PHONE, salt: SALT, extra: 1 })).statusCode).toBe(400);

    const boom = fakeChain({
      settleChallenge: vi.fn(async () => {
        throw new ChainError("boom", "txh");
      }),
    });
    expect((await post(await makeApp(boom), { phone: PHONE, salt: SALT })).statusCode).toBe(502);
  });

  it("karar (resolve) HTTP'den ERİŞİLEMEZ", async () => {
    const res = await (await makeApp()).inject({ method: "POST", url: "/api/resolve", payload: { phone: PHONE, unfair: true } });
    expect(res.statusCode).toBe(404);
  });
});
