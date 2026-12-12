#![no_std]

mod error;
mod types;

use soroban_sdk::{contract, contractimpl, token, Address, BytesN, Env, Vec};

pub use error::Error;
pub use types::{
    Category, ChallengeRecord, ChallengeSubmission, Config, DataKey, DepositSummary, Label,
    LabelStatus, PhoneKey, QueryRecord, QueryStatus, TagRecord, TagStatus, BPS_DENOMINATOR,
    CHALLENGE_WINDOW_SECS, TAGGER_SHARE_BPS,
};

/// Testnet'te ~5 sn/ledger: günde yaklaşık 17_280 ledger.
const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 29 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 30 * DAY_IN_LEDGERS;

/// Ücreti etiketleyen ve platform payı olarak böler; toplam her zaman korunur
/// (yuvarlama artığı platforma kalır).
fn split_fee(amount: i128) -> (i128, i128) {
    let tagger = amount * TAGGER_SHARE_BPS as i128 / BPS_DENOMINATOR as i128;
    (tagger, amount - tagger)
}

/// Persistent bir bakiye anahtarına `amount` ekler.
fn credit(env: &Env, key: &DataKey, amount: i128) {
    let persistent = env.storage().persistent();
    let current: i128 = persistent.get(key).unwrap_or(0);
    persistent.set(key, &(current + amount));
    persistent.extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Etiketleyenin etiket listesine `key` ekler (depozito iadesi için).
fn index_label(env: &Env, tagger: &Address, key: &PhoneKey) {
    let ikey = DataKey::TaggerLabels(tagger.clone());
    let persistent = env.storage().persistent();
    let mut keys: Vec<PhoneKey> = persistent.get(&ikey).unwrap_or(Vec::new(env));
    keys.push_back(key.clone());
    persistent.set(&ikey, &keys);
    persistent.extend_ttl(&ikey, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn do_init(
    env: &Env,
    admin: Address,
    token: Address,
    deposit: i128,
    query_fee: i128,
    window_secs: u64,
) -> Result<(), Error> {
    admin.require_auth();

    let storage = env.storage().instance();
    if storage.has(&DataKey::Admin) {
        return Err(Error::AlreadyInitialized);
    }
    if deposit <= 0 || query_fee <= 0 || window_secs == 0 {
        return Err(Error::InvalidConfig);
    }

    storage.set(&DataKey::Admin, &admin);
    storage.set(
        &DataKey::Config,
        &Config {
            token,
            deposit,
            query_fee,
            challenge_window_secs: window_secs,
        },
    );
    Ok(())
}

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
        do_init(
            &env,
            admin,
            token,
            deposit,
            query_fee,
            CHALLENGE_WINDOW_SECS,
        )
    }

    /// Yalnızca demo/test dağıtımı için: itiraz süresini kısaltır (sn, > 0).
    /// Gerçek dağıtım `init` kullanır (7 gün).
    pub fn init_with_window(
        env: Env,
        admin: Address,
        token: Address,
        deposit: i128,
        query_fee: i128,
        window_secs: u64,
    ) -> Result<(), Error> {
        do_init(&env, admin, token, deposit, query_fee, window_secs)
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
        let label_key = DataKey::Label(key.clone());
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

        index_label(&env, &tagger, &key);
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

    /// Etiket başvurusu: depozitoyu emanete kilitler. Numara/anahtar BURADA YOK;
    /// kaydı yalnızca sunucu (admin) `settle_label` ile anahtarı bilerek yazar.
    /// Böylece gizli anahtar etiketleyenin eline hiç geçmez (ücret duvarı delinmez).
    /// `nonce` tek kullanımlıktır.
    pub fn submit_label(
        env: Env,
        tagger: Address,
        nonce: BytesN<32>,
        category: Category,
    ) -> Result<(), Error> {
        tagger.require_auth();

        let config = Self::config(env.clone())?;
        let tkey = DataKey::Tag(nonce);
        let persistent = env.storage().persistent();
        if persistent.has(&tkey) {
            return Err(Error::NonceUsed);
        }

        token::Client::new(&env, &config.token).transfer(
            &tagger,
            env.current_contract_address(),
            &config.deposit,
        );

        persistent.set(
            &tkey,
            &TagRecord {
                tagger,
                category,
                deposit: config.deposit,
                status: TagStatus::Open,
            },
        );
        persistent.extend_ttl(&tkey, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    /// Sunucu (v1: admin) emanetteki başvuruyu anahtarla sonuçlandırır.
    /// - Numara için kayıt yoksa: etiket yazılır (etiketleyen = başvuran), depozito kilitli kalır; `true`.
    /// - Numara zaten etiketliyse (herhangi bir durumda): depozito iade edilir; `false`.
    pub fn settle_label(env: Env, nonce: BytesN<32>, key: PhoneKey) -> Result<bool, Error> {
        let admin = Self::admin(env.clone())?;
        admin.require_auth();

        let tkey = DataKey::Tag(nonce);
        let persistent = env.storage().persistent();
        let mut record: TagRecord = persistent.get(&tkey).ok_or(Error::TagNotFound)?;
        if record.status != TagStatus::Open {
            return Err(Error::TagAlreadySettled);
        }

        let label_key = DataKey::Label(key.clone());
        if persistent.has(&label_key) {
            // Önce durum yazılır, sonra para hareketi.
            record.status = TagStatus::Refunded;
            persistent.set(&tkey, &record);
            let config = Self::config(env.clone())?;
            token::Client::new(&env, &config.token).transfer(
                &env.current_contract_address(),
                &record.tagger,
                &record.deposit,
            );
            return Ok(false);
        }

        record.status = TagStatus::Applied;
        persistent.set(&tkey, &record);
        index_label(&env, &record.tagger, &key);
        persistent.set(
            &label_key,
            &Label {
                tagger: record.tagger,
                category: record.category,
                deposit: record.deposit,
                created_at: env.ledger().timestamp(),
                status: LabelStatus::Active,
            },
        );
        persistent.extend_ttl(&label_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(true)
    }

    pub fn get_tag(env: Env, nonce: BytesN<32>) -> Option<TagRecord> {
        env.storage().persistent().get(&DataKey::Tag(nonce))
    }

    /// Kaydı döndürür. Anahtar HMAC olduğu için, gizli anahtarı bilmeyen biri
    /// numaradan anahtar üretemez; ücret duvarı sunucudadır (sonraki adımlar).
    pub fn get_label(env: Env, key: PhoneKey) -> Option<Label> {
        env.storage().persistent().get(&DataKey::Label(key))
    }

    /// Ücretli sorgu açar: ücreti emanete kilitler. Numara/anahtar BURADA YOK;
    /// sonucu yalnızca sunucu (admin) `settle_query` ile anahtarla çözer.
    /// `nonce` tek kullanımlıktır: aynı ödeme iki kez kullanılamaz.
    pub fn query(env: Env, payer: Address, nonce: BytesN<32>) -> Result<(), Error> {
        payer.require_auth();

        let config = Self::config(env.clone())?;
        let qkey = DataKey::Query(nonce);
        let persistent = env.storage().persistent();
        if persistent.has(&qkey) {
            return Err(Error::NonceUsed);
        }

        token::Client::new(&env, &config.token).transfer(
            &payer,
            env.current_contract_address(),
            &config.query_fee,
        );

        persistent.set(
            &qkey,
            &QueryRecord {
                payer,
                amount: config.query_fee,
                status: QueryStatus::Open,
            },
        );
        persistent.extend_ttl(&qkey, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    /// Sunucu (v1: admin) emanetteki sorguyu anahtarla çözer.
    /// - Aktif kayıt varsa: ücret %80 etiketleyene, %20 platforma yazılır, kayıt döner.
    /// - Kayıt yoksa ya da aktif değilse (itirazda/kaldırılmış): ücret iade edilir.
    pub fn settle_query(
        env: Env,
        nonce: BytesN<32>,
        key: PhoneKey,
    ) -> Result<Option<Label>, Error> {
        let admin = Self::admin(env.clone())?;
        admin.require_auth();

        let qkey = DataKey::Query(nonce);
        let persistent = env.storage().persistent();
        let mut record: QueryRecord = persistent.get(&qkey).ok_or(Error::QueryNotFound)?;
        if record.status != QueryStatus::Open {
            return Err(Error::QueryAlreadySettled);
        }

        let label: Option<Label> = persistent.get(&DataKey::Label(key));
        match label {
            Some(l) if l.status == LabelStatus::Active => {
                let (tagger_share, platform_share) = split_fee(record.amount);
                record.status = QueryStatus::Charged;
                persistent.set(&qkey, &record);
                credit(&env, &DataKey::Earnings(l.tagger.clone()), tagger_share);
                credit(&env, &DataKey::PlatformEarnings, platform_share);
                Ok(Some(l))
            }
            _ => {
                // Önce durum yazılır, sonra para hareketi.
                record.status = QueryStatus::Refunded;
                persistent.set(&qkey, &record);
                let config = Self::config(env.clone())?;
                token::Client::new(&env, &config.token).transfer(
                    &env.current_contract_address(),
                    &record.payer,
                    &record.amount,
                );
                Ok(None)
            }
        }
    }

    /// Etiketleyen biriken kazancının tamamını çeker; çekilen miktarı döndürür.
    /// Depozito buradan çıkmaz (bkz. release_deposit); itiraz ödülleri buradan çekilir.
    pub fn claim(env: Env, tagger: Address) -> Result<i128, Error> {
        tagger.require_auth();

        let config = Self::config(env.clone())?;
        let key = DataKey::Earnings(tagger.clone());
        let persistent = env.storage().persistent();
        let amount: i128 = persistent.get(&key).unwrap_or(0);
        if amount <= 0 {
            return Err(Error::NothingToClaim);
        }

        // Önce bakiye sıfırlanır, sonra para gönderilir.
        persistent.remove(&key);
        token::Client::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &tagger,
            &amount,
        );
        Ok(amount)
    }

    /// Admin, platformun birikmiş %20 payını `to` adresine çeker.
    pub fn withdraw_platform(env: Env, to: Address) -> Result<i128, Error> {
        let admin = Self::admin(env.clone())?;
        admin.require_auth();

        let config = Self::config(env.clone())?;
        let persistent = env.storage().persistent();
        let amount: i128 = persistent.get(&DataKey::PlatformEarnings).unwrap_or(0);
        if amount <= 0 {
            return Err(Error::NothingToClaim);
        }

        persistent.remove(&DataKey::PlatformEarnings);
        token::Client::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &to,
            &amount,
        );
        Ok(amount)
    }

    /// Haksız olduğunu düşündüğün etikete itiraz et. Etiketleyenle aynı miktarda
    /// depozito kilitlenir. Yalnızca itiraz süresi içinde ve aktif etikete yapılır.
    pub fn challenge(env: Env, challenger: Address, key: PhoneKey) -> Result<(), Error> {
        challenger.require_auth();

        let config = Self::config(env.clone())?;
        let label_key = DataKey::Label(key.clone());
        let persistent = env.storage().persistent();
        let mut label: Label = persistent.get(&label_key).ok_or(Error::LabelNotFound)?;
        if label.status != LabelStatus::Active {
            return Err(Error::NotChallengeable);
        }
        if label.tagger == challenger {
            return Err(Error::SelfChallenge);
        }
        if env.ledger().timestamp() >= label.created_at + config.challenge_window_secs {
            return Err(Error::ChallengeWindowClosed);
        }

        token::Client::new(&env, &config.token).transfer(
            &challenger,
            env.current_contract_address(),
            &config.deposit,
        );

        label.status = LabelStatus::Challenged;
        persistent.set(&label_key, &label);
        let challenge_key = DataKey::Challenge(key);
        persistent.set(
            &challenge_key,
            &ChallengeRecord {
                challenger,
                deposit: config.deposit,
            },
        );
        persistent.extend_ttl(&label_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        persistent.extend_ttl(&challenge_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    /// İtiraz başvurusu: teminatı emanete kilitler. Numara/anahtar BURADA YOK;
    /// anahtarı yalnızca sunucu (admin) `settle_challenge` ile bilerek kullanır.
    /// `nonce` tek kullanımlıktır.
    pub fn submit_challenge(env: Env, challenger: Address, nonce: BytesN<32>) -> Result<(), Error> {
        challenger.require_auth();
        let config = Self::config(env.clone())?;
        let skey = DataKey::ChallengeSub(nonce);
        let persistent = env.storage().persistent();
        if persistent.has(&skey) {
            return Err(Error::NonceUsed);
        }

        token::Client::new(&env, &config.token).transfer(
            &challenger,
            env.current_contract_address(),
            &config.deposit,
        );
        persistent.set(
            &skey,
            &ChallengeSubmission {
                challenger,
                deposit: config.deposit,
                status: TagStatus::Open,
            },
        );
        persistent.extend_ttl(&skey, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    /// Sunucu (v1: admin) başvuruyu anahtarla sonuçlandırır.
    /// - Etiket aktifse, itiraz eden etiketleyen değilse ve süre dolmadıysa: etiket
    ///   `Challenged` olur, teminat itiraza bağlanır; `true`.
    /// - Aksi halde (etiket yok / aktif değil / kendi etiketi / süre doldu): teminat iade edilir; `false`.
    pub fn settle_challenge(env: Env, nonce: BytesN<32>, key: PhoneKey) -> Result<bool, Error> {
        let admin = Self::admin(env.clone())?;
        admin.require_auth();
        let config = Self::config(env.clone())?;

        let skey = DataKey::ChallengeSub(nonce);
        let persistent = env.storage().persistent();
        let mut sub: ChallengeSubmission = persistent.get(&skey).ok_or(Error::TagNotFound)?;
        if sub.status != TagStatus::Open {
            return Err(Error::TagAlreadySettled);
        }

        let label_key = DataKey::Label(key.clone());
        let label: Option<Label> = persistent.get(&label_key);
        let valid = match &label {
            Some(l) => {
                l.status == LabelStatus::Active
                    && l.tagger != sub.challenger
                    && env.ledger().timestamp() < l.created_at + config.challenge_window_secs
            }
            None => false,
        };

        if !valid {
            sub.status = TagStatus::Refunded;
            persistent.set(&skey, &sub);
            token::Client::new(&env, &config.token).transfer(
                &env.current_contract_address(),
                &sub.challenger,
                &sub.deposit,
            );
            return Ok(false);
        }

        let mut label = label.unwrap();
        sub.status = TagStatus::Applied;
        persistent.set(&skey, &sub);
        label.status = LabelStatus::Challenged;
        persistent.set(&label_key, &label);
        let challenge_key = DataKey::Challenge(key);
        persistent.set(
            &challenge_key,
            &ChallengeRecord {
                challenger: sub.challenger,
                deposit: sub.deposit,
            },
        );
        persistent.extend_ttl(&label_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        persistent.extend_ttl(&challenge_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(true)
    }

    pub fn get_challenge_submission(env: Env, nonce: BytesN<32>) -> Option<ChallengeSubmission> {
        env.storage()
            .persistent()
            .get(&DataKey::ChallengeSub(nonce))
    }

    /// Hakem (v1: admin) itirazı sonuçlandırır.
    /// - `label_is_unfair = true`: etiket kaldırılır; etiketleyenin depozitosu yanar
    ///   (yarısı itiraz edene, yarısı platforma); itiraz edenin depozitosu iade edilir.
    /// - `label_is_unfair = false`: etiket aktif kalır; itiraz edenin depozitosu platforma gider.
    ///
    /// Tüm ödemeler kazanç olarak yazılır; `claim` / `withdraw_platform` ile çekilir.
    pub fn resolve(env: Env, key: PhoneKey, label_is_unfair: bool) -> Result<(), Error> {
        let admin = Self::admin(env.clone())?;
        admin.require_auth();

        let persistent = env.storage().persistent();
        let label_key = DataKey::Label(key.clone());
        let challenge_key = DataKey::Challenge(key);
        let mut label: Label = persistent.get(&label_key).ok_or(Error::LabelNotFound)?;
        if label.status != LabelStatus::Challenged {
            return Err(Error::NotChallenged);
        }
        let challenge: ChallengeRecord =
            persistent.get(&challenge_key).ok_or(Error::NotChallenged)?;

        if label_is_unfair {
            let reward = label.deposit / 2;
            let to_platform = label.deposit - reward;
            label.status = LabelStatus::Removed;
            label.deposit = 0;
            credit(
                &env,
                &DataKey::Earnings(challenge.challenger),
                challenge.deposit + reward,
            );
            credit(&env, &DataKey::PlatformEarnings, to_platform);
        } else {
            label.status = LabelStatus::Active;
            credit(&env, &DataKey::PlatformEarnings, challenge.deposit);
        }
        persistent.set(&label_key, &label);
        persistent.remove(&challenge_key);
        Ok(())
    }

    /// İtiraz süresi dolduktan sonra, itirazda olmayan etiketin depozitosunu
    /// etiketleyene geri öder. Miktarı döndürür.
    pub fn release_deposit(env: Env, key: PhoneKey) -> Result<i128, Error> {
        let config = Self::config(env.clone())?;
        let label_key = DataKey::Label(key);
        let persistent = env.storage().persistent();
        let mut label: Label = persistent.get(&label_key).ok_or(Error::LabelNotFound)?;
        label.tagger.require_auth();

        if label.status != LabelStatus::Active || label.deposit <= 0 {
            return Err(Error::DepositNotReleasable);
        }
        if env.ledger().timestamp() < label.created_at + config.challenge_window_secs {
            return Err(Error::ChallengeWindowOpen);
        }

        let amount = label.deposit;
        label.deposit = 0;
        persistent.set(&label_key, &label);
        token::Client::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &label.tagger,
            &amount,
        );
        Ok(amount)
    }

    /// Etiketleyenin depozito özeti: geri alınabilir, kilitli ve en yakın açılış zamanı.
    /// Yalnızca Active etiketlerdeki depozito sayılır; itirazdaki (Challenged) kilitlidir.
    pub fn deposits(env: Env, tagger: Address) -> DepositSummary {
        let window = Self::config(env.clone())
            .map(|c| c.challenge_window_secs)
            .unwrap_or(CHALLENGE_WINDOW_SECS);
        let now = env.ledger().timestamp();
        let persistent = env.storage().persistent();
        let keys: Vec<PhoneKey> = persistent
            .get(&DataKey::TaggerLabels(tagger))
            .unwrap_or(Vec::new(&env));
        let mut summary = DepositSummary {
            releasable: 0,
            locked: 0,
            next_unlock: 0,
        };
        for key in keys.iter() {
            let Some(label) = persistent.get::<_, Label>(&DataKey::Label(key)) else {
                continue;
            };
            if label.deposit <= 0 {
                continue;
            }
            match label.status {
                LabelStatus::Active => {
                    let unlock = label.created_at + window;
                    if now >= unlock {
                        summary.releasable += label.deposit;
                    } else {
                        summary.locked += label.deposit;
                        if summary.next_unlock == 0 || unlock < summary.next_unlock {
                            summary.next_unlock = unlock;
                        }
                    }
                }
                LabelStatus::Challenged => summary.locked += label.deposit,
                _ => {}
            }
        }
        summary
    }

    /// Süresi dolmuş, itirazsız tüm etiketlerin depozitosunu tek seferde geri öder.
    /// Numara anahtarı gerekmez. Miktarı döndürür; iade edilecek bir şey yoksa hata.
    pub fn release_all(env: Env, tagger: Address) -> Result<i128, Error> {
        tagger.require_auth();
        let config = Self::config(env.clone())?;
        let now = env.ledger().timestamp();
        let persistent = env.storage().persistent();
        let keys: Vec<PhoneKey> = persistent
            .get(&DataKey::TaggerLabels(tagger.clone()))
            .unwrap_or(Vec::new(&env));

        let mut total: i128 = 0;
        for key in keys.iter() {
            let label_key = DataKey::Label(key);
            let Some(mut label) = persistent.get::<_, Label>(&label_key) else {
                continue;
            };
            if label.status != LabelStatus::Active
                || label.deposit <= 0
                || now < label.created_at + config.challenge_window_secs
            {
                continue;
            }
            total += label.deposit;
            label.deposit = 0;
            persistent.set(&label_key, &label);
        }
        if total <= 0 {
            return Err(Error::DepositNotReleasable);
        }
        token::Client::new(&env, &config.token).transfer(
            &env.current_contract_address(),
            &tagger,
            &total,
        );
        Ok(total)
    }

    pub fn get_challenge(env: Env, key: PhoneKey) -> Option<ChallengeRecord> {
        env.storage().persistent().get(&DataKey::Challenge(key))
    }

    pub fn get_query(env: Env, nonce: BytesN<32>) -> Option<QueryRecord> {
        env.storage().persistent().get(&DataKey::Query(nonce))
    }

    /// Etiketleyenin çekilmemiş kazancı.
    pub fn earnings(env: Env, who: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Earnings(who))
            .unwrap_or(0)
    }

    /// Platformun çekilmemiş payı.
    pub fn platform_earnings(env: Env) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::PlatformEarnings)
            .unwrap_or(0)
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
