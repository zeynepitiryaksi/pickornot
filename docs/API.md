# Sunucu API'si (v1)

Yerel geliştirme: `cd server && npm start` -> `http://127.0.0.1:8787`
(yalnızca yerel makineye bağlanır; arayüz `WEB_ORIGIN` ile CORS izni alır).

## Akış (arayüz açısından)
1. `GET /api/config` ile sözleşme adresini ve ağ bilgisini al.
2. Kullanıcı numarayı yazar; arayüz rastgele 32 baytlık (64 hex) bir `nonce` üretir.
3. Kullanıcı cüzdanıyla sözleşmede `query(payer, nonce)` çağırır (ücret emanete kilitlenir).
4. Arayüz `POST /api/lookup` ile numarayı ve nonce'u sunucuya gönderir.
5. Sunucu emaneti doğrular, anahtarla çözer, sonucu döner (ayrıntı: `PAYMENT_FLOW.md`).

## Uç noktalar
| Yöntem | Adres | Açıklama |
|---|---|---|
| GET | `/health` | `{ "ok": true }` |
| GET | `/api/config` | Ağ, sözleşme adresi, RPC adresi, ağ parolası (gizli bilgi yok) |
| POST | `/api/lookup` | Gövde: `{ "phone": "+90...", "nonce": "<64 hex>" }` |
| POST | `/api/tag` | Gövde: `{ "phone": "+90...", "nonce": "<64 hex>" }` (depozito `submit_label` ile emanete yatırılmış olmalı) |

### `POST /api/lookup` yanıtları
| Kod | Gövde | Anlamı |
|---|---|---|
| 200 | `{ "status": "found", "category": "Spam"\|"Scam", "labeledAt": <saniye> }` | Kayıt var; ücret %80/%20 dağıtıldı |
| 200 | `{ "status": "not_found", "refunded": true }` | Kayıt yok; ücret iade edildi |
| 400 | `invalid_phone` / `invalid_nonce` / `invalid_request` | Girdi geçersiz (fazladan alan da reddedilir) |
| 402 | `payment_not_found` | Bu nonce için emanet yok; ödeme yapılmamış |
| 409 | `payment_already_used` | Ödeme zaten kullanılmış ya da şu an işleniyor |
| 413 | `payload_too_large` | Gövde 1 KB'tan büyük |
| 429 | `rate_limited` | Sınır aşıldı (lookup: dakikada 10, genel: dakikada 60, IP başına) |
| 502 | `chain_error` | Zincir işlemi tamamlanamadı |

### `POST /api/tag` yanıtları
Önce cüzdanla sözleşmede `submit_label(tagger, nonce, category)` çağrılır (depozito emanete kilitlenir),
sonra aynı nonce ile bu uç nokta çağrılır. Kategori gövdede YOKTUR: zincirdeki başvurudan okunur.

| Kod | Gövde | Anlamı |
|---|---|---|
| 200 | `{ "status": "added" }` | Etiket yazıldı; depozito etiketin depozitosu oldu |
| 200 | `{ "status": "already_labeled", "refunded": true }` | Numara zaten etiketliydi; depozito iade edildi |
| 400 | `invalid_phone` / `invalid_nonce` / `invalid_request` | Girdi geçersiz (fazladan alan da reddedilir) |
| 402 | `payment_not_found` | Bu nonce için depozito emanette yok |
| 409 | `payment_already_used` | Başvuru zaten sonuçlanmış ya da şu an işleniyor |
| 429 | `rate_limited` | Sınır: dakikada 5, IP başına |
| 502 | `chain_error` | Zincir işlemi tamamlanamadı |

## Gizlilik
- Numara sunucuya düz metin gelir (HMAC'i sunucu hesaplar); **saklanmaz ve loglanmaz**.
  Loglarda yalnızca yöntem ve adres bulunur: gövde, IP ve başlık yazılmaz.
- Yanıtlarda etiketleyenin cüzdan adresi yoktur.
- Tek istekte tek numara; toplu sorgu ya da rehber yükleme yoktur.

## Bilinen v1 sınırı
Sunucu `settle_query` işlemini ağa gönderdikten sonra yanıt beklerken zaman aşımı
olursa (`502`), işlem aslında sonuçlanmış olabilir: ücret düşer ama kullanıcı sonucu
göremez, aynı nonce ile tekrar denemek `409` verir. Sonraki adımda, işlem hash'inden
sonucun kurtarılması eklenecek.

## POST /api/challenge
Gövde: `{ "phone": "+905550001111", "nonce": "<64 hex>" }` (itiraz teminatı `submit_challenge` ile önceden kilitlenmiş olmalı).
- 200 `{ "status": "challenged" }`: etiket itirazda; teminat hakem kararını bekliyor.
- 200 `{ "status": "not_challengeable", "refunded": true }`: geçerli itiraz yok; teminat iade edildi.
- 402 `payment_not_found`, 409 `payment_already_used`, 400 geçersiz girdi, 429 hız sınırı, 502 `chain_error`.
Hakem kararı (`resolve`) HTTP'de YOK; yalnızca `npm run resolve` script'i.
