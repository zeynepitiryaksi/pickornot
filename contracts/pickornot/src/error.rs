use soroban_sdk::contracterror;

/// Sözleşme hata kodları. Sayılar zincirde görünür; sırayı değiştirme.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// init iki kez çağrıldı.
    AlreadyInitialized = 1,
    /// init henüz çağrılmadı.
    NotInitialized = 2,
    /// Depozito veya sorgu ücreti sıfır/negatif.
    InvalidConfig = 3,
    /// Bu numara için zaten bir kayıt var (v1: numara başına tek etiket).
    AlreadyLabeled = 4,
    /// Bu nonce ile zaten bir sorgu açılmış (ödeme tekrar kullanılamaz).
    NonceUsed = 5,
    /// Böyle bir sorgu yok.
    QueryNotFound = 6,
    /// Sorgu zaten sonuçlandırılmış (ücret alındı veya iade edildi).
    QueryAlreadySettled = 7,
    /// Çekilecek kazanç yok.
    NothingToClaim = 8,
}
