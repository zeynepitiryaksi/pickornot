<p align="center">
  <img src="docs/assets/logo.png" alt="PickOrNot logo" width="140" />
</p>

<h1 align="center">PickOrNot</h1>

<p align="center"><b>Know before you pick up.</b></p>

<p align="center">
  <a href="https://pickornot.vercel.app"><img alt="Live demo" src="https://img.shields.io/badge/Live%20demo-pickornot.vercel.app-4F46E5?style=for-the-badge" /></a>
  <a href="https://stellar.expert/explorer/testnet/contract/CCLLRY4CYFQDLXYIEIVBUQ4SIEV25QKMNZMJ534RGNJCFNT4ANDBINSJ"><img alt="Contract on Stellar Expert" src="https://img.shields.io/badge/Contract-Stellar%20Expert-0F1115?style=for-the-badge&logo=stellar&logoColor=white" /></a>
</p>

<p align="center">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-Soroban%20contract-000000?logo=rust&logoColor=white" />
  <img alt="Stellar" src="https://img.shields.io/badge/Stellar-Testnet-7D00FF?logo=stellar&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" />
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white" />
  <img alt="Fastify" src="https://img.shields.io/badge/Fastify-000000?logo=fastify&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white" />
  <img alt="Tests" src="https://img.shields.io/badge/tests-300%2B%20passing-2EA44F" />
</p>

PickOrNot is a pay-per-lookup registry of spam and scam phone numbers, built on Stellar (Soroban smart contracts). Anyone can check an unknown number for a tiny fee. Anyone can report a scam or spam number and earn a share of every lookup. Bad reports are punished with money, not with moderation promises.

**Hackathon project. Testnet only, fake numbers only.**

## At a glance

| | |
|---|---|
| **Try it** | [pickornot.vercel.app](https://pickornot.vercel.app). You need the [Freighter](https://www.freighter.app) wallet on **Testnet**. Use fake numbers such as `+90 555 000 00 01`. |
| **Contract (Testnet)** | [`CCLLRY4C...INSJ`](https://stellar.expert/explorer/testnet/contract/CCLLRY4CYFQDLXYIEIVBUQ4SIEV25QKMNZMJ534RGNJCFNT4ANDBINSJ) |
| **Fees** | 0.1 XLM per lookup, 5 XLM deposit to report or challenge |
| **Why Stellar** | Cheap, fast payments make a 0.1 XLM pay-per-query model practical, and Soroban holds the escrow, the 80/20 split and the deposits on chain |

## Built with

| Layer | Technology |
|---|---|
| Smart contract | **Rust**, `soroban-sdk` 30, Soroban on Stellar Testnet |
| Server | **TypeScript**, Node 22, Fastify, `@stellar/stellar-sdk` |
| Web app | **TypeScript**, React 19, Vite, plain CSS (light and dark) |
| Wallet | Freighter |
| Hosting | Vercel (server and web as two projects) |
| Tests | `cargo test` (81), Vitest on the server (109) and the web app (111) |

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/assets/check.png" alt="Check a number" width="360" /><br /><sub><b>Check</b>: look up a number for 0.1 XLM</sub></td>
    <td align="center"><img src="docs/assets/report.png" alt="Report a number" width="360" /><br /><sub><b>Report</b>: lock 5 XLM, earn 80% of lookups</sub></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="docs/assets/earnings.png" alt="Earnings" width="360" /><br /><sub><b>Earnings</b>: withdraw your share and release deposits</sub></td>
  </tr>
</table>

## The problem

Scam and spam calls are everywhere, and the tools that fight them have trade-offs:

- Caller-ID apps depend on crowdsourced data, often paid by subscription, and are frequently criticised for how they handle people's contact lists and personal data.
- Reporting a scam number today earns nothing, so few people bother. Data stays thin.
- Nothing stops someone from reporting a legitimate number out of spite or for profit.

## The idea

| Role | What they do | What they get |
|---|---|---|
| **Checker** | Pays **0.1 XLM** to look up a number | Sees `Scam` / `Spam` and the report date. **No record found? The fee is refunded.** |
| **Tagger** | Locks a **5 XLM deposit** and reports a number | **80%** of every lookup fee for that number. Deposit returns after a 7-day challenge window. |
| **Challenger** | Locks a **5 XLM deposit** and disputes a report they believe is wrong | If the referee agrees: deposit back plus half of the tagger's deposit. If not: deposit lost. |
| **Platform** | Runs the server and referees disputes | 20% of every lookup fee, plus the rest of burned deposits. |

Wrong reports cost the tagger their deposit. False challenges cost the challenger theirs. Honest reporting is the profitable strategy.

## Privacy by design

- **No phone number and no plain hash is ever written on chain.** The chain only stores `HMAC-SHA256(secret, "pickornot:v1:" + E.164 number)` and, for payments, a one-time `nonce = SHA-256("pickornot:nonce:v1:" + E.164 + ":" + salt)` that hides the number behind a random 32-byte salt. The HMAC secret lives only on the server, so nobody can rebuild a number from chain data or enumerate numbers on chain.
- **No contact lists are collected**, and the app never reads the device address book.
- **No individuals' names or identities are tagged.** Only categories (`Scam`, `Spam`) for numbers. There is no name lookup of private people.
- **Result before payment is impossible.** The server verifies the escrowed payment on chain first, and a payment can never be reused.
- **A payment is bound to the number it was made for.** The nonce on chain is derived from the number and a random salt that only the payer's browser and the server see. Someone watching the chain cannot use another person's open escrow for their own number (see `docs/PAYMENT_FLOW.md`).
- Tagger addresses are never returned to people who look a number up.

## How it works

<p align="center"><img src="docs/assets/flow.png" alt="How a lookup works: the browser escrows the fee, the server verifies it and settles with the HMAC key, the contract pays out or refunds" width="900" /></p>

The same flow as plain text:

```
 Browser (React + Freighter)          Server (Node + TypeScript)            Soroban contract
 ───────────────────────────          ──────────────────────────           ──────────────────
 1. salt  = 32 random bytes
    nonce = SHA256("pickornot:nonce:v1:" + phone + ":" + salt)
    query(payer, nonce)      ───────────────────────────────────────────▶  fee held in escrow
 2. POST /api/lookup {phone, salt} ─▶ nonce = same formula (server side)
                                       checks escrow for that nonce on chain
                                       key = HMAC(secret, phone)
                                       settle_query(nonce, key) ─────────▶  label found:  80% tagger / 20% platform
                                                                            no label:     fee refunded
 3. ◀── { found, category } or { not_found, refunded }
```

The browser never receives the HMAC key from the API. Reporting (`submit_label` → `/api/tag` → `settle_label`) and challenging (`submit_challenge` → `/api/challenge` → `settle_challenge`) use the same escrow-then-settle pattern: the user locks money first, the server then applies it using the key.

Disputes are decided by the referee (a single admin account in v1) with a command-line tool that is deliberately **not** exposed over HTTP.

## Repository layout

| Folder | Contents |
|---|---|
| `contracts/` | Rust + `soroban-sdk` smart contract and its tests |
| `server/` | Node + TypeScript (Fastify): HMAC keys, payment verification, admin tools |
| `web/` | React + Vite app with Freighter wallet support (light and dark themes) |
| `docs/` | `RULES.md`, `PAYMENT_FLOW.md`, `TAGGING_FLOW.md`, `DISPUTES.md`, `API.md` |

## Run it locally

**You need:** Node 22.12+, Rust with the `wasm32v1-none` target, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli), and the [Freighter](https://www.freighter.app) browser wallet set to **Testnet** with a Friendbot-funded account.

### 1. Contract

```bash
cd contracts/pickornot
cargo test                 # unit tests
stellar contract build     # writes contracts/target/wasm32v1-none/release/pickornot.wasm
```

Deploy to Testnet from the repo root (use your own funded identity, here called `admin`):

```bash
NEW_ID=$(stellar contract deploy \
  --wasm contracts/target/wasm32v1-none/release/pickornot.wasm \
  --source admin --network testnet)

stellar contract invoke --id $NEW_ID --source admin --network testnet -- init \
  --admin <ADMIN_ADDRESS> --token <XLM_SAC_ADDRESS> \
  --deposit 50000000 --query_fee 1000000
```

Amounts are in stroops (1 XLM = 10,000,000). For a live demo you can shorten the 7-day challenge window with `init_with_window ... --window_secs 120` instead of `init`. Use that for demos only.

### 2. Server

```bash
cd server
cp ../.env.example .env    # then fill in CONTRACT_ID, HMAC_SECRET, ADMIN_SECRET_KEY
npm install
npm test
npm start                  # http://127.0.0.1:8787
```

`server/.env` holds secrets and is git-ignored. **Never commit it, and never paste its contents anywhere.** Generate the HMAC secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Web app

```bash
cd web
npm install
npm test
npm run dev                # http://localhost:5173, /api is proxied to the server
```

### 4. Referee commands (admin only)

```bash
cd server
npm run resolve -- "+905550001111" unfair   # report was wrong: removed, tagger deposit burned
npm run resolve -- "+905550001111" fair     # report stands: challenger deposit goes to the platform
```

## Using the app

1. **Check**: enter a number, confirm 0.1 XLM in Freighter, see the verdict.
2. **Report**: pick `Scam` or `Spam`, lock 5 XLM.
3. **Challenge**: dispute a report you know is wrong (not possible on your own report).
4. **Earnings**: withdraw your 80% share, and release deposits whose challenge window has passed.

## Smart contract surface

| Function | Who | Purpose |
|---|---|---|
| `init`, `init_with_window` | admin | One-time setup (`init_with_window` is for demos) |
| `query`, `settle_query` | payer, server | Escrow a lookup fee, then settle it with the key |
| `submit_label`, `settle_label` | tagger, server | Escrow a deposit, then write the label |
| `submit_challenge`, `settle_challenge` | challenger, server | Escrow a deposit, then mark the label as disputed |
| `resolve` | admin | Referee decision on a dispute |
| `claim`, `withdraw_platform` | tagger, admin | Withdraw earned fees |
| `deposits`, `release_all` | tagger | See and release deposits after the challenge window |
| `earnings`, `platform_earnings`, `get_*` | anyone | Read-only views |

## Honest limitations (v1)

- **The referee is a single admin account.** This is a central point of trust. A multi-referee or community-vote design is the natural next step.
- **Testnet and fake numbers only.** Not audited, not for real funds.
- The hosted demo runs the server as serverless functions on Vercel. Its in-memory rate limit and in-flight payment guard are per instance, so they are weaker than on a single long-running server.
- One report per number. A removed number cannot be re-reported yet.
- "Burned" deposits are not destroyed: half goes to the challenger, half to the platform.
- If the server fails to answer after a payment is confirmed, the fee can be charged without a result being shown. This is documented in `docs/API.md`.
- Whether a number is reported once or many times is public information on chain (as an HMAC key), and the lookup endpoint is rate limited. It is not a full defence against someone willing to pay to probe numbers.
- **The HMAC key becomes visible on chain after a settlement.** The server passes it as a parameter of `settle_query`, `settle_label` and `settle_challenge`, so anyone reading the chain can see the key of every number that has already been queried or reported, and can call the public `get_label(key)` for free. The paywall therefore protects numbers nobody has looked up yet, not numbers that were already settled. The key reveals no phone number, but it does reveal the label of that number. Closing this needs a contract change (for example a server-signed result), which is out of scope for v1.
- **Deploy web and server together.** Lookups, reports and challenges now send `{phone, salt}` instead of `{phone, nonce}`. An old web build against the new server (or the reverse) gets `400 invalid_request`. Redeploy both Vercel projects from the same commit.

## Out of scope

Native mobile app, incoming-call capture, own token, DAO governance, zero-knowledge proofs.

## Security rules

- Testnet only. Never put a mainnet key anywhere in this project.
- Secrets (`HMAC_SECRET`, `ADMIN_SECRET_KEY`, `.env`, wallet recovery phrases) never go to GitHub or into chat.
- Run `git status` before every commit and make sure `server/.env` is not listed.
