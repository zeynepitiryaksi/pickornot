import { Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp, type AppOptions } from "../src/api.js";
import { ChainError, type Chain, type Label, type QueryRecord } from "../src/chain.js";
import { deriveNonce } from "../src/nonce.js";
import { normalizePhone } from "../src/phone.js";

const SECRET = Buffer.from("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "hex");
const PHONE = "+90 555 000 11 11";
const SALT = "cd".repeat(32);
const NONCE = deriveNonce(normalizePhone(PHONE), SALT);
const ORIGIN = "http://localhost:5173";

const open: QueryRecord = { payer: "GPAYER", amount: 1_000_000n, status: "Open" };
const label: Label = {
  tagger: "GTAGGERSECRETADDRESS",
  category: "Scam",
  deposit: 50_000_000n,
  createdAt: 1_700_000_000n,
  status: "Active",
};

function fakeChain(over: Partial<Chain> = {}) {
  const chain = {
    getQuery: vi.fn(async () => open as QueryRecord | null),
    settleQuery: vi.fn(async () => ({ txHash: "tx1", label: label as Label | null })),
    ...over,
  };
  return chain as Chain & typeof chain;
}

const apps: Array<{ close: () => Promise<undefined> }> = [];
async function makeApp(over: Partial<AppOptions> = {}) {
  const chain = over.chain ?? fakeChain();
  const app = await buildApp({
    chain,
    hmacSecret: SECRET,
    publicConfig: {
      contractId: "CTESTCONTRACT",
      rpcUrl: "https://soroban-testnet.stellar.org",
      networkPassphrase: "Test SDF Network ; September 2015",
    },
    webOrigin: ORIGIN,
    ...over,
  });
  apps.push(app);
  return { app, chain: chain as ReturnType<typeof fakeChain> };
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

const post = (app: Awaited<ReturnType<typeof makeApp>>["app"], payload: unknown) =>
  app.inject({ method: "POST", url: "/api/lookup", payload: payload as object });

describe("GET /health ve /api/config", () => {
  it("sağlık kontrolü çalışır", async () => {
    const { app } = await makeApp();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it("yalnızca gizli olmayan ayarları verir", async () => {
    const { app } = await makeApp();
    const res = await app.inject({ method: "GET", url: "/api/config" });
    expect(res.json()).toEqual({
      network: "testnet",
      contractId: "CTESTCONTRACT",
      rpcUrl: "https://soroban-testnet.stellar.org",
      networkPassphrase: "Test SDF Network ; September 2015",
    });
    // Gizli değerler yanıtta olamaz.
    expect(res.body).not.toMatch(/secret|hmac|admin/i);
  });
});

describe("POST /api/lookup", () => {
  it("ödeme açık ve kayıt varsa sonucu döner; etiketleyen adresi YOK", async () => {
    const { app } = await makeApp();
    const res = await post(app, { phone: PHONE, salt: SALT });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "found", category: "Scam", labeledAt: 1_700_000_000 });
    expect(res.body).not.toContain("GTAGGERSECRETADDRESS");
  });

  it("kayıt yoksa 200 ve not_found/refunded döner", async () => {
    const chain = fakeChain({ settleQuery: vi.fn(async () => ({ txHash: "t", label: null })) });
    const { app } = await makeApp({ chain });
    const res = await post(app, { phone: PHONE, salt: SALT });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "not_found", refunded: true });
  });

  it("ödeme yoksa 402 döner ve çözme yapılmaz", async () => {
    const chain = fakeChain({ getQuery: vi.fn(async () => null) });
    const { app } = await makeApp({ chain });
    const res = await post(app, { phone: PHONE, salt: SALT });

    expect(res.statusCode).toBe(402);
    expect(res.json().error).toBe("payment_not_found");
    expect(chain.settleQuery).not.toHaveBeenCalled();
  });

  it("ödeme zaten kullanılmışsa 409 döner", async () => {
    const chain = fakeChain({ getQuery: vi.fn(async () => ({ ...open, status: "Charged" as const })) });
    const { app } = await makeApp({ chain });
    const res = await post(app, { phone: PHONE, salt: SALT });

    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("payment_already_used");
  });

  it("geçersiz numarada 400 döner ve zincire gitmez", async () => {
    const { app, chain } = await makeApp();
    const res = await post(app, { phone: "05550001111", salt: SALT });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_phone");
    expect(chain.getQuery).not.toHaveBeenCalled();
  });

  it.each([
    ["eksik alan (salt yok)", { phone: PHONE }],
    ["kısa salt", { phone: PHONE, salt: "abc" }],
    ["eski biçim: nonce istemciden alınmaz", { phone: PHONE, nonce: NONCE }],
    ["hem nonce hem salt", { phone: PHONE, nonce: NONCE, salt: SALT }],
    ["fazladan alan", { phone: PHONE, salt: SALT, extra: 1 }],
    ["metin olmayan numara", { phone: 905550001111, salt: SALT }],
    ["çok uzun numara", { phone: "+" + "9".repeat(40), salt: SALT }],
  ])("biçimi bozuk istekte 400 döner: %s", async (_name, body) => {
    const { app, chain } = await makeApp();
    const res = await post(app, body);

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_request");
    expect(chain.getQuery).not.toHaveBeenCalled();
  });

  it("zincir hatasında 502 döner; iç ayrıntı sızmaz", async () => {
    const chain = fakeChain({
      getQuery: vi.fn(async () => {
        throw new ChainError("RPC patladı: internal-detail-xyz", "deadbeef");
      }),
    });
    const { app } = await makeApp({ chain });
    const res = await post(app, { phone: PHONE, salt: SALT });

    expect(res.statusCode).toBe(502);
    expect(res.json().error).toBe("chain_error");
    expect(res.body).not.toContain("internal-detail-xyz");
    expect(res.body).not.toContain("deadbeef");
  });

  it("beklenmeyen hatada 500 döner; ayrıntı sızmaz", async () => {
    const chain = fakeChain({
      getQuery: vi.fn(async () => {
        throw new Error("gizli-stack-bilgisi");
      }),
    });
    const { app } = await makeApp({ chain });
    const res = await post(app, { phone: PHONE, salt: SALT });

    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("gizli-stack-bilgisi");
  });

  it("çok büyük gövdede 413 döner", async () => {
    const { app } = await makeApp();
    const res = await post(app, { phone: PHONE, salt: SALT, pad: "x".repeat(5000) });
    expect(res.statusCode).toBe(413);
  });
});

describe("istek sınırı (rate limit)", () => {
  it("lookup için sınır aşılınca 429 döner", async () => {
    const { app } = await makeApp({ limits: { lookup: 3, global: 100 } });
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) {
      codes.push((await post(app, { phone: PHONE, salt: SALT })).statusCode);
    }
    expect(codes.slice(0, 3).every((c) => c !== 429)).toBe(true);
    expect(codes[3]).toBe(429);
  });

  it("genel sınır aşılınca 429 döner", async () => {
    const { app } = await makeApp({ limits: { global: 2 } });
    const a = await app.inject({ method: "GET", url: "/health" });
    const b = await app.inject({ method: "GET", url: "/health" });
    const c = await app.inject({ method: "GET", url: "/health" });
    expect([a.statusCode, b.statusCode, c.statusCode]).toEqual([200, 200, 429]);
    expect(c.json().error).toBe("rate_limited");
  });
});

describe("CORS", () => {
  it("izin verilen kökene izin verir", async () => {
    const { app } = await makeApp();
    const res = await app.inject({ method: "GET", url: "/health", headers: { origin: ORIGIN } });
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGIN);
  });

  it("başka kökene izin vermez", async () => {
    const { app } = await makeApp();
    const res = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "http://kotu-site.example" },
    });
    expect(res.headers["access-control-allow-origin"]).not.toBe("http://kotu-site.example");
  });
});

describe("gizlilik: loglar", () => {
  it("telefon numarası, salt ve nonce loglara düşmez", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const { app } = await makeApp({ logger: { level: "info", stream } });

    await post(app, { phone: PHONE, salt: SALT });
    await post(app, { phone: "05550001111", salt: SALT }); // hata yolu da loglanır

    const all = lines.join("\n");
    expect(all.length).toBeGreaterThan(0); // loglama gerçekten çalışıyor
    expect(all).not.toContain("5550001111");
    expect(all).not.toContain("555 000 11 11");
    expect(all).not.toContain(SALT);
    expect(all).not.toContain(NONCE);
    // İstemci IP'si de yazılmaz.
    expect(all).not.toContain("remoteAddress");
    expect(all).not.toContain("127.0.0.1");
  });
});
