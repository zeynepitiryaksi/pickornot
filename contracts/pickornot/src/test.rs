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
            challenge_window_secs: CHALLENGE_WINDOW_SECS,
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
    admin: Address,
    tagger: Address,
    payer: Address,
    challenger: Address,
}

/// Başlatılmış sözleşme + gerçek token + bakiyesi olan bir etiketleyen.
fn funded<'a>() -> Funded<'a> {
    let env = Env::default();
    env.mock_all_auths();

    let token_admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(token_admin);
    let token_addr = sac.address();
    let tagger = Address::generate(&env);
    let payer = Address::generate(&env);
    let sac_client = token::StellarAssetClient::new(&env, &token_addr);
    sac_client.mint(&tagger, &(DEPOSIT * 3));
    sac_client.mint(&payer, &(FEE * 5));
    let challenger = Address::generate(&env);
    sac_client.mint(&challenger, &(DEPOSIT * 3));

    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    let admin = Address::generate(&env);
    client.init(&admin, &token_addr, &DEPOSIT, &FEE);

    let token = token::Client::new(&env, &token_addr);
    Funded {
        env,
        client,
        token,
        admin,
        tagger,
        payer,
        challenger,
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

// ---------------------------------------------------------------------
// query (emanet) + settle_query (80/20 veya iade)
// ---------------------------------------------------------------------

fn nonce(env: &Env, byte: u8) -> BytesN<32> {
    BytesN::from_array(env, &[byte; 32])
}

#[test]
fn query_escrows_fee_without_paying_anyone() {
    let f = funded();
    let n = nonce(&f.env, 7);

    f.client.query(&f.payer, &n);

    assert_eq!(f.token.balance(&f.payer), FEE * 4);
    assert_eq!(f.token.balance(&f.client.address), FEE);
    assert_eq!(
        f.client.get_query(&n),
        Some(QueryRecord {
            payer: f.payer.clone(),
            amount: FEE,
            status: QueryStatus::Open,
        })
    );
    assert_eq!(f.client.platform_earnings(), 0);
}

#[test]
fn query_rejects_reused_nonce_without_charging() {
    let f = funded();
    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);

    let res = f.client.try_query(&f.payer, &n);
    assert_eq!(res, Err(Ok(Error::NonceUsed)));
    assert_eq!(f.token.balance(&f.payer), FEE * 4); // ikinci kez çekilmedi
}

#[test]
fn query_fails_before_init() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    let payer = Address::generate(&env);

    let res = client.try_query(&payer, &nonce(&env, 1));
    assert_eq!(res, Err(Ok(Error::NotInitialized)));
}

#[test]
fn query_requires_payer_auth() {
    let f = funded();
    f.client.query(&f.payer, &nonce(&f.env, 1));
    assert_eq!(f.env.auths()[0].0, f.payer);
}

#[test]
fn settle_with_active_label_splits_80_20_and_returns_label() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Scam);
    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);

    let result = f.client.settle_query(&n, &k);

    assert_eq!(result.unwrap().tagger, f.tagger);
    assert_eq!(f.client.earnings(&f.tagger), 800_000);
    assert_eq!(f.client.platform_earnings(), 200_000);
    assert_eq!(f.client.get_query(&n).unwrap().status, QueryStatus::Charged);
    // Para hâlâ sözleşmede (depozito + ücret); henüz kimse çekmedi.
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT + FEE);
    assert_eq!(f.token.balance(&f.payer), FEE * 4);
}

#[test]
fn settle_without_label_refunds_and_charges_nothing() {
    let f = funded();
    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);

    let result = f.client.settle_query(&n, &key(&f.env, 99));

    assert_eq!(result, None);
    assert_eq!(f.token.balance(&f.payer), FEE * 5); // tam iade
    assert_eq!(f.token.balance(&f.client.address), 0);
    assert_eq!(f.client.platform_earnings(), 0);
    assert_eq!(
        f.client.get_query(&n).unwrap().status,
        QueryStatus::Refunded
    );
}

#[test]
fn settle_does_not_return_non_active_label_and_refunds() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Spam);

    // İtiraz fonksiyonu henüz yok: durumu doğrudan depolamada Challenged yap.
    f.env.as_contract(&f.client.address, || {
        let mut l: Label = f
            .env
            .storage()
            .persistent()
            .get(&DataKey::Label(k.clone()))
            .unwrap();
        l.status = LabelStatus::Challenged;
        f.env
            .storage()
            .persistent()
            .set(&DataKey::Label(k.clone()), &l);
    });

    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);
    assert_eq!(f.client.settle_query(&n, &k), None);
    assert_eq!(f.token.balance(&f.payer), FEE * 5);
    assert_eq!(f.client.earnings(&f.tagger), 0);
}

#[test]
fn settle_twice_fails_and_does_not_double_credit() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Scam);
    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);
    f.client.settle_query(&n, &k);

    let res = f.client.try_settle_query(&n, &k);
    assert_eq!(res, Err(Ok(Error::QueryAlreadySettled)));
    assert_eq!(f.client.earnings(&f.tagger), 800_000);
    assert_eq!(f.client.platform_earnings(), 200_000);
}

#[test]
fn settled_nonce_cannot_be_reused_for_a_new_query() {
    let f = funded();
    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);
    f.client.settle_query(&n, &key(&f.env, 99)); // iade

    let res = f.client.try_query(&f.payer, &n);
    assert_eq!(res, Err(Ok(Error::NonceUsed)));
}

#[test]
fn settle_unknown_nonce_fails() {
    let f = funded();
    let res = f
        .client
        .try_settle_query(&nonce(&f.env, 1), &key(&f.env, 1));
    assert_eq!(res, Err(Ok(Error::QueryNotFound)));
}

#[test]
fn settle_requires_admin_auth() {
    let f = funded();
    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);
    f.client.settle_query(&n, &key(&f.env, 99));
    assert_eq!(f.env.auths()[0].0, f.admin);
}

#[test]
fn split_fee_always_conserves_total() {
    for amount in [1_i128, 2, 3, 7, 999, 1_000_000, 1_234_567] {
        let (tagger, platform) = split_fee(amount);
        assert_eq!(tagger + platform, amount, "amount={amount}");
        assert!(platform >= 0 && tagger >= 0);
    }
    assert_eq!(split_fee(1_000_000), (800_000, 200_000));
    assert_eq!(split_fee(3), (2, 1)); // yuvarlama artığı platforma
}

// ---------------------------------------------------------------------
// claim + withdraw_platform
// ---------------------------------------------------------------------

/// Etiket + bir sorgu açıp sonuçlandırır (ücret etiketleyene/platforma yazılır).
fn charged_query(f: &Funded, k: &PhoneKey, n: u8) {
    let nn = nonce(&f.env, n);
    f.client.query(&f.payer, &nn);
    f.client.settle_query(&nn, k);
}

#[test]
fn claim_pays_tagger_and_resets_earnings() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Scam);
    charged_query(&f, &k, 7);
    let before = f.token.balance(&f.tagger);

    let paid = f.client.claim(&f.tagger);

    assert_eq!(paid, 800_000);
    assert_eq!(f.token.balance(&f.tagger), before + 800_000);
    assert_eq!(f.client.earnings(&f.tagger), 0);
    // Depozito + platform payı hâlâ sözleşmede.
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT + 200_000);
}

#[test]
fn claim_twice_fails_second_time() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Scam);
    charged_query(&f, &k, 7);
    f.client.claim(&f.tagger);

    let res = f.client.try_claim(&f.tagger);
    assert_eq!(res, Err(Ok(Error::NothingToClaim)));
}

#[test]
fn claim_with_no_earnings_fails_and_moves_nothing() {
    let f = funded();
    let before = f.token.balance(&f.tagger);

    let res = f.client.try_claim(&f.tagger);
    assert_eq!(res, Err(Ok(Error::NothingToClaim)));
    assert_eq!(f.token.balance(&f.tagger), before);
}

#[test]
fn claim_accumulates_across_queries() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Spam);
    charged_query(&f, &k, 1);
    charged_query(&f, &k, 2);
    assert_eq!(f.client.earnings(&f.tagger), 1_600_000);

    assert_eq!(f.client.claim(&f.tagger), 1_600_000);
}

#[test]
fn claim_cannot_take_someone_elses_earnings() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Spam);
    charged_query(&f, &k, 7);

    let thief = Address::generate(&f.env);
    let res = f.client.try_claim(&thief);
    assert_eq!(res, Err(Ok(Error::NothingToClaim)));
    assert_eq!(f.client.earnings(&f.tagger), 800_000);
}

#[test]
fn claim_requires_tagger_auth() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Spam);
    charged_query(&f, &k, 7);

    f.client.claim(&f.tagger);
    assert_eq!(f.env.auths()[0].0, f.tagger);
}

#[test]
fn withdraw_platform_pays_destination_and_resets() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Scam);
    charged_query(&f, &k, 7);
    let dest = Address::generate(&f.env);

    let paid = f.client.withdraw_platform(&dest);
    // Yetki, çağrının hemen ardından okunmalı (sonraki çağrı listeyi sıfırlar).
    assert_eq!(f.env.auths()[0].0, f.admin);

    assert_eq!(paid, 200_000);
    assert_eq!(f.token.balance(&dest), 200_000);
    assert_eq!(f.client.platform_earnings(), 0);

    let res = f.client.try_withdraw_platform(&dest);
    assert_eq!(res, Err(Ok(Error::NothingToClaim)));
}

#[test]
fn contract_keeps_exactly_the_deposit_after_all_payouts() {
    let f = funded();
    let k = key(&f.env, 1);
    f.client.add_label(&f.tagger, &k, &Category::Scam);
    charged_query(&f, &k, 7);

    f.client.claim(&f.tagger);
    f.client.withdraw_platform(&Address::generate(&f.env));

    // Ücretin tamamı dağıtıldı; kalan para yalnızca kilitli depozito.
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT);
}

// ---------------------------------------------------------------------
// challenge / resolve / release_deposit
// ---------------------------------------------------------------------

/// Etiketli (Active) bir numara hazırlar.
fn labeled(f: &Funded, byte: u8) -> PhoneKey {
    let k = key(&f.env, byte);
    f.client.add_label(&f.tagger, &k, &Category::Scam);
    k
}

#[test]
fn challenge_locks_deposit_and_marks_challenged() {
    let f = funded();
    let k = labeled(&f, 1);

    f.client.challenge(&f.challenger, &k);

    assert_eq!(f.env.auths()[0].0, f.challenger);
    assert_eq!(f.token.balance(&f.challenger), DEPOSIT * 2);
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT * 2);
    assert_eq!(
        f.client.get_label(&k).unwrap().status,
        LabelStatus::Challenged
    );
    assert_eq!(
        f.client.get_challenge(&k),
        Some(ChallengeRecord {
            challenger: f.challenger.clone(),
            deposit: DEPOSIT,
        })
    );
}

#[test]
fn challenge_unknown_label_fails() {
    let f = funded();
    let res = f.client.try_challenge(&f.challenger, &key(&f.env, 9));
    assert_eq!(res, Err(Ok(Error::LabelNotFound)));
}

#[test]
fn challenge_twice_fails() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);

    let res = f.client.try_challenge(&f.challenger, &k);
    assert_eq!(res, Err(Ok(Error::NotChallengeable)));
    assert_eq!(f.token.balance(&f.challenger), DEPOSIT * 2); // ikinci kez çekilmedi
}

#[test]
fn challenge_own_label_fails() {
    let f = funded();
    let k = labeled(&f, 1);
    let res = f.client.try_challenge(&f.tagger, &k);
    assert_eq!(res, Err(Ok(Error::SelfChallenge)));
}

#[test]
fn challenge_after_window_fails() {
    let f = funded();
    let k = labeled(&f, 1); // created_at = 0
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);

    let res = f.client.try_challenge(&f.challenger, &k);
    assert_eq!(res, Err(Ok(Error::ChallengeWindowClosed)));
}

#[test]
fn challenge_last_second_of_window_works() {
    let f = funded();
    let k = labeled(&f, 1);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS - 1);
    f.client.challenge(&f.challenger, &k);
    assert_eq!(
        f.client.get_label(&k).unwrap().status,
        LabelStatus::Challenged
    );
}

#[test]
fn challenge_without_funds_fails_and_label_stays_active() {
    let f = funded();
    let k = labeled(&f, 1);
    let broke = Address::generate(&f.env);

    assert!(f.client.try_challenge(&broke, &k).is_err());
    assert_eq!(f.client.get_label(&k).unwrap().status, LabelStatus::Active);
    assert_eq!(f.client.get_challenge(&k), None);
}

#[test]
fn resolve_unfair_removes_label_and_pays_out() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);

    f.client.resolve(&k, &true);
    assert_eq!(f.env.auths()[0].0, f.admin);

    let label = f.client.get_label(&k).unwrap();
    assert_eq!(label.status, LabelStatus::Removed);
    assert_eq!(label.deposit, 0);
    // İtiraz eden: kendi depozitosu + yanan depozitonun yarısı.
    assert_eq!(f.client.earnings(&f.challenger), DEPOSIT + DEPOSIT / 2);
    assert_eq!(f.client.platform_earnings(), DEPOSIT - DEPOSIT / 2);
    assert_eq!(f.client.get_challenge(&k), None);
}

#[test]
fn resolve_unfair_then_everything_can_be_paid_out_to_zero() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);
    f.client.resolve(&k, &true);

    let before = f.token.balance(&f.challenger);
    let reward = f.client.claim(&f.challenger);
    assert_eq!(reward, DEPOSIT + DEPOSIT / 2);
    assert_eq!(f.token.balance(&f.challenger), before + reward);
    f.client.withdraw_platform(&Address::generate(&f.env));

    // Para korunumu: sözleşmede hiçbir şey kalmadı.
    assert_eq!(f.token.balance(&f.client.address), 0);
}

#[test]
fn removed_label_is_not_returned_by_query_and_refunds() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);
    f.client.resolve(&k, &true);

    let n = nonce(&f.env, 7);
    f.client.query(&f.payer, &n);
    assert_eq!(f.client.settle_query(&n, &k), None);
    assert_eq!(f.token.balance(&f.payer), FEE * 5);
}

#[test]
fn resolve_fair_keeps_label_and_challenger_deposit_goes_to_platform() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);

    f.client.resolve(&k, &false);

    let label = f.client.get_label(&k).unwrap();
    assert_eq!(label.status, LabelStatus::Active);
    assert_eq!(label.deposit, DEPOSIT); // etiketleyenin depozitosu dokunulmadı
    assert_eq!(f.client.platform_earnings(), DEPOSIT);
    assert_eq!(f.client.earnings(&f.challenger), 0);
    assert_eq!(f.client.get_challenge(&k), None);
}

#[test]
fn resolve_requires_a_challenged_label() {
    let f = funded();
    let k = labeled(&f, 1);

    assert_eq!(
        f.client.try_resolve(&k, &true),
        Err(Ok(Error::NotChallenged))
    );
    assert_eq!(
        f.client.try_resolve(&key(&f.env, 9), &true),
        Err(Ok(Error::LabelNotFound))
    );
}

#[test]
fn resolve_cannot_run_twice() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);
    f.client.resolve(&k, &true);

    assert_eq!(
        f.client.try_resolve(&k, &true),
        Err(Ok(Error::NotChallenged))
    );
    assert_eq!(f.client.earnings(&f.challenger), DEPOSIT + DEPOSIT / 2);
}

#[test]
fn release_deposit_before_window_fails() {
    let f = funded();
    let k = labeled(&f, 1);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS - 1);

    let res = f.client.try_release_deposit(&k);
    assert_eq!(res, Err(Ok(Error::ChallengeWindowOpen)));
}

#[test]
fn release_deposit_after_window_pays_tagger_once() {
    let f = funded();
    let k = labeled(&f, 1);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);
    let before = f.token.balance(&f.tagger);

    let paid = f.client.release_deposit(&k);
    assert_eq!(f.env.auths()[0].0, f.tagger);

    assert_eq!(paid, DEPOSIT);
    assert_eq!(f.token.balance(&f.tagger), before + DEPOSIT);
    assert_eq!(f.client.get_label(&k).unwrap().deposit, 0);
    assert_eq!(f.token.balance(&f.client.address), 0);

    let res = f.client.try_release_deposit(&k);
    assert_eq!(res, Err(Ok(Error::DepositNotReleasable)));
}

#[test]
fn release_deposit_blocked_while_challenged() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS + 1);

    let res = f.client.try_release_deposit(&k);
    assert_eq!(res, Err(Ok(Error::DepositNotReleasable)));
}

#[test]
fn release_deposit_works_after_challenge_was_rejected() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);
    f.client.resolve(&k, &false);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);

    assert_eq!(f.client.release_deposit(&k), DEPOSIT);
}

#[test]
fn release_deposit_unknown_label_fails() {
    let f = funded();
    let res = f.client.try_release_deposit(&key(&f.env, 9));
    assert_eq!(res, Err(Ok(Error::LabelNotFound)));
}

// ---------------------------------------------------------------------
// submit_label (emanet) + settle_label (kayıt ya da iade)
// ---------------------------------------------------------------------

#[test]
fn submit_label_escrows_deposit_and_writes_no_label() {
    let f = funded();
    let n = nonce(&f.env, 21);

    f.client.submit_label(&f.tagger, &n, &Category::Scam);

    assert_eq!(f.token.balance(&f.tagger), DEPOSIT * 2);
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT);
    assert_eq!(
        f.client.get_tag(&n),
        Some(TagRecord {
            tagger: f.tagger.clone(),
            category: Category::Scam,
            deposit: DEPOSIT,
            status: TagStatus::Open,
        })
    );
}

#[test]
fn submit_label_rejects_reused_nonce_without_charging() {
    let f = funded();
    let n = nonce(&f.env, 21);
    f.client.submit_label(&f.tagger, &n, &Category::Spam);

    let res = f.client.try_submit_label(&f.tagger, &n, &Category::Scam);
    assert_eq!(res, Err(Ok(Error::NonceUsed)));
    assert_eq!(f.token.balance(&f.tagger), DEPOSIT * 2); // ikinci kez çekilmedi
}

#[test]
fn submit_label_requires_tagger_auth() {
    let f = funded();
    f.client
        .submit_label(&f.tagger, &nonce(&f.env, 22), &Category::Spam);
    assert_eq!(f.env.auths()[0].0, f.tagger);
}

#[test]
fn submit_label_fails_before_init() {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    let tagger = Address::generate(&env);

    let res = client.try_submit_label(&tagger, &nonce(&env, 1), &Category::Spam);
    assert_eq!(res, Err(Ok(Error::NotInitialized)));
}

#[test]
fn submit_label_fails_without_funds_and_writes_nothing() {
    let f = funded();
    let broke = Address::generate(&f.env);
    let n = nonce(&f.env, 23);

    let res = f.client.try_submit_label(&broke, &n, &Category::Spam);
    assert!(res.is_err());
    assert_eq!(f.client.get_tag(&n), None);
    assert_eq!(f.token.balance(&f.client.address), 0);
}

#[test]
fn settle_label_writes_active_label_for_the_submitter() {
    let f = funded();
    f.env.ledger().set_timestamp(1_700_000_000);
    let n = nonce(&f.env, 31);
    let k = key(&f.env, 5);
    f.client.submit_label(&f.tagger, &n, &Category::Scam);

    let applied = f.client.settle_label(&n, &k);
    assert!(applied);
    // settle_label'ın admin yetkisi istediğini hemen doğrula.
    assert_eq!(f.env.auths()[0].0, f.admin);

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
    assert_eq!(f.client.get_tag(&n).unwrap().status, TagStatus::Applied);
    // Depozito etiketin depozitosu olarak kilitli kalır.
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT);
    assert_eq!(f.token.balance(&f.tagger), DEPOSIT * 2);
}

#[test]
fn settle_label_refunds_when_number_already_labeled() {
    let f = funded();
    let k = key(&f.env, 5);
    f.client.add_label(&f.tagger, &k, &Category::Spam);

    let other = Address::generate(&f.env);
    token::StellarAssetClient::new(&f.env, &f.token.address).mint(&other, &DEPOSIT);
    let n = nonce(&f.env, 32);
    f.client.submit_label(&other, &n, &Category::Scam);
    assert_eq!(f.token.balance(&other), 0);

    let applied = f.client.settle_label(&n, &k);
    assert!(!applied);

    assert_eq!(f.token.balance(&other), DEPOSIT); // iade
    assert_eq!(f.token.balance(&f.client.address), DEPOSIT); // yalnızca ilk etiketin depozitosu
    assert_eq!(f.client.get_label(&k).unwrap().tagger, f.tagger); // kayıt değişmedi
    assert_eq!(f.client.get_tag(&n).unwrap().status, TagStatus::Refunded);
}

#[test]
fn settle_label_first_wins_when_two_submit_for_same_number() {
    let f = funded();
    let other = Address::generate(&f.env);
    token::StellarAssetClient::new(&f.env, &f.token.address).mint(&other, &DEPOSIT);
    let k = key(&f.env, 6);
    let (n1, n2) = (nonce(&f.env, 33), nonce(&f.env, 34));

    f.client.submit_label(&f.tagger, &n1, &Category::Spam);
    f.client.submit_label(&other, &n2, &Category::Scam);

    assert!(f.client.settle_label(&n1, &k));
    assert!(!f.client.settle_label(&n2, &k));

    assert_eq!(f.client.get_label(&k).unwrap().tagger, f.tagger);
    assert_eq!(f.token.balance(&other), DEPOSIT);
}

#[test]
fn settle_label_unknown_or_settled_nonce_fails() {
    let f = funded();
    let k = key(&f.env, 7);

    let res = f.client.try_settle_label(&nonce(&f.env, 99), &k);
    assert_eq!(res, Err(Ok(Error::TagNotFound)));

    let n = nonce(&f.env, 35);
    f.client.submit_label(&f.tagger, &n, &Category::Spam);
    f.client.settle_label(&n, &k);
    let res = f.client.try_settle_label(&n, &key(&f.env, 8));
    assert_eq!(res, Err(Ok(Error::TagAlreadySettled)));
    assert_eq!(f.client.get_label(&key(&f.env, 8)), None); // ikinci anahtara yazılmadı
}

#[test]
fn settle_label_requires_admin() {
    // mock_all_auths YOK: admin imzası olmadan sonuçlandırma reddedilmeli.
    let env = Env::default();
    env.mock_all_auths();
    let token_admin = Address::generate(&env);
    let token_addr = env
        .register_stellar_asset_contract_v2(token_admin)
        .address();
    let tagger = Address::generate(&env);
    token::StellarAssetClient::new(&env, &token_addr).mint(&tagger, &DEPOSIT);
    let id = env.register(PickOrNot, ());
    let client = PickOrNotClient::new(&env, &id);
    let admin = Address::generate(&env);
    client.init(&admin, &token_addr, &DEPOSIT, &FEE);
    let n = nonce(&env, 40);
    client.submit_label(&tagger, &n, &Category::Spam);

    // Yetkilendirmeleri sıfırla: bundan sonra hiçbir çağrı otomatik onaylanmaz.
    env.set_auths(&[]);
    let res = client.try_settle_label(&n, &key(&env, 1));
    assert!(res.is_err());
    assert_eq!(client.get_label(&key(&env, 1)), None);
}

#[test]
fn label_from_submit_settle_earns_80_20_like_any_other() {
    let f = funded();
    let k = key(&f.env, 9);
    let tn = nonce(&f.env, 41);
    f.client.submit_label(&f.tagger, &tn, &Category::Scam);
    f.client.settle_label(&tn, &k);

    let qn = nonce(&f.env, 42);
    f.client.query(&f.payer, &qn);
    let found = f.client.settle_query(&qn, &k);
    assert_eq!(found.unwrap().tagger, f.tagger);

    assert_eq!(f.client.earnings(&f.tagger), 800_000);
    assert_eq!(f.client.platform_earnings(), 200_000);
}

// ---------------------------------------------------------------------
// deposits + release_all (anahtarsız toplu iade)
// ---------------------------------------------------------------------

#[test]
fn deposits_empty_for_unknown_tagger() {
    let f = funded();
    let s = f.client.deposits(&f.challenger);
    assert_eq!((s.releasable, s.locked, s.next_unlock), (0, 0, 0));
}

#[test]
fn deposits_indexes_add_label_and_settle_label() {
    let f = funded();
    f.env.ledger().set_timestamp(1_000);
    labeled(&f, 1);
    let n = nonce(&f.env, 30);
    f.client.submit_label(&f.tagger, &n, &Category::Spam);
    assert!(f.client.settle_label(&n, &key(&f.env, 2)));

    let s = f.client.deposits(&f.tagger);
    assert_eq!(s.locked, DEPOSIT * 2);
    assert_eq!(s.releasable, 0);
    assert_eq!(s.next_unlock, 1_000 + CHALLENGE_WINDOW_SECS);
}

#[test]
fn deposits_refunded_settle_is_not_indexed() {
    let f = funded();
    labeled(&f, 1);
    let n = nonce(&f.env, 31);
    f.client.submit_label(&f.tagger, &n, &Category::Spam);
    assert!(!f.client.settle_label(&n, &key(&f.env, 1))); // zaten etiketli -> iade

    assert_eq!(f.client.deposits(&f.tagger).locked, DEPOSIT);
}

#[test]
fn deposits_becomes_releasable_after_window() {
    let f = funded();
    labeled(&f, 1);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS - 1);
    assert_eq!(f.client.deposits(&f.tagger).releasable, 0);

    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);
    let s = f.client.deposits(&f.tagger);
    assert_eq!((s.releasable, s.locked, s.next_unlock), (DEPOSIT, 0, 0));
}

#[test]
fn deposits_counts_challenged_as_locked() {
    let f = funded();
    let k = labeled(&f, 1);
    f.client.challenge(&f.challenger, &k);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS + 5);

    let s = f.client.deposits(&f.tagger);
    assert_eq!((s.releasable, s.locked), (0, DEPOSIT));
}

#[test]
fn release_all_pays_only_eligible_labels_once() {
    let f = funded();
    f.env.ledger().set_timestamp(0);
    labeled(&f, 1);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS - 10);
    labeled(&f, 2); // henüz süresi dolmadı
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);
    let before = f.token.balance(&f.tagger);

    let paid = f.client.release_all(&f.tagger);
    assert_eq!(f.env.auths()[0].0, f.tagger);

    assert_eq!(paid, DEPOSIT);
    assert_eq!(f.token.balance(&f.tagger), before + DEPOSIT);
    assert_eq!(f.client.get_label(&key(&f.env, 1)).unwrap().deposit, 0);
    assert_eq!(
        f.client.get_label(&key(&f.env, 2)).unwrap().deposit,
        DEPOSIT
    );

    let res = f.client.try_release_all(&f.tagger);
    assert_eq!(res, Err(Ok(Error::DepositNotReleasable)));
}

#[test]
fn release_all_sums_multiple_labels_in_one_transfer() {
    let f = funded();
    labeled(&f, 1);
    labeled(&f, 2);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);

    assert_eq!(f.client.release_all(&f.tagger), DEPOSIT * 2);
    assert_eq!(f.token.balance(&f.client.address), 0);
}

#[test]
fn release_all_skips_challenged_and_removed() {
    let f = funded();
    let k1 = labeled(&f, 1);
    let k2 = labeled(&f, 2);
    f.client.challenge(&f.challenger, &k1);
    f.client.challenge(&f.challenger, &k2);
    f.client.resolve(&k2, &true); // haksız -> depozito yandı
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS + 1);

    let res = f.client.try_release_all(&f.tagger);
    assert_eq!(res, Err(Ok(Error::DepositNotReleasable)));
}

#[test]
fn release_all_with_nothing_fails() {
    let f = funded();
    let res = f.client.try_release_all(&f.tagger);
    assert_eq!(res, Err(Ok(Error::DepositNotReleasable)));
}

#[test]
fn release_all_does_not_touch_other_taggers_labels() {
    let f = funded();
    labeled(&f, 1);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);

    let res = f.client.try_release_all(&f.challenger);
    assert_eq!(res, Err(Ok(Error::DepositNotReleasable)));
    assert_eq!(
        f.client.get_label(&key(&f.env, 1)).unwrap().deposit,
        DEPOSIT
    );
}

// ---------------------------------------------------------------------
// submit_challenge (emanet) + settle_challenge (itiraz ya da iade)
// ---------------------------------------------------------------------

#[test]
fn submit_challenge_escrows_deposit_and_touches_no_label() {
    let f = funded();
    let k = labeled(&f, 1);
    let n = nonce(&f.env, 40);
    let before = f.token.balance(&f.challenger);

    f.client.submit_challenge(&f.challenger, &n);

    assert_eq!(f.token.balance(&f.challenger), before - DEPOSIT);
    assert_eq!(f.client.get_label(&k).unwrap().status, LabelStatus::Active);
    assert_eq!(
        f.client.get_challenge_submission(&n),
        Some(ChallengeSubmission {
            challenger: f.challenger.clone(),
            deposit: DEPOSIT,
            status: TagStatus::Open,
        })
    );
}

#[test]
fn submit_challenge_rejects_reused_nonce() {
    let f = funded();
    let n = nonce(&f.env, 40);
    f.client.submit_challenge(&f.challenger, &n);
    let res = f.client.try_submit_challenge(&f.challenger, &n);
    assert_eq!(res, Err(Ok(Error::NonceUsed)));
}

#[test]
fn settle_challenge_marks_label_challenged_and_resolve_still_works() {
    let f = funded();
    let k = labeled(&f, 1);
    let n = nonce(&f.env, 40);
    f.client.submit_challenge(&f.challenger, &n);

    assert!(f.client.settle_challenge(&n, &k));
    assert_eq!(
        f.client.get_label(&k).unwrap().status,
        LabelStatus::Challenged
    );
    assert_eq!(f.client.get_challenge(&k).unwrap().challenger, f.challenger);

    f.client.resolve(&k, &true);
    assert_eq!(f.client.get_label(&k).unwrap().status, LabelStatus::Removed);
    // itiraz eden: teminat + etiketleyen depozitosunun yarısı
    assert_eq!(f.client.earnings(&f.challenger), DEPOSIT + DEPOSIT / 2);
}

#[test]
fn settle_challenge_refunds_when_label_missing() {
    let f = funded();
    let n = nonce(&f.env, 40);
    let before = f.token.balance(&f.challenger);
    f.client.submit_challenge(&f.challenger, &n);

    assert!(!f.client.settle_challenge(&n, &key(&f.env, 9)));
    assert_eq!(f.token.balance(&f.challenger), before);
    assert_eq!(
        f.client.get_challenge_submission(&n).unwrap().status,
        TagStatus::Refunded
    );
}

#[test]
fn settle_challenge_refunds_on_own_label() {
    let f = funded();
    let k = labeled(&f, 1);
    let n = nonce(&f.env, 41);
    f.client.submit_challenge(&f.tagger, &n);
    let before = f.token.balance(&f.tagger);

    assert!(!f.client.settle_challenge(&n, &k));
    assert_eq!(f.token.balance(&f.tagger), before + DEPOSIT);
    assert_eq!(f.client.get_label(&k).unwrap().status, LabelStatus::Active);
}

#[test]
fn settle_challenge_refunds_after_window_or_when_already_challenged() {
    let f = funded();
    let k = labeled(&f, 1);
    let n1 = nonce(&f.env, 42);
    f.client.submit_challenge(&f.challenger, &n1);
    assert!(f.client.settle_challenge(&n1, &k));

    // ikinci itiraz: etiket zaten Challenged -> iade
    let n2 = nonce(&f.env, 43);
    f.client.submit_challenge(&f.challenger, &n2);
    assert!(!f.client.settle_challenge(&n2, &k));

    // süre dolmuş etiket -> iade
    let k2 = labeled(&f, 2);
    f.env.ledger().set_timestamp(CHALLENGE_WINDOW_SECS);
    let n3 = nonce(&f.env, 44);
    f.client.submit_challenge(&f.challenger, &n3);
    assert!(!f.client.settle_challenge(&n3, &k2));
}

#[test]
fn settle_challenge_requires_admin_and_is_single_use() {
    let f = funded();
    let k = labeled(&f, 1);
    let n = nonce(&f.env, 40);
    f.client.submit_challenge(&f.challenger, &n);
    f.client.settle_challenge(&n, &k);
    assert_eq!(f.env.auths()[0].0, f.client.admin());

    let res = f.client.try_settle_challenge(&n, &k);
    assert_eq!(res, Err(Ok(Error::TagAlreadySettled)));
    let res = f.client.try_settle_challenge(&nonce(&f.env, 99), &k);
    assert_eq!(res, Err(Ok(Error::TagNotFound)));
}

#[test]
fn custom_window_shortens_challenge_and_release() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let tagger = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    token::StellarAssetClient::new(&env, &sac.address()).mint(&tagger, &(DEPOSIT * 2));
    let client = PickOrNotClient::new(&env, &env.register(PickOrNot, ()));
    client.init_with_window(&admin, &sac.address(), &DEPOSIT, &FEE, &120);
    assert_eq!(client.config().challenge_window_secs, 120);

    let k = key(&env, 1);
    client.add_label(&tagger, &k, &Category::Scam);
    env.ledger().set_timestamp(119);
    assert_eq!(
        client.try_release_deposit(&k),
        Err(Ok(Error::ChallengeWindowOpen))
    );
    assert_eq!(client.deposits(&tagger).locked, DEPOSIT);
    env.ledger().set_timestamp(120);
    assert_eq!(client.deposits(&tagger).releasable, DEPOSIT);
    assert_eq!(client.release_all(&tagger), DEPOSIT);
}

#[test]
fn init_with_zero_window_fails() {
    let s = setup();
    let res = s
        .client
        .try_init_with_window(&s.admin, &s.token, &DEPOSIT, &FEE, &0);
    assert_eq!(res, Err(Ok(Error::InvalidConfig)));
}
