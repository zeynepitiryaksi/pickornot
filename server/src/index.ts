import { rpc } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { createChain } from "./chain.js";
import { loadChainConfig, loadConfig, loadHttpConfig } from "./config.js";

// Vercel'de süreç kendi portunu dinlemez; uygulama dışa aktarılır ve istekleri Vercel yönlendirir.
const onVercel = Boolean(process.env.VERCEL);

let app: FastifyInstance;
try {
  const { hmacSecret } = loadConfig();
  const chainCfg = loadChainConfig();
  const http = loadHttpConfig();

  const chain = createChain({
    rpc: new rpc.Server(chainCfg.rpcUrl),
    contractId: chainCfg.contractId,
    networkPassphrase: chainCfg.networkPassphrase,
    admin: chainCfg.adminKeypair,
  });

  app = await buildApp({
    chain,
    hmacSecret,
    publicConfig: {
      contractId: chainCfg.contractId,
      rpcUrl: chainCfg.rpcUrl,
      networkPassphrase: chainCfg.networkPassphrase,
    },
    webOrigin: http.webOrigin,
    logger: { level: "info" },
    trustProxy: onVercel,
  });

  // Yerelde yalnızca bu makineye bağlanır; dışarı açmak ayrı bir karardır.
  if (!onVercel) await app.listen({ port: http.port, host: "127.0.0.1" });
} catch (e) {
  console.error(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  process.exit(1);
}

export default app;
