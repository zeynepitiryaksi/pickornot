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
