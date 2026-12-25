import type { Category, Chain } from "./chain.js";
import { deriveNonce, parseSalt } from "./nonce.js";
import { normalizePhone } from "./phone.js";
import { phoneKeyFromE164 } from "./phoneKey.js";

/** Bu numara ve salt için zincirde emanet yok: ödeme yapılmamış (ya da başka bir numara/salt ile yapılmış). */
export class PaymentNotFoundError extends Error {
  constructor() {
    super("Bu numara için ödeme bulunamadı.");
    this.name = "PaymentNotFoundError";
  }
}

/** Emanet zaten sonuçlanmış ya da bu nonce şu an işleniyor: aynı ödeme iki kez kullanılamaz. */
export class PaymentAlreadyUsedError extends Error {
  constructor() {
    super("Bu ödeme daha önce kullanılmış.");
    this.name = "PaymentAlreadyUsedError";
  }
}

/**
 * Arayüze dönen sonuç. Etiketleyenin cüzdan adresi bilerek DÖNMEZ:
 * sorgulayan kişi kimin etiketlediğini öğrenmemeli.
 */
export type LookupResult =
  | { status: "found"; category: Category; labeledAt: number }
  | { status: "not_found"; refunded: true };

export interface LookupDeps {
  chain: Chain;
  hmacSecret: Buffer;
}

/**
 * Numara ve salt'tan hem zincirdeki HMAC anahtarını hem de emanet nonce'unu üretir.
 * Nonce istemciden ALINMAZ: sunucu kendisi hesaplar, böylece bir ödeme yalnızca
 * ödemeyi yapanın numara ve salt'ıyla kullanılabilir.
 * Doğrulama sırası: önce numara, sonra salt; geçersizse zincire hiç gidilmez.
 */
function prepare(deps: LookupDeps, phoneInput: string, saltInput: unknown): { key: string; nonce: string } {
  const e164 = normalizePhone(phoneInput);
  const salt = parseSalt(saltInput);
  return { key: phoneKeyFromE164(deps.hmacSecret, e164), nonce: deriveNonce(e164, salt) };
}

/** Aynı nonce'u aynı anda iki istek işlemesin diye (süreç içi kilit). */
const inFlight = new Set<string>();

/**
 * Ücretli sorgu: önce ödemeyi (emaneti) zincirden doğrular, sonra anahtarla çözer.
 * Ödeme doğrulanmadan HİÇBİR sonuç dönmez.
 */
export async function lookupNumber(
  deps: LookupDeps,
  phoneInput: string,
  saltInput: string,
): Promise<LookupResult> {
  // 1) Girdi doğrulama: geçersizse zincire hiç gidilmez.
  const { key, nonce } = prepare(deps, phoneInput, saltInput);

  if (inFlight.has(nonce)) throw new PaymentAlreadyUsedError();
  inFlight.add(nonce);
  try {
    // 2) Ödeme doğrulama.
    const record = await deps.chain.getQuery(nonce);
    if (record === null) throw new PaymentNotFoundError();
    if (record.status !== "Open") throw new PaymentAlreadyUsedError();

    // 3) Çözme: kayıt varsa %80/%20 dağıtılır, yoksa ücret iade edilir (zincirde).
    const { label } = await deps.chain.settleQuery(nonce, key);
    if (label === null) return { status: "not_found", refunded: true };
    return { status: "found", category: label.category, labeledAt: Number(label.createdAt) };
  } finally {
    inFlight.delete(nonce);
  }
}

/**
 * Etiket ekleme sonucu. Kategori ya da etiketleyen bilgisi DÖNMEZ.
 * `already_labeled`: numara zaten kayıtlıydı; depozito zincirde iade edildi.
 */
export type TagResult = { status: "added" } | { status: "already_labeled"; refunded: true };

const tagInFlight = new Set<string>();

/**
 * Etiket ekleme: etiketleyen depozitoyu önce emanete yatırır (`submit_label`),
 * sunucu burada anahtarla kaydı yazar. Anahtar etiketleyenin eline hiç geçmez.
 * Depozito emanette görünmeden HİÇBİR şey yazılmaz.
 */
export async function tagNumber(
  deps: LookupDeps,
  phoneInput: string,
  saltInput: string,
): Promise<TagResult> {
  const { key, nonce } = prepare(deps, phoneInput, saltInput);

  if (tagInFlight.has(nonce)) throw new PaymentAlreadyUsedError();
  tagInFlight.add(nonce);
  try {
    const record = await deps.chain.getTag(nonce);
    if (record === null) throw new PaymentNotFoundError();
    if (record.status !== "Open") throw new PaymentAlreadyUsedError();

    const { applied } = await deps.chain.settleLabel(nonce, key);
    return applied ? { status: "added" } : { status: "already_labeled", refunded: true };
  } finally {
    tagInFlight.delete(nonce);
  }
}

/**
 * İtiraz sonucu. `not_challengeable`: etiket yok / aktif değil / kendi etiketin / süre doldu;
 * teminat zincirde iade edildi.
 */
export type ChallengeResult = { status: "challenged" } | { status: "not_challengeable"; refunded: true };

const challengeInFlight = new Set<string>();

/**
 * İtiraz: itiraz eden teminatı önce emanete yatırır (`submit_challenge`),
 * sunucu burada anahtarla etiketi itirazda işaretler. Anahtar kullanıcıya geçmez.
 */
export async function challengeNumber(
  deps: LookupDeps,
  phoneInput: string,
  saltInput: string,
): Promise<ChallengeResult> {
  const { key, nonce } = prepare(deps, phoneInput, saltInput);

  if (challengeInFlight.has(nonce)) throw new PaymentAlreadyUsedError();
  challengeInFlight.add(nonce);
  try {
    const record = await deps.chain.getChallengeSubmission(nonce);
    if (record === null) throw new PaymentNotFoundError();
    if (record.status !== "Open") throw new PaymentAlreadyUsedError();

    const { applied } = await deps.chain.settleChallenge(nonce, key);
    return applied ? { status: "challenged" } : { status: "not_challengeable", refunded: true };
  } finally {
    challengeInFlight.delete(nonce);
  }
}

/** Hakem kararı (yalnızca admin script'i kullanır; HTTP'ye AÇIK DEĞİL). */
export async function resolveNumber(
  deps: LookupDeps,
  phoneInput: string,
  labelIsUnfair: boolean,
): Promise<{ txHash: string }> {
  return deps.chain.resolveChallenge(phoneKeyFromE164(deps.hmacSecret, normalizePhone(phoneInput)), labelIsUnfair);
}
