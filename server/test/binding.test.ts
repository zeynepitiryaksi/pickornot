import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/api.js";
import type { Chain, ChallengeSubmission, Label, QueryRecord, TagRecord } from "../src/chain.js";
import { deriveNonce } from "../src/nonce.js";
import { normalizePhone } from "../src/phone.js";
import { phoneKey } from "../src/phoneKey.js";

/**
 * Güvenlik açığı: nonce zincirde herkese açık. Eskiden sunucu nonce'u istemciden alıyordu;
 * zinciri izleyen biri başkasının AÇIK emanetini kendi seçtiği numarayla çözebilirdi.
 * Şimdi nonce = SHA256(numara + salt); salt zincire hiç yazılmaz.
 */
const SECRET = Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex");
const ALICE_PHONE = "+90 555 000 11 11";
const ATTACKER_PHONE = "+90 555 000 99 99";
const ALICE_SALT = "a1".repeat(32);
const OTHER_SALT = "b2".repeat(32);
const ALICE_NONCE = deriveNonce(normalizePhone(ALICE_PHONE), ALICE_SALT);

const label: Label = { tagger: "GTAGGER", category: "Scam", deposit: 50_000_000n, createdAt: 1_700_000_000n, status: "Active" };

/** Zincirde yalnızca Alice'in ödemesi var (üç tür emanet de ALICE_NONCE ile açık). */
function chainWithAlicePayments() {
  const q: QueryRecord = { payer: "GALICE", amount: 1_000_000n, status: "Open" };
  const t: TagRecord = { tagger: "GALICE", category: "Scam", deposit: 50_000_000n, status: "Open" };
  const c: ChallengeSubmission = { challenger: "GALICE", deposit: 50_000_000n, status: "Open" };
  const chain = {
    getQuery: vi.fn(async (n: string) => (n === ALICE_NONCE ? q : null)),
    settleQuery: vi.fn(async () => ({ txHash: "tq", label: label as Label | null })),
    getTag: vi.fn(async (n: string) => (n === ALICE_NONCE ? t : null)),
    settleLabel: vi.fn(async () => ({ txHash: "tl", applied: true })),
    getChallengeSubmission: vi.fn(async (n: string) => (n === ALICE_NONCE ? c : null)),
    settleChallenge: vi.fn(async () => ({ txHash: "tc", applied: true })),
  };
  return chain as unknown as Chain & typeof chain;
}

const apps: Array<{ close: () => Promise<undefined> }> = [];
async function makeApp(chain: Chain) {
  const app = await buildApp({
    chain,
    hmacSecret: SECRET,
    publicConfig: { contractId: "CTEST", rpcUrl: "https://rpc.example", networkPassphrase: "Test" },
    webOrigin: "http://localhost:5173",
    limits: { global: 1000, lookup: 1000, tag: 1000 },
  });
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

const ENDPOINTS = [
  { url: "/api/lookup", read: "getQuery", settle: "settleQuery", ok: { status: "found", category: "Scam", labeledAt: 1_700_000_000 } },
  { url: "/api/tag", read: "getTag", settle: "settleLabel", ok: { status: "added" } },
  { url: "/api/challenge", read: "getChallengeSubmission", settle: "settleChallenge", ok: { status: "challenged" } },
] as const;

describe.each(ENDPOINTS)("$url: başkasının ödemesi başka numarayla kullanılamaz", ({ url, read, settle, ok }) => {
  const send = (app: Awaited<ReturnType<typeof makeApp>>, body: object) =>
    app.inject({ method: "POST", url, payload: body });

  it("ödemenin sahibi kendi numarası ve salt'ıyla çözebilir", async () => {
    const chain = chainWithAlicePayments();
    const res = await send(await makeApp(chain), { phone: ALICE_PHONE, salt: ALICE_SALT });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(ok);
    expect(chain[settle]).toHaveBeenCalledWith(ALICE_NONCE, phoneKey(SECRET, ALICE_PHONE));
  });

  it("saldırgan başka bir numara ile aynı salt'ı gönderirse ödeme bulunamaz, çözme yapılmaz", async () => {
    const chain = chainWithAlicePayments();
    const res = await send(await makeApp(chain), { phone: ATTACKER_PHONE, salt: ALICE_SALT });

    expect(res.statusCode).toBe(402);
    expect(res.json().error).toBe("payment_not_found");
    expect(chain[settle]).not.toHaveBeenCalled();
  });

  it("aynı numara ama başka salt: ödeme bulunamaz", async () => {
    const chain = chainWithAlicePayments();
    const res = await send(await makeApp(chain), { phone: ALICE_PHONE, salt: OTHER_SALT });

    expect(res.statusCode).toBe(402);
    expect(chain[settle]).not.toHaveBeenCalled();
  });

  it("zincirde görünen nonce'u salt diye göndermek işe yaramaz", async () => {
    const chain = chainWithAlicePayments();
    const app = await makeApp(chain);
    for (const phone of [ALICE_PHONE, ATTACKER_PHONE]) {
      const res = await send(app, { phone, salt: ALICE_NONCE });
      expect(res.statusCode).toBe(402);
    }
    expect(chain[settle]).not.toHaveBeenCalled();
  });

  it("nonce'u doğrudan göndermek reddedilir (nonce istemciden alınmaz)", async () => {
    const chain = chainWithAlicePayments();
    const res = await send(await makeApp(chain), { phone: ATTACKER_PHONE, nonce: ALICE_NONCE });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_request");
    expect(chain[read]).not.toHaveBeenCalled();
    expect(chain[settle]).not.toHaveBeenCalled();
  });

  it("sunucu emaneti yalnızca kendi hesapladığı nonce ile arar", async () => {
    const chain = chainWithAlicePayments();
    await send(await makeApp(chain), { phone: ATTACKER_PHONE, salt: ALICE_SALT });

    const asked = (chain[read] as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(asked).toEqual([deriveNonce(normalizePhone(ATTACKER_PHONE), ALICE_SALT)]);
    expect(asked[0]).not.toBe(ALICE_NONCE);
  });

  it("saldırganın denemesi Alice'in ödemesini harcamaz: Alice sonra yine çözebilir", async () => {
    const chain = chainWithAlicePayments();
    const app = await makeApp(chain);

    expect((await send(app, { phone: ATTACKER_PHONE, salt: ALICE_SALT })).statusCode).toBe(402);
    const res = await send(app, { phone: ALICE_PHONE, salt: ALICE_SALT });
    expect(res.statusCode).toBe(200);
    expect(chain[settle]).toHaveBeenCalledTimes(1);
  });

  it("aynı numaranın farklı yazımı aynı nonce'u verir (boşluk, parantez, tire)", async () => {
    const chain = chainWithAlicePayments();
    const res = await send(await makeApp(chain), { phone: "+90 (555) 000-11-11", salt: ALICE_SALT.toUpperCase() });

    expect(res.statusCode).toBe(200);
    expect(chain[settle]).toHaveBeenCalledWith(ALICE_NONCE, phoneKey(SECRET, ALICE_PHONE));
  });
});
