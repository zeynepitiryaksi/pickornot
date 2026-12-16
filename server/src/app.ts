import type { Writable } from "node:stream";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { ChainError, type Chain } from "./chain.js";
import { InvalidPhoneError } from "./phone.js";
import {
  InvalidNonceError,
  PaymentAlreadyUsedError,
  PaymentNotFoundError,
  lookupNumber,
  tagNumber,
  challengeNumber,
} from "./service.js";

export interface PublicConfig {
  contractId: string;
  rpcUrl: string;
  networkPassphrase: string;
}

export interface AppOptions {
  chain: Chain;
  hmacSecret: Buffer;
  /** Arayüzün bağlanması için gereken, gizli olmayan bilgiler. */
  publicConfig: PublicConfig;
  /** Yalnızca bu kökenden gelen tarayıcı isteklerine CORS izni verilir. */
  webOrigin: string;
  /** Dakika başına istek sınırı (IP başına). */
  limits?: { global?: number; lookup?: number; tag?: number };
  /** false = log yok. Aksi halde yalnızca yöntem ve adres loglanır. */
  logger?: false | { level: string; stream?: Writable };
  /** Ters vekil (örn. Vercel) arkasında gerçek istemci IP'sini kullan. Aksi halde hız sınırı herkesi tek IP sayar. */
  trustProxy?: boolean;
}

const phoneNonceBodySchema = {
  type: "object",
  required: ["phone", "nonce"],
  additionalProperties: false,
  properties: {
    phone: { type: "string", minLength: 8, maxLength: 32 },
    nonce: { type: "string", pattern: "^[0-9a-fA-F]{64}$" },
  },
} as const;

/**
 * HTTP API. Gizlilik kuralları:
 * - İstek gövdesi (telefon numarası) ASLA loglanmaz; yalnızca yöntem ve adres loglanır.
 * - Tek istekte tek numara; toplu sorgu ya da rehber yükleme yoktur.
 * - Etiketleyenin cüzdan adresi hiçbir yanıtta dönmez.
 */
export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    // Loglarda yalnızca yöntem ve adres kalır: IP, başlık ve gövde yazılmaz.
    logger: opts.logger
      ? {
          ...opts.logger,
          serializers: {
            req: (req: { method?: string; url?: string }) => ({ method: req.method, url: req.url }),
          },
        }
      : false,
    bodyLimit: 1024,
    trustProxy: opts.trustProxy ?? false,
    // Katı doğrulama: fazladan alan ya da tür dönüşümü yok. Beklenmeyen veri
    // (örn. rehber) sessizce yutulmaz, reddedilir.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });

  await app.register(cors, {
    origin: opts.webOrigin,
    methods: ["GET", "POST", "OPTIONS"],
  });
  await app.register(rateLimit, {
    global: true,
    max: opts.limits?.global ?? 60,
    timeWindow: "1 minute",
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof InvalidPhoneError) {
      return reply.code(400).send({ error: "invalid_phone", message: err.message });
    }
    if (err instanceof InvalidNonceError) {
      return reply.code(400).send({ error: "invalid_nonce", message: err.message });
    }
    if (err instanceof PaymentNotFoundError) {
      return reply.code(402).send({ error: "payment_not_found", message: err.message });
    }
    if (err instanceof PaymentAlreadyUsedError) {
      return reply.code(409).send({ error: "payment_already_used", message: err.message });
    }
    if (err instanceof ChainError) {
      // Mesaj güvenli (numara içermez); ayrıntı yalnızca sunucu logunda.
      req.log.error({ errName: err.name, txHash: err.txHash }, "chain error");
      return reply.code(502).send({ error: "chain_error", message: "Zincir işlemi tamamlanamadı." });
    }
    const e = err as { statusCode?: number; validation?: unknown };
    if (e.validation) {
      return reply.code(400).send({ error: "invalid_request", message: "İstek biçimi geçersiz." });
    }
    if (e.statusCode === 413) {
      return reply.code(413).send({ error: "payload_too_large", message: "İstek çok büyük." });
    }
    if (e.statusCode === 429) {
      return reply.code(429).send({ error: "rate_limited", message: "Çok fazla istek. Biraz bekleyin." });
    }
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ error: "bad_request", message: "İstek geçersiz." });
    }
    req.log.error({ errName: err instanceof Error ? err.name : "unknown" }, "unhandled error");
    return reply.code(500).send({ error: "internal_error", message: "Beklenmeyen bir hata oluştu." });
  });

  app.get("/health", async () => ({ ok: true }));

  app.get("/api/config", async () => ({
    network: "testnet",
    ...opts.publicConfig,
  }));

  app.post(
    "/api/lookup",
    {
      schema: { body: phoneNonceBodySchema },
      config: { rateLimit: { max: opts.limits?.lookup ?? 10, timeWindow: "1 minute" } },
    },
    async (req) => {
      const { phone, nonce } = req.body as { phone: string; nonce: string };
      return lookupNumber({ chain: opts.chain, hmacSecret: opts.hmacSecret }, phone, nonce);
    },
  );

  app.post(
    "/api/tag",
    {
      schema: { body: phoneNonceBodySchema },
      config: { rateLimit: { max: opts.limits?.tag ?? 5, timeWindow: "1 minute" } },
    },
    async (req) => {
      const { phone, nonce } = req.body as { phone: string; nonce: string };
      return tagNumber({ chain: opts.chain, hmacSecret: opts.hmacSecret }, phone, nonce);
    },
  );

  app.post(
    "/api/challenge",
    {
      schema: { body: phoneNonceBodySchema },
      config: { rateLimit: { max: opts.limits?.tag ?? 5, timeWindow: "1 minute" } },
    },
    async (req) => {
      const { phone, nonce } = req.body as { phone: string; nonce: string };
      return challengeNumber({ chain: opts.chain, hmacSecret: opts.hmacSecret }, phone, nonce);
    },
  );

  return app;
}
