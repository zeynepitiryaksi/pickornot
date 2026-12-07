#![no_std]

mod error;
mod types;

use soroban_sdk::{contract, contractimpl, Address, Env};

pub use error::Error;
pub use types::{
    Category, Config, DataKey, Label, LabelStatus, PhoneKey, BPS_DENOMINATOR, TAGGER_SHARE_BPS,
};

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
