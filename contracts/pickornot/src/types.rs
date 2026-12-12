use soroban_sdk::{contracttype, Address, BytesN};

/// Gelir paylaşımı (baz puan, 10_000 = %100).
/// Sorgu ücretinin %80'i etiketleyene, kalan %20'si platforma gider.
pub const TAGGER_SHARE_BPS: u32 = 8_000;
pub const BPS_DENOMINATOR: u32 = 10_000;

/// İtiraz süresi: etiket eklendikten sonra 7 gün. Bu sürede itiraz edilebilir;
/// süre dolunca (ve itiraz yoksa) etiketleyen depozitosunu geri çekebilir.
pub const CHALLENGE_WINDOW_SECS: u64 = 7 * 24 * 60 * 60;

/// Numaranın zincirdeki kimliği: sunucunun hesapladığı HMAC-SHA256 (32 bayt).
/// Ham numara veya düz hash ASLA zincire yazılmaz.
pub type PhoneKey = BytesN<32>;

/// Etiket türü. Yalnızca spam/dolandırıcı; şahıs etiketlenmez.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Category {
    Spam,
    Scam,
}

/// Etiketin yaşam döngüsü.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum LabelStatus {
    /// Geçerli; sorgularda döner, etiketleyen kazanır.
    Active,
    /// İtiraz edildi; hakem kararı bekleniyor.
    Challenged,
    /// Haksız bulundu; depozito yandı, sorgularda dönmez.
    Removed,
}

/// Bir numara için kayıt (v1: numara başına tek etiket).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Label {
    pub tagger: Address,
    pub category: Category,
    /// Kilitlenen depozito miktarı (token'ın en küçük birimi).
    pub deposit: i128,
    /// Ledger zaman damgası (saniye).
    pub created_at: u64,
    pub status: LabelStatus,
}

/// Sözleşme ayarları; init'te bir kez yazılır.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Ödeme token'ı (Testnet'te XLM'nin Stellar Asset Contract adresi).
    pub token: Address,
    /// Etiketleyenin kilitlediği depozito.
    pub deposit: i128,
    /// Sorgu başı ücret.
    pub query_fee: i128,
    /// İtiraz süresi (sn). Normal dağıtımda `CHALLENGE_WINDOW_SECS` (7 gün);
    /// yalnızca demo/test dağıtımı `init_with_window` ile kısaltır.
    pub challenge_window_secs: u64,
}

/// İtiraz başvurusu (emanet): itiraz edenin teminatı kilitlidir, numara anahtarı yoktur.
/// Sunucu `settle_challenge` ile anahtarı bilerek sonuçlandırır.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChallengeSubmission {
    pub challenger: Address,
    pub deposit: i128,
    pub status: TagStatus,
}

/// Sorgu emanetinin durumu.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum QueryStatus {
    /// Ücret emanette; sunucu sonuçlandırmayı bekliyor.
    Open,
    /// Kayıt bulundu; ücret 80/20 dağıtıldı.
    Charged,
    /// Kayıt yok (veya aktif değil); ücret iade edildi.
    Refunded,
}

/// Bir sorgunun ödeme kaydı. Nonce tekrar kullanılamaz.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct QueryRecord {
    pub payer: Address,
    /// Emanete alınan ücret (o anki query_fee).
    pub amount: i128,
    pub status: QueryStatus,
}

/// Etiket başvurusunun durumu.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum TagStatus {
    /// Depozito emanette; sunucu anahtarla kaydı yazmayı bekliyor.
    Open,
    /// Kayıt yazıldı; depozito etiketin depozitosu oldu.
    Applied,
    /// Numara zaten etiketliydi; depozito iade edildi.
    Refunded,
}

/// Bir etiket başvurusu. Numara/anahtar BURADA YOK: yalnızca sunucu bilir.
/// Nonce tekrar kullanılamaz.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TagRecord {
    pub tagger: Address,
    pub category: Category,
    /// Emanete alınan depozito (o anki config.deposit).
    pub deposit: i128,
    pub status: TagStatus,
}

/// Açık bir itirazın kaydı. İtiraz eden, etiketleyenle aynı miktarda depozito yatırır.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChallengeRecord {
    pub challenger: Address,
    pub deposit: i128,
}

/// Depolama anahtarları.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Hakem/yönetici hesabı (instance).
    Admin,
    /// Ayarlar (instance).
    Config,
    /// Numara kaydı (persistent).
    Label(PhoneKey),
    /// Etiketleyenin çekilmemiş kazancı (persistent).
    Earnings(Address),
    /// Sorgu emaneti, kullanıcının seçtiği 32 baytlık nonce ile (persistent).
    Query(BytesN<32>),
    /// Platformun çekilmemiş payı (persistent).
    PlatformEarnings,
    /// Açık itiraz, numara anahtarıyla (persistent).
    Challenge(PhoneKey),
    /// Etiket başvurusu, etiketleyenin seçtiği 32 baytlık nonce ile (persistent).
    Tag(BytesN<32>),
    /// Etiketleyenin yazılmış etiket anahtarları (persistent, Vec<PhoneKey>).
    /// Depozito iadesini anahtarı tarayıcıya vermeden yapabilmek için tutulur.
    TaggerLabels(Address),
    /// İtiraz başvurusu, itiraz edenin seçtiği 32 baytlık nonce ile (persistent).
    ChallengeSub(BytesN<32>),
}

/// Etiketleyenin depozito özeti (`deposits` döndürür). Tutarlar stroop cinsindendir.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DepositSummary {
    /// Şimdi geri alınabilir toplam.
    pub releasable: i128,
    /// İtiraz süresi dolmadığı için veya itirazda olduğu için kilitli toplam.
    pub locked: i128,
    /// Kilitlilerden en erken açılacak zaman (unix sn); yoksa 0.
    pub next_unlock: u64,
}
