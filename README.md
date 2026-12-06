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

Stellar CLI 30+ gerekir (`stellar --version`).
```bash
rustup target add wasm32v1-none
cd contracts
stellar contract build
```
