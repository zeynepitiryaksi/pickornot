# Sorgu ödeme akışı (v1)

Zincir verisi herkese açıktır. Bu yüzden numaranın HMAC anahtarı API'den kullanıcıya
verilmez; yalnızca sunucu hesaplar. Ödeme, anahtardan bağımsız bir `nonce`
ile emanete alınır. Bu nonce numaraya ve rastgele bir salt'a bağlıdır:

    nonce = hex(SHA256("pickornot:nonce:v1:" + E.164 + ":" + salt))

(salt = 32 rastgele bayt, 64 küçük harf hex; her işlem için yeni). Nonce zincirde görünür
ama salt görünmez; bu yüzden zinciri izleyen biri açık bir emaneti kendi numarasıyla
kullanamaz. Eskiden nonce numaradan bağımsızdı ve bu bir açıktı: emanet `Open` iken
başkasının ödemesini kendi numarası için harcamak mümkündü.

1. Kullanıcı numarayı arayüze yazar; arayüz 32 baytlık `salt` üretir ve `nonce`'u yukarıdaki formülle hesaplar.
2. Kullanıcı cüzdanıyla `query(payer, nonce)` çağırır: ücret sözleşmeye emanet
   edilir (anahtar bu işlemde YOK).
3. Arayüz sunucuya numara + **salt** gönderir (nonce gönderilmez, kabul de edilmez).
4. Sunucu numarayı normalleştirir, nonce'u kendisi hesaplar ve zincirde `get_query(nonce)` ile emanetin `Open` olduğunu doğrular
   (ödeme doğrulanmadan sonuç dönmez).
5. Sunucu HMAC anahtarını hesaplar ve `settle_query(nonce, key)` çağırır
   (v1: admin imzası).
   - Aktif kayıt varsa: ücret %80 etiketleyene, %20 platforma yazılır; kayıt döner.
   - Yoksa / aktif değilse: ücret kullanıcıya iade edilir (kayıt yoksa ücret yok).
6. Sunucu sonucu arayüze döner.

Garantiler (zincirde):
- Aynı nonce ikinci kez açılamaz; sonuçlanmış sorgu tekrar sonuçlanamaz.
- Emanet sonuçlanmadan kimse parayı alamaz.

Sunucu tarafı garantiler (testli: `server/test/binding.test.ts`, `server/test/nonce.test.ts`, `web/test/nonce.test.ts`):
- Aynı ödeme başka bir numarayla kullanılamaz (`402`, `settle_*` çağrılmaz); yanlış deneme asıl sahibin ödemesini harcamaz.
- Web ve sunucu aynı numara normalleştirmesini ve aynı hash biçimini kullanır; ortak vektör: `docs/test-vectors/nonce-v1.json`.
- Ağ hatasında yeniden deneme aynı salt'ı kullanır; ikinci ödeme yapılmaz.

Bilinen v1 sınırı (HMAC anahtarı zincirde görünür): sunucu `settle_query`, `settle_label` ve
`settle_challenge` işlemlerine anahtarı parametre olarak yazar; işlemler herkese açık olduğundan
bir numara bir kez sorgulandıktan/etiketlendikten sonra anahtarı zincirden okunabilir ve
herkese açık `get_label(key)` ile ücretsiz sorgulanabilir. Ücret duvarı yalnızca henüz kimsenin
sorgulamadığı numaraları korur. Anahtar numarayı açığa çıkarmaz, ama etiketini açığa çıkarır.
Çözüm sözleşme değişikliği gerektirir (ör. sunucu imzalı sonuç); v1 kapsamı dışında.

Bilinen v1 sınırı: sunucu (admin) doğru anahtarı kullanmak zorundadır; yanlış
anahtarla çözerse kullanıcı ücretini kaybedebilir. İleride ayrı bir
"operator" rolü ve kullanıcı tarafı doğrulama düşünülebilir.
