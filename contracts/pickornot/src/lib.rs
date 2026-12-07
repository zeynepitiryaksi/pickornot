#![no_std]

mod error;
mod types;

use soroban_sdk::{contract, contractimpl, token, Address, Env};

pub use error::Error;
pub use types::{
    Category, Config, DataKey, Label, LabelStatus, PhoneKey, BPS_DENOMINATOR, TAGGER_SHARE_BPS,
};

/// Testnet'te ~5 sn/ledger: günde yaklaşık 17_280 ledger.
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 29 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;

/// PickOrNot: sorgu başı mikro ödemeli spam/dolandırıcı numara kaydı.
///
/// Adım 2: veri modeli + init. İş mantığı (add_label, query, claim,
/// challenge, resolve) sonraki adımlarda eklenecek.
#[contract]
pub struct PickOrNot;

#[contractimpl]
impl PickOrNot {
    /// Sözleşme şema sürümü. Dağıtımın doğru sürüm olduğunu doğrulamak için.
    pub fn version(_env: Env) -> u32 {
        1
    }

    /// Bir kez çağrılır. `admin` v1'de tek hakemdir ve kendi imzasını vermelidir.
    pub fn init(
        env: Env,
        admin: Address,
        token: Address,
        deposit: i128,
        query_fee: i128,
    ) -> Result<(), Error> {
        admin.require_auth();

        let storage = env.storage().instance();
        if storage.has(&DataKey::Admin) {
            return Err(Error::AlreadyInitialized);
        }
        if deposit <= 0 || query_fee <= 0 {
            return Err(Error::InvalidConfig);
        }

        storage.set(&DataKey::Admin, &admin);
        storage.set(
            &DataKey::Config,
            &Config {
                token,
                deposit,
                query_fee,
            },
        );
        Ok(())
    }

    /// Spam/dolandırıcı etiketi ekler ve depozitoyu sözleşmeye kilitler.
    ///
    /// `key`, sunucunun hesapladığı HMAC'tir; ham numara buraya gelmez.
    /// v1: numara başına tek kayıt; var olan bir anahtar yeniden etiketlenemez.
    pub fn add_label(
        env: Env,
        tagger: Address,
        key: PhoneKey,
        category: Category,
    ) -> Result<(), Error> {
        tagger.require_auth();

        let config = Self::config(env.clone())?;
        let label_key = DataKey::Label(key);
        let persistent = env.storage().persistent();
        if persistent.has(&label_key) {
            return Err(Error::AlreadyLabeled);
        }

        // Önce depozito çekilir; yetersiz bakiyede token işlemi hata verir
        // ve tüm çağrı geri alınır (kayıt yazılmaz).
        token::Client::new(&env, &config.token).transfer(
            &tagger,
            env.current_contract_address(),
            &config.deposit,
        );

        persistent.set(
            &label_key,
            &Label {
                tagger,
                category,
                deposit: config.deposit,
                created_at: env.ledger().timestamp(),
                status: LabelStatus::Active,
            },
        );
        persistent.extend_ttl(&label_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    /// Kaydı döndürür. Anahtar HMAC olduğu için, gizli anahtarı bilmeyen biri
    /// numaradan anahtar üretemez; ücret duvarı sunucudadır (sonraki adımlar).
    pub fn get_label(env: Env, key: PhoneKey) -> Option<Label> {
        env.storage().persistent().get(&DataKey::Label(key))
    }

    pub fn admin(env: Env) -> Result<Address, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(Error::NotInitialized)
    }

    pub fn config(env: Env) -> Result<Config, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::NotInitialized)
    }
}

#[cfg(test)]
mod test;
