import { API_BASE } from "./constants";

export interface PublicConfig {
  network: string;
  contractId: string;
  rpcUrl: string;
  networkPassphrase: string;
}

export type LookupResult =
  | { status: "found"; category: "Spam" | "Scam"; labeledAt: number }
  | { status: "not_found"; refunded: true };

export type TagResult = { status: "added" } | { status: "already_labeled"; refunded: true };

export type ChallengeResult = { status: "challenged" } | { status: "not_challengeable"; refunded: true };

export type ApiErrorKind =
  | "invalid_phone"
  | "invalid_nonce"
  | "payment_not_found"
  | "payment_already_used"
  | "rate_limited"
  | "chain_error"
  | "network"
  | "unknown";

export class ApiError extends Error {
  constructor(
    public kind: ApiErrorKind,
    message: string,
    public status = 0,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Fetch = typeof fetch;

const KNOWN: ApiErrorKind[] = [
  "invalid_phone",
  "invalid_nonce",
  "payment_not_found",
  "payment_already_used",
  "rate_limited",
  "chain_error",
];

function kindFrom(status: number, code: unknown): ApiErrorKind {
  if (typeof code === "string" && (KNOWN as string[]).includes(code)) return code as ApiErrorKind;
  if (status === 402) return "payment_not_found";
  if (status === 409) return "payment_already_used";
  if (status === 429) return "rate_limited";
  if (status === 502) return "chain_error";
  return "unknown";
}

async function request(path: string, init: RequestInit | undefined, f: Fetch, base: string) {
  let res: Response;
  try {
    res = await f(`${base}${path}`, init);
  } catch {
    throw new ApiError("network", "Could not reach the server.");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* gövde JSON değil */
  }
  if (!res.ok) {
    const b = (body ?? {}) as { error?: unknown; message?: unknown };
    throw new ApiError(
      kindFrom(res.status, b.error),
      typeof b.message === "string" ? b.message : `Request failed (${res.status}).`,
      res.status,
    );
  }
  return body;
}

export async function fetchConfig(f: Fetch = fetch, base = API_BASE): Promise<PublicConfig> {
  const b = (await request("/api/config", undefined, f, base)) as Partial<PublicConfig> | null;
  if (!b || !b.contractId || !b.rpcUrl || !b.networkPassphrase) {
    throw new ApiError("unknown", "Server sent an unexpected configuration.");
  }
  return { network: b.network ?? "testnet", contractId: b.contractId, rpcUrl: b.rpcUrl, networkPassphrase: b.networkPassphrase };
}

export async function lookup(phone: string, nonce: string, f: Fetch = fetch, base = API_BASE): Promise<LookupResult> {
  const b = (await request(
    "/api/lookup",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, nonce }) },
    f,
    base,
  )) as { status?: string; category?: string; labeledAt?: number } | null;

  if (b?.status === "found" && (b.category === "Scam" || b.category === "Spam") && typeof b.labeledAt === "number") {
    return { status: "found", category: b.category, labeledAt: b.labeledAt };
  }
  if (b?.status === "not_found") return { status: "not_found", refunded: true };
  throw new ApiError("unknown", "Server sent an unexpected answer.");
}

export async function tag(phone: string, nonce: string, f: Fetch = fetch, base = API_BASE): Promise<TagResult> {
  const b = (await request(
    "/api/tag",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, nonce }) },
    f,
    base,
  )) as { status?: string } | null;

  if (b?.status === "added") return { status: "added" };
  if (b?.status === "already_labeled") return { status: "already_labeled", refunded: true };
  throw new ApiError("unknown", "Server sent an unexpected answer.");
}

export async function challenge(phone: string, nonce: string, f: Fetch = fetch, base = API_BASE): Promise<ChallengeResult> {
  const b = (await request(
    "/api/challenge",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone, nonce }) },
    f,
    base,
  )) as { status?: string } | null;

  if (b?.status === "challenged") return { status: "challenged" };
  if (b?.status === "not_challengeable") return { status: "not_challengeable", refunded: true };
  throw new ApiError("unknown", "Server sent an unexpected answer.");
}
