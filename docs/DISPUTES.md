# İtiraz ve depozito kuralları (v1)

- **İtiraz süresi:** etiket eklendikten sonra 7 gün (`CHALLENGE_WINDOW_SECS`).
- **İtiraz:** `challenge(challenger, key)`. İtiraz eden, etiketleyenle aynı miktarda
  depozito kilitler. Kendi etiketine itiraz edilemez. Etiket `Challenged` olur;
  sorgularda dönmez, sorgu ücreti iade edilir.
- **Karar:** `resolve(key, label_is_unfair)` (v1: yalnızca admin).
  - Haksız etiket: etiket `Removed`; etiketleyenin depozitosu yanar, yarısı itiraz
    edene, yarısı platforma yazılır; itiraz edenin depozitosu iade edilir.
  - Haklı etiket: etiket `Active` kalır; itiraz edenin depozitosu platforma gider.
- **Depozito iadesi:** süre dolunca, itirazda olmayan etiket için etiketleyen
  `release_deposit(key)` ile depozitosunu geri alır.
- Ödüller ve iadeler kazanç olarak yazılır; `claim` / `withdraw_platform` ile çekilir.

## Varsayımlar ve bilinen sınırlar
- "Yanan" para gerçekten yakılmaz; yarı itiraz edene, yarı platforma gider.
- Kaldırılan (`Removed`) bir numara v1'de tekrar etiketlenemez.
- Depozito iade edildikten sonra etiket aktif kalır ama artık depozito yoktur.
- Hakem tek yönetici hesabıdır; merkezi bir güven noktasıdır.

## Depozito iadesi (anahtarsız)

`release_deposit(key)` numara anahtarını (HMAC) ister; bu anahtar tarayıcıya verilemez.
Bu yüzden sözleşme her etiketleyenin etiket anahtarlarını kendi içinde tutar
(`TaggerLabels(adres)`; hem `add_label` hem `settle_label` ekler) ve iki fonksiyon sunar:

- `deposits(tagger)` → `{ releasable, locked, next_unlock }` (herkese açık okuma).
  Active ve 7 günlük itiraz süresi dolmuş: `releasable`. Süresi dolmamış veya itirazdaki: `locked`.
- `release_all(tagger)` → tagger imzalar; süresi dolmuş, itirazsız tüm depozitolar tek transferle iade edilir.
  İade edilecek bir şey yoksa `DepositNotReleasable (#14)`.

Itirazdaki ve haksız bulunup yakılan (Removed) etiketlerin depozitosu iade edilmez.
Web: Earnings sekmesindeki "Your deposits" kartı.

## İtiraz akışı (anahtarsız)

`challenge(challenger, key)` de anahtar ister. Tarayıcıdan şu yol kullanılır (etiket eklemeyle aynı model):

1. İtiraz eden `submit_challenge(challenger, nonce)` çağırır: teminat (depozito kadar) emanete kilitlenir. Numara yok;
   `nonce = SHA256("pickornot:nonce:v1:" + E.164 + ":" + salt)` (salt'ı yalnızca itiraz eden ve sunucu bilir).
2. Web `POST /api/challenge {phone, salt}` gönderir. Sunucu nonce'u kendisi türetir, teminatı zincirden doğrular, HMAC anahtarını üretir, admin olarak `settle_challenge(nonce, key)` çağırır:
   - Etiket aktif, itiraz eden etiketleyen değil, süre dolmamış: etiket `Challenged` olur → `{status:"challenged"}`.
   - Aksi halde (etiket yok / aktif değil / kendi etiketi / süre doldu): teminat iade → `{status:"not_challengeable", refunded:true}`.
3. Hakem kararı HTTP'ye AÇIK DEĞİL; yönetici kendi bilgisayarında çalıştırır:
   `cd server && npm run resolve -- "+905550001111" unfair|fair`
   (`unfair`: etiket kaldırılır, etiketleyenin depozitosu yanar: yarısı itiraz edene, yarısı platforma; itiraz teminatı iade. `fair`: etiket kalır, teminat platforma gider.)
   Ödemeler kazanç olarak yazılır; Earnings sekmesinden çekilir.

## Demo için kısa itiraz süresi
`init_with_window(admin, token, deposit, query_fee, window_secs)` yalnızca demo/test dağıtımı içindir;
normal dağıtım `init` ile 7 gün kullanır. Web'deki "7 days" yazısı sabittir; kısa süreli demoda bunu sözlü belirt.
