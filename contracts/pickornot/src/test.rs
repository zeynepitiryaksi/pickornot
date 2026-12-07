#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, Address, BytesN, Env,
};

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

// ---------------------------------------------------------------------
// add_label: gerçek bir token (Stellar Asset Contract) ile
// ---------------------------------------------------------------------

struct Funded<'a> {
    env: Env,
    client: PickOrNotClient<'a>,
    token: token::Client<'a>,
    tagger: Address,
}

/// Başlatılmış sözleşme + gerçek token + bakiyesi olan bir etiketleyen.
fn funded<'a>() -> Funded<'a> {
    let env = Env::default();
    env.mock_all_auths();

    let token_admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin);
    let token_addr = sac.address();
    let tagger = Address::generate(&env);
    token::StellarAssetClient::new(&env, &token_addr).mint(&tagger, &(DEPOSIT * 3));

    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    client.init(&Address::generate(&env), &token_addr, &DEPOSIT, &FEE);

    let token = token::Client::new(&env, &token_addr);
    Funded {
        env,
        client,
        token,
        tagger,
    }
}

fn key(env: &Env, byte: u8) -> PhoneKey {
    BytesN::from_array(env, &[byte; 32])
}

#[test]
fn add_label_locks_deposit_and_stores_label() {
    let f = funded();
    f.env.ledger().set_timestamp(1_700_000_000);
    let k = key(&f.env, 1);

    f.client.add_label(&f.tagger, &k, &Category::Scam);

    assert_eq!(f.token.balance(&f.tagger), DEPOSIT * 2);
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT);
    assert_eq!(
        f.client.get_label(&k),
        Some(Label {
            tagger: f.tagger.clone(),
            category: Category::Scam,
            deposit: DEPOSIT,
            created_at: 1_700_000_000,
            status: LabelStatus::Active,
        })
    );
}

#[test]
fn get_label_returns_none_for_unknown_key() {
    let f = funded();
    assert_eq!(f.client.get_label(&key(&f.env, 9)), None);
}

#[test]
fn add_label_rejects_existing_key_even_from_another_tagger() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Spam);

    let other = Address::generate(&f.env);
    token::StellarAssetClient::new(&f.env, &f.token.address).mint(&other, &DEPOSIT);

    let res = f.client.try_add_label(&other, &k, &Category::Scam);
    assert_eq!(res, Err(Ok(Error::AlreadyLabeled)));

    // İkinci denemede para çekilmedi, kayıt değişmedi.
    assert_eq!(f.token.balance(&other), DEPOSIT);
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT);
    assert_eq!(f.client.get_label(&k).unwrap().tagger, f.tagger);
}

#[test]
fn add_label_fails_without_funds_and_writes_nothing() {
    let f = funded();
    let broke = Address::generate(&f.env); // bakiyesi yok
    let k = key(&f.env, 2);

    let res = f.client.try_add_label(&broke, &k, &Category::Spam);
    assert!(res.is_err());
    assert_eq!(f.client.get_label(&k), None);
    assert_eq!(f.token.balance(&f.client.address), 0);
}

#[test]
fn add_label_requires_tagger_auth() {
    let f = funded();
    f.client
        .add_label(&f.tagger, &key(&f.env, 3), &Category::Spam);

    // Çağrı için kaydedilen ilk yetkilendirme etiketleyene ait olmalı.
    let auths = f.env.auths();
    assert_eq!(auths[0].0, f.tagger);
}

#[test]
fn add_label_fails_before_init() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    let tagger = Address::generate(&env);

    let res = client.try_add_label(&tagger, &key(&env, 1), &Category::Spam);
    assert_eq!(res, Err(Ok(Error::NotInitialized)));
}
