// Hakem kararı (v1: yalnızca admin). HTTP'ye açık DEĞİL; yönetici bunu kendi bilgisayarında çalıştırır.
// Kullanım: npm run resolve -- "+905550001111" unfair   (etiket haksız: kaldırılır, depozito yanar)
//           npm run resolve -- "+905550001111" fair     (etiket haklı: kalır, itiraz teminatı platforma gider)
import { rpc } from "@stellar/stellar-sdk";
import { createChain } from "../chain.js";
import { loadChainConfig, loadConfig } from "../config.js";
import { resolveNumber } from "../service.js";

const [phone, verdict] = process.argv.slice(2);
if (!phone || (verdict !== "fair" && verdict !== "unfair")) {
  console.error('Kullanım: npm run resolve -- "+905550001111" fair|unfair');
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
  const { txHash } = await resolveNumber({ chain, hmacSecret }, phone, verdict === "unfair");
  console.log(`Karar yazıldı (${verdict === "unfair" ? "etiket haksız" : "etiket haklı"}). İşlem: ${txHash}`);
} catch (e) {
  console.error(`${e instanceof Error ? e.name : "Hata"}: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
