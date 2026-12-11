# Etiket ekleme akışı (v1)

## Neden böyle?
Zincirdeki veri herkese açıktır. Numaranın HMAC anahtarını etiketleyene verirsek,
o kişi sorgu ücreti ödemeden zincirden sonucu okuyabilir (ücret duvarı delinir).
Bu yüzden anahtar yalnızca sunucuda kalır; etiket ekleme de sorgu gibi emanetle yapılır.

## Akış
1. Etiketleyen numarayı ve kategoriyi seçer; arayüz rastgele 32 baytlık `nonce` üretir.
2. Etiketleyen cüzdanıyla `submit_label(tagger, nonce, category)` çağırır:
   depozito emanete kilitlenir. Zincirde numara ya da anahtar yoktur.
3. Arayüz sunucuya numarayı ve nonce'u gönderir (sonraki adım: `POST /api/tag`).
4. Sunucu emaneti doğrular, anahtarı hesaplar, admin olarak `settle_label(nonce, key)` çağırır:
   - Numara için kayıt yoksa: etiket yazılır, etiketleyen = başvuran, depozito kilitli kalır.
   - Numara zaten etiketliyse: depozito otomatik iade edilir.
5. Sonrası mevcut kurallarla aynıdır: sorgularda %80 kazanç, 7 gün itiraz penceresi,
   haksızsa depozito yanar (`DISPUTES.md`).

## Sözleşme fonksiyonları
| Fonksiyon | Kim | Ne yapar |
|---|---|---|
| `submit_label(tagger, nonce, category)` | etiketleyen | Depozitoyu emanete alır; nonce tek kullanımlıktır (`NonceUsed`) |
| `settle_label(nonce, key) -> bool` | admin (sunucu) | `true`: kayıt yazıldı; `false`: numara zaten etiketli, depozito iade |
| `get_tag(nonce)` | herkes | Başvuru kaydı (`Open`, `Applied`, `Refunded`) |

Hatalar: `TagNotFound` (16), `TagAlreadySettled` (17).

## Bilinen sınırlar
- **Varlık sızıntısı (kabul edilen v1 riski):** Biri bir numara için başvurup depozitosunun iade edilip edilmediğine bakarak numaranın zaten etiketli olduğunu öğrenebilir. Kategori (asıl değerli bilgi) sızmaz. Bunun maliyeti: ağ işlem ücreti ve depozitonun kısa süre kilitlenmesi; yani bir sorgudan ucuz değildir. `POST /api/tag` dakikada 5 istekle sınırlıdır.
- Aynı numarayı iki kişi aynı anda gönderirse sunucunun sonuçlandırma sırası belirler; ilk gelen kazanır, diğerine iade yapılır.
- Sunucu `settle_label` yapmazsa depozito emanette bekler. v1'de sunucu çalışırken bu olmaz; ileride zaman aşımıyla geri alma eklenebilir.
- `add_label` hâlâ vardır (anahtarı bilen biri doğrudan ekleyebilir); arayüz bunu kullanmaz.
