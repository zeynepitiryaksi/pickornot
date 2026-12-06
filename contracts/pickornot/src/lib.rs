#![no_std]

use soroban_sdk::{contract, contractimpl, Env};

/// PickOrNot: sorgu başı mikro ödemeli spam/dolandırıcı numara kaydı.
///
/// Adım 1: iskelet. İş mantığı (add_label, query, claim, challenge, resolve)
/// sonraki adımlarda eklenecek.
#[contract]
pub struct PickOrNot;

#[contractimpl]
impl PickOrNot {
    /// Sözleşme şema sürümü. Dağıtımın doğru sürüm olduğunu doğrulamak için.
    pub fn version(_env: Env) -> u32 {
        1
    }
}

#[cfg(test)]
mod test;
