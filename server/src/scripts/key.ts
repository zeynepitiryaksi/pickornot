// Kullanım: npm run key -- "+905550001111"
// Sahte numaranın zincirdeki anahtarını (HMAC, hex) yazar. Gizli değeri yazmaz.
import { loadConfig } from "../config.js";
import { phoneKey } from "../phoneKey.js";

const phone = process.argv[2];
if (!phone) {
  console.error('Kullanım: npm run key -- "+905550001111"');
  process.exit(1);
}
try {
  const { hmacSecret } = loadConfig();
  console.log(phoneKey(hmacSecret, phone));
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
