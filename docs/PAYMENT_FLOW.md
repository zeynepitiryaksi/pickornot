# Sorgu ödeme akışı (v1)

Zincir verisi herkese açıktır. Bu yüzden numaranın HMAC anahtarı kullanıcıya
asla verilmez; yalnızca sunucu bilir. Ödeme, anahtardan bağımsız bir `nonce`
ile emanete alınır.

1. Kullanıcı numarayı arayüze yazar, rastgele 32 baytlık bir `nonce` üretir.
2. Kullanıcı cüzdanıyla `query(payer, nonce)` çağırır: ücret sözleşmeye emanet
   edilir (anahtar bu işlemde YOK).
3. Arayüz sunucuya numara + nonce gönderir.
4. Sunucu zincirde `get_query(nonce)` ile emanetin `Open` olduğunu doğrular
   (ödeme doğrulanmadan sonuç dönmez).
5. Sunucu HMAC anahtarını hesaplar ve `settle_query(nonce, key)` çağırır
   (v1: admin imzası).
   - Aktif kayıt varsa: ücret %80 etiketleyene, %20 platforma yazılır; kayıt döner.
   - Yoksa / aktif değilse: ücret kullanıcıya iade edilir (kayıt yoksa ücret yok).
6. Sunucu sonucu arayüze döner.

Garantiler (zincirde):
- Aynı nonce ikinci kez açılamaz; sonuçlanmış sorgu tekrar sonuçlanamaz.
- Emanet sonuçlanmadan kimse parayı alamaz.

Bilinen v1 sınırı: sunucu (admin) doğru anahtarı kullanmak zorundadır; yanlış
anahtarla çözerse kullanıcı ücretini kaybedebilir. İleride ayrı bir
"operator" rolü ve kullanıcı tarafı doğrulama düşünülebilir.
