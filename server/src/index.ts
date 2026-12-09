import { rpc } from "@stellar/stellar-sdk";
import { buildApp } from "./app.js";
import { createChain } from "./chain.js";
import { loadChainConfig, loadConfig, loadHttpConfig } from "./config.js";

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

  const app = await buildApp({
    chain,
    hmacSecret,
    publicConfig: {
      contractId: chainCfg.contractId,
      rpcUrl: chainCfg.rpcUrl,
      networkPassphrase: chainCfg.networkPassphrase,
    },
    webOrigin: http.webOrigin,
    logger: { level: "info" },
  });

  // Yalnızca yerel makineye bağlanır; dışarı açmak ayrı bir karardır.
  await app.listen({ port: http.port, host: "127.0.0.1" });
} catch (e) {
  console.error(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  process.exit(1);
}
