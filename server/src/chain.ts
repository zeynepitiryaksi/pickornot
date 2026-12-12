import {
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  type xdr,
} from "@stellar/stellar-sdk";

export class ChainError extends Error {
  constructor(
    message: string,
    readonly txHash?: string,
  ) {
    super(message);
    this.name = "ChainError";
  }
}

export type QueryStatus = "Open" | "Charged" | "Refunded";
export type LabelStatus = "Active" | "Challenged" | "Removed";
export type Category = "Spam" | "Scam";

export interface QueryRecord {
  payer: string;
  amount: bigint;
  status: QueryStatus;
}

export interface Label {
  tagger: string;
  category: Category;
  deposit: bigint;
  createdAt: bigint;
  status: LabelStatus;
}

export type TagStatus = "Open" | "Applied" | "Refunded";

/** Etiket başvurusu: depozito emanette. Numara/anahtar zincirde YOK. */
export interface TagRecord {
  tagger: string;
  category: Category;
  deposit: bigint;
  status: TagStatus;
}

/** İtiraz başvurusu: teminat emanette. Numara/anahtar zincirde YOK. */
export interface ChallengeSubmission {
  challenger: string;
  deposit: bigint;
  status: TagStatus;
}

export interface SettleChallengeResult {
  txHash: string;
  /** true: etiket itirazda; false: itiraz geçersizdi, teminat iade edildi. */
  applied: boolean;
}

export interface SettleResult {
  txHash: string;
  label: Label | null;
}

export interface SettleLabelResult {
  txHash: string;
  /** true: etiket yazıldı; false: numara zaten etiketliydi, depozito iade edildi. */
  applied: boolean;
}

/** Sunucunun zincirden ihtiyaç duyduğu işler. Testlerde sahtesi yazılır. */
export interface Chain {
  /** Emanet kaydını okur; yoksa null. */
  getQuery(nonceHex: string): Promise<QueryRecord | null>;
  /** Emaneti anahtarla çözer (admin imzası). Kayıt varsa döner, yoksa ücret iade edilir. */
  settleQuery(nonceHex: string, keyHex: string): Promise<SettleResult>;
  /** Etiket başvurusunu (emanetteki depozito) okur; yoksa null. */
  getTag(nonceHex: string): Promise<TagRecord | null>;
  /** Başvuruyu anahtarla sonuçlandırır (admin imzası): etiketi yazar ya da depozitoyu iade eder. */
  settleLabel(nonceHex: string, keyHex: string): Promise<SettleLabelResult>;
  /** İtiraz başvurusunu (emanetteki teminat) okur; yoksa null. */
  getChallengeSubmission(nonceHex: string): Promise<ChallengeSubmission | null>;
  /** Başvuruyu anahtarla sonuçlandırır (admin imzası): etiketi itirazda işaretler ya da teminatı iade eder. */
  settleChallenge(nonceHex: string, keyHex: string): Promise<SettleChallengeResult>;
  /** Hakem kararı (admin imzası): `labelIsUnfair` true ise etiket kaldırılır. */
  resolveChallenge(keyHex: string, labelIsUnfair: boolean): Promise<{ txHash: string }>;
}

export type RpcLike = Pick<
  rpc.Server,
  "getAccount" | "simulateTransaction" | "prepareTransaction" | "sendTransaction" | "pollTransaction"
>;

export interface ChainOptions {
  rpc: RpcLike;
  contractId: string;
  networkPassphrase: string;
  admin: Keypair;
  pollAttempts?: number;
}

const QUERY_STATUSES: readonly QueryStatus[] = ["Open", "Charged", "Refunded"];
const LABEL_STATUSES: readonly LabelStatus[] = ["Active", "Challenged", "Removed"];
const CATEGORIES: readonly Category[] = ["Spam", "Scam"];
const TAG_STATUSES: readonly TagStatus[] = ["Open", "Applied", "Refunded"];

function asRecord(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) {
    throw new ChainError("Zincirden beklenmeyen veri biçimi geldi.");
  }
  return v as Record<string, unknown>;
}

function asString(v: unknown): string {
  if (typeof v !== "string") throw new ChainError("Zincirden beklenmeyen veri biçimi geldi.");
  return v;
}

function asBigInt(v: unknown): bigint {
  if (typeof v !== "bigint") throw new ChainError("Zincirden beklenmeyen veri biçimi geldi.");
  return v;
}

/** Soroban birim değerli enum'ları ["Ad"] biçiminde gelir. */
function asVariant<T extends string>(v: unknown, allowed: readonly T[]): T {
  const name = Array.isArray(v) ? v[0] : undefined;
  const found = allowed.find((a) => a === name);
  if (found === undefined) throw new ChainError("Zincirden beklenmeyen veri biçimi geldi.");
  return found;
}

function toQueryRecord(v: unknown): QueryRecord {
  const o = asRecord(v);
  return {
    payer: asString(o.payer),
    amount: asBigInt(o.amount),
    status: asVariant(o.status, QUERY_STATUSES),
  };
}

function toLabel(v: unknown): Label {
  const o = asRecord(v);
  return {
    tagger: asString(o.tagger),
    category: asVariant(o.category, CATEGORIES),
    deposit: asBigInt(o.deposit),
    createdAt: asBigInt(o.created_at),
    status: asVariant(o.status, LABEL_STATUSES),
  };
}

function toTagRecord(v: unknown): TagRecord {
  const o = asRecord(v);
  return {
    tagger: asString(o.tagger),
    category: asVariant(o.category, CATEGORIES),
    deposit: asBigInt(o.deposit),
    status: asVariant(o.status, TAG_STATUSES),
  };
}

function toChallengeSubmission(v: unknown): ChallengeSubmission {
  const o = asRecord(v);
  return {
    challenger: asString(o.challenger),
    deposit: asBigInt(o.deposit),
    status: asVariant(o.status, TAG_STATUSES),
  };
}

/** Soroban'da Option: None = Void (JS'te null), Some(x) = x. */
function parseOption<T>(sc: xdr.ScVal | undefined, parse: (native: unknown) => T): T | null {
  if (sc === undefined) throw new ChainError("Zincirden dönüş değeri gelmedi.");
  const native = scValToNative(sc);
  return native === null || native === undefined ? null : parse(native);
}

export function parseQueryRecord(sc: xdr.ScVal): QueryRecord | null {
  return parseOption(sc, toQueryRecord);
}

export function parseLabel(sc: xdr.ScVal): Label | null {
  return parseOption(sc, toLabel);
}

export function parseTagRecord(sc: xdr.ScVal): TagRecord | null {
  return parseOption(sc, toTagRecord);
}

export function parseChallengeSubmission(sc: xdr.ScVal): ChallengeSubmission | null {
  return parseOption(sc, toChallengeSubmission);
}

const HEX32 = /^[0-9a-fA-F]{64}$/;

function bytes32(hex: string): xdr.ScVal {
  if (!HEX32.test(hex)) throw new ChainError("32 baytlık hex (64 karakter) bekleniyordu.");
  return nativeToScVal(Buffer.from(hex, "hex"), { type: "bytes" });
}

export function createChain(opts: ChainOptions): Chain {
  const contract = new Contract(opts.contractId);

  async function buildTx(fn: string, args: xdr.ScVal[]) {
    const source = await opts.rpc.getAccount(opts.admin.publicKey());
    return new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: opts.networkPassphrase,
    })
      .addOperation(contract.call(fn, ...args))
      .setTimeout(60)
      .build();
  }

  /** Salt okuma: simüle eder, işlem göndermez. */
  async function read(fn: string, args: xdr.ScVal[]): Promise<xdr.ScVal | undefined> {
    const tx = await buildTx(fn, args);
    const sim = await opts.rpc.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new ChainError(`Zincir sorgusu başarısız: ${sim.error}`);
    }
    if (!rpc.Api.isSimulationSuccess(sim)) {
      throw new ChainError("Zincir sorgusu beklenmeyen bir yanıt verdi.");
    }
    return sim.result?.retval;
  }

  /** Yazma: hazırla, admin ile imzala, gönder, sonucu bekle. */
  async function write(fn: string, args: xdr.ScVal[]) {
    const tx = await buildTx(fn, args);

    let prepared;
    try {
      prepared = await opts.rpc.prepareTransaction(tx);
    } catch (e) {
      throw new ChainError(`İşlem hazırlanamadı: ${e instanceof Error ? e.message : String(e)}`);
    }
    prepared.sign(opts.admin);

    const sent = await opts.rpc.sendTransaction(prepared);
    if (sent.status !== "PENDING") {
      throw new ChainError(`İşlem ağa kabul edilmedi (${sent.status}).`, sent.hash);
    }

    const done = await opts.rpc.pollTransaction(sent.hash, {
      attempts: opts.pollAttempts ?? 20,
    });
    if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new ChainError(`İşlem sonuçlanmadı (${done.status}).`, sent.hash);
    }
    return { txHash: sent.hash, returnValue: done.returnValue };
  }

  return {
    async getQuery(nonceHex) {
      return parseOption(await read("get_query", [bytes32(nonceHex)]), toQueryRecord);
    },

    async settleQuery(nonceHex, keyHex) {
      const { txHash, returnValue } = await write("settle_query", [bytes32(nonceHex), bytes32(keyHex)]);
      return { txHash, label: parseOption(returnValue, toLabel) };
    },

    async getTag(nonceHex) {
      return parseOption(await read("get_tag", [bytes32(nonceHex)]), toTagRecord);
    },

    async settleLabel(nonceHex, keyHex) {
      const { txHash, returnValue } = await write("settle_label", [bytes32(nonceHex), bytes32(keyHex)]);
      if (returnValue === undefined) throw new ChainError("Zincirden dönüş değeri gelmedi.", txHash);
      const applied = scValToNative(returnValue);
      if (typeof applied !== "boolean") throw new ChainError("Zincirden beklenmeyen veri biçimi geldi.", txHash);
      return { txHash, applied };
    },

    async getChallengeSubmission(nonceHex) {
      return parseOption(await read("get_challenge_submission", [bytes32(nonceHex)]), toChallengeSubmission);
    },

    async settleChallenge(nonceHex, keyHex) {
      const { txHash, returnValue } = await write("settle_challenge", [bytes32(nonceHex), bytes32(keyHex)]);
      if (returnValue === undefined) throw new ChainError("Zincirden dönüş değeri gelmedi.", txHash);
      const applied = scValToNative(returnValue);
      if (typeof applied !== "boolean") throw new ChainError("Zincirden beklenmeyen veri biçimi geldi.", txHash);
      return { txHash, applied };
    },

    async resolveChallenge(keyHex, labelIsUnfair) {
      const { txHash } = await write("resolve", [bytes32(keyHex), nativeToScVal(labelIsUnfair, { type: "bool" })]);
      return { txHash };
    },
  };
}
