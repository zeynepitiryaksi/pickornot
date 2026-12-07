#![cfg(test)]

use super::*;
use soroban_sdk::{testutils::Address as _, Address, Env};

const DEPOSIT: i128 = 50_000_000; // 5 XLM (7 ondalık)
const FEE: i128 = 1_000_000; // 0.1 XLM

struct Setup<'a> {
    env: Env,
    client: PickOrNotClient<'a>,
    admin: Address,
    token: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    let admin = Address::generate(&env);
    let token = Address::generate(&env);
    Setup {
        env,
        client,
        admin,
        token,
    }
}

#[test]
fn version_returns_one() {
    let s = setup();
    assert_eq!(s.client.version(), 1);
}

#[test]
fn init_stores_admin_and_config() {
    let s = setup();
    s.client.init(&s.admin, &s.token, &DEPOSIT, &FEE);

    assert_eq!(s.client.admin(), s.admin);
    assert_eq!(
        s.client.config(),
        Config {
            token: s.token.clone(),
            deposit: DEPOSIT,
            query_fee: FEE,
        }
    );
}

#[test]
fn init_twice_fails() {
    let s = setup();
    s.client.init(&s.admin, &s.token, &DEPOSIT, &FEE);

    // Başka bir yönetici ile ikinci deneme de reddedilmeli.
    let other = Address::generate(&s.env);
    let res = s.client.try_init(&other, &s.token, &DEPOSIT, &FEE);
    assert_eq!(res, Err(Ok(Error::AlreadyInitialized)));
    assert_eq!(s.client.admin(), s.admin);
}

#[test]
fn init_rejects_non_positive_values() {
    let s = setup();

    let res = s.client.try_init(&s.admin, &s.token, &0, &FEE);
    assert_eq!(res, Err(Ok(Error::InvalidConfig)));

    let res = s.client.try_init(&s.admin, &s.token, &DEPOSIT, &-1);
    assert_eq!(res, Err(Ok(Error::InvalidConfig)));

    // Hatalı denemeler durum bırakmamalı: geçerli init hâlâ çalışır.
    s.client.init(&s.admin, &s.token, &DEPOSIT, &FEE);
}

#[test]
fn init_requires_admin_auth() {
    // mock_all_auths YOK: admin imzası olmadan init başarısız olmalı.
    let env = Env::default();
    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    let admin = Address::generate(&env);
    let token = Address::generate(&env);

    let res = client.try_init(&admin, &token, &DEPOSIT, &FEE);
    assert!(res.is_err());
}

#[test]
fn getters_fail_before_init() {
    let s = setup();
    assert_eq!(s.client.try_admin(), Err(Ok(Error::NotInitialized)));
    assert_eq!(s.client.try_config(), Err(Ok(Error::NotInitialized)));
}

#[test]
fn revenue_split_is_80_20() {
    let fee = FEE;
    let tagger = fee * TAGGER_SHARE_BPS as i128 / BPS_DENOMINATOR as i128;
    let platform = fee - tagger;
    assert_eq!(tagger, 800_000);
    assert_eq!(platform, 200_000);
}
