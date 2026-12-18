import { rpc } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./api.js";
import { createChain } from "./chain.js";
import { loadChainConfig, loadConfig, loadHttpConfig } from "./config.js";

const onVercel = Boolean(process.env.VERCEL);

let app: FastifyInstance | undefined;
let bootError: string | undefined;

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

  if (!onVercel) await app.listen({ port: http.port, host: "127.0.0.1" });
} catch (e) {
  bootError = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  console.error(bootError);
  if (!onVercel) process.exit(1);
}

export default onVercel
  ? async (req: any, res: any) => {
      if (bootError || !app) {
        res.statusCode = 500;
        res.setHeader("content-type", "text/plain; charset=utf-8");
        res.end(`BOOT_ERROR:\n${bootError ?? "app undefined"}`);
        return;
      }
      await app.ready();
      app.server.emit("request", req, res);
    }
  : app;