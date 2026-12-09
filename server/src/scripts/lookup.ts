// Kullanım: npm run lookup -- "+905550001111" <nonce-64-hex>
// Kullanıcı emanete ücret bıraktıktan sonra sunucunun yaptığı işi elle çalıştırır:
// ödemeyi doğrular, anahtarla çözer, sonucu yazar.
import { rpc } from "@stellar/stellar-sdk";
import { createChain } from "../chain.js";
import { loadChainConfig, loadConfig } from "../config.js";
import { lookupNumber } from "../service.js";

const [phone, nonce] = process.argv.slice(2);
if (!phone || !nonce) {
  console.error('Kullanım: npm run lookup -- "+905550001111" <nonce-64-hex>');
  process.exit(1);
}
try {
  const { hmacSecret } = loadConfig();
  const cfg = loadChainConfig();
  const chain = createChain({
    rpc: new rpc.Server(cfg.rpcUrl),
    contractId: cfg.contractId,
    networkPassphrase: cfg.networkPassphrase,
    admin: cfg.adminKeypair,
  });
  const result = await lookupNumber({ chain, hmacSecret }, phone, nonce);
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(`${e instanceof Error ? e.name : "Hata"}: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
