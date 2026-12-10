# PickOrNot

> Know before you pick up.

Stellar/Soroban üzerinde sorgu başı mikro ödemeli spam ve dolandırıcı numara kaydı. Hackathon projesi, yalnızca Testnet.

## Klasörler
| Klasör | İçerik |
|---|---|
| `contracts/` | Rust + soroban-sdk sözleşmesi |
| `server/` | Node + TypeScript (HMAC, ödeme doğrulama) |
| `web/` | React arayüzü |
| `docs/` | Kurallar ve tasarım notları (`RULES.md`) |

## Sözleşme: test
```bash
cd contracts
cargo test
```

## Sözleşme: wasm derleme
```bash
rustup target add wasm32v1-none
cd contracts
cargo build --release --target wasm32v1-none
```

## Sunucu
```bash
cd server
npm install
npm test
npm start        # http://127.0.0.1:8787 (server/.env gerekir, .env.example'a bak)
```

## Web arayüzü
Önce sunucuyu başlat (yukarıda), sonra başka bir terminalde:
```bash
cd web
npm install
npm test
npm run dev      # http://localhost:5173 ; /api istekleri sunucuya yönlenir
```
Gerekenler: tarayıcıda [Freighter](https://www.freighter.app) cüzdanı, **Testnet** ağında ve
Friendbot ile fonlanmış hesap. Açık/koyu tema alttaki düğmeyle değişir.
