<div align="center">

<img src="brand/fallow.svg" width="96" alt="Fallow">

# Fallow

### A wallet shows you what you own. Nothing shows you what owning it is costing you.

**Paste any Hedera id. Fallow reads the public mirror node, prices what that id is losing a year
with the field behind every figure, and hands you the one transaction that fixes it — unsigned.**
It is an agent, not a website: it has its own Hedera account, sells the same survey to other agents
over x402, and publishes revenue and cost to a topic anyone can replay. A browser wallet cannot sign
a native Hedera staking change — so Fallow schedules it instead, and **all four `authorizeSchedule`
calls ever made on Hedera mainnet came through this project.**

![tests](https://img.shields.io/badge/tests-175%20passing-2E7D5B)
![verify](https://img.shields.io/badge/pnpm%20verify-81%20checks%20vs%20mainnet-2E7D5B)
![hedera](https://img.shields.io/badge/mirror%20·%20HCS%20·%20HIP--755-mainnet-2563EB)
![x402](https://img.shields.io/badge/x402-HBAR%20or%20USDC-C2762A)
![licence](https://img.shields.io/badge/licence-MIT-lightgrey)

🌐 [Live app](https://fallow-hedera.vercel.app) ·
📊 [Its own books](https://fallow-hedera.vercel.app/books) ·
📄 [Architecture](ARCHITECTURE.md) ·
💵 [Buy a scan](PAY.md) ·
✅ [Verify on-chain](#proven-on-mainnet)

</div>

---

## The problem

**Hedera pays you to stake. It does not tell you when it stops.**

Account [`0.0.8428337`](https://hashscan.io/mainnet/account/0.0.8428337) holds **17,177,968 HBAR**,
staked to node 2. Node 2 left the address book in July 2025, so it has earned **nothing since
22 July 2025** against the ~311,000 HBAR a year that balance should accrue — **about $16,000**, at
the rate Hedera published on 6 December 2026, which the live page re-reads on every load. The wallet
says *staked*. HashScan says *staked*. A reward is still shown as pending.

It is not one account. Swept across every mainnet account holding ≥100,000 HBAR on 2026-12-05:

|  | Accounts | HBAR |
| --- | ---: | ---: |
| Staked to a node **not in the address book** | 578 | 318,561,493 |
| Of those, on a node that **provably accrues zero** | 160 | 87,328,965 |
| Unstaked and **not** declining rewards | 10,206 | 611,239,319 / yr forgone |
| Account updates a person initiated, **network-wide, per day** | 115 | — |

A `CRYPTOUPDATEACCOUNT` cost a median 440,572 tinybar when that sweep was taken, so **fixing all ten
thousand costs about two dollars.** Nobody is fixing it because nobody is being told.
`pnpm verify:slow` re-counts the whole sweep against live mainnet.

## What Fallow is

Paste an id — account, token, NFT collection, contract or topic. Fallow works out which it is, reads
the mirror node, asks **26 questions**, and prices the ones whose arithmetic is defensible. Staking
is **six** of those twenty-six: an approval you signed once can still move your tokens, a token you
hold can be frozen under you or quietly take a bigger cut, rewards you earned lapse after 365 periods.

- **Every figure carries its evidence** — endpoint, field, value. A finding a reader cannot re-check
  by hand does not compile.
- **A finding that cannot be priced honestly is not priced.** It ships `flagged` with a required
  `whyNotCosted`.
- **The fix is handed over unsigned.** Staking fields are settable only by the account's own key, so
  Fallow could not take custody if it wanted to.
- **No oracle in the path.** HBAR→USD is Hedera's own `/network/exchangerate`, and the rate travels
  with every figure it produced.

One finding, exactly as the API returned it on 6 December 2026 — this is the whole contract:

```
dead-node-zero                                     costed · 311,679 HBAR / yr
  /accounts/0.0.8428337       staked_node_id       2
  /network/nodes              node 2 present       false
  /accounts/0.0.8428337       pending_reward       1374230720
  remedy                      set-staked-node  →   43
```

> 🔓 **Try it** — [fallow-hedera.vercel.app](https://fallow-hedera.vercel.app). No login, no wallet,
> nothing signed. The whole survey is `GET`, so a scan of an id you have never seen is exactly as
> valid as a scan of your own.

## How it works

One id, from a paste to an account that earns again.
**Amber is Fallow's code, blue is what happens on Hedera, green is an ending.**

```mermaid
flowchart TD
    A([paste any Hedera id<br/>no wallet · nothing signed]):::enter
    A --> B[detect · four mirror probes at once<br/>contract wins over account]:::ours
    B --> C[snapshot · balance · staking · rewards<br/>tokens · allowances — 13 GETs for the whole survey]:::ours
    C --> D[26 checks · pure<br/>no network, no clock, no signer]:::ours
    D --> E{can it be priced?}
    E -- no --> F([flagged or info · the field it<br/>came from, and no number]):::done
    E -- yes --> G[the one transaction that fixes it<br/>249 bytes · one field · unsigned]:::ours
    G --> H{what can the holder sign?}
    H -- Hedera wallet --> I[signs the bytes]:::hedera
    H -- MetaMask · Rabby --> J[Fallow books a ScheduleCreate<br/>and sets no admin key]:::ours
    J --> K[authorizeSchedule on 0x…016b<br/>from their own EOA · 0 HBAR · 36,512 gas used]:::hedera
    I --> L[CryptoUpdateAccount]:::hedera
    K --> L
    L --> M([staked_node_id changes ·<br/>the account earns again]):::done

    classDef ours fill:#C2762A,stroke:#8A5219,color:#FFFFFF
    classDef hedera fill:#2563EB,stroke:#1E40AF,color:#FFFFFF
    classDef done fill:#2E7D5B,stroke:#1D5740,color:#FFFFFF
    classDef enter fill:#3F3F46,stroke:#27272A,color:#FFFFFF
```

```bash
# the same survey as JSON — no key, no account
curl -s https://fallow-hedera.vercel.app/api/scan/0.0.8428337 \
  | jq '{hbar: .blueprint.annualHbar, rate: .blueprint.rateUsed, requests: .read.totalRequests}'
```

## Hedera, used end-to-end

Take any one of these away and the design stops working.

| Capability | What Fallow does with it | Live |
| --- | --- | --- |
| **Mirror Node REST** | Every figure on the site — 13 GETs and a pure reduction. No indexer, no database | [`/api/scan`](https://fallow-hedera.vercel.app/api/scan/0.0.8428337) |
| **Staking & address book** | The first product: a node that left, a node that is full, a reward about to lapse. Read from `/network/nodes`, **both pages** | [`/checks`](https://fallow-hedera.vercel.app/checks) |
| **Consensus Service** | The agent's ledger — `FINDING · BATCH · REVENUE · COST · WATCH · RECEIPT · POLICY`, one line each, under 1024 bytes | [topic `0.0.10975851`](https://hashscan.io/mainnet/topic/0.0.10975851) |
| **Schedule Service · HIP-755** | A browser wallet authorises a native staking fix it could never sign | [calls to `0x…016b`](https://mainnet-public.mirrornode.hedera.com/api/v1/contracts/0.0.363/results) |
| **x402** | The paid survey, priced in **HBAR** — which x402 will not do from a dollar price | [`@fallow/x402`](packages/fallow-x402) |
| **HTS token powers** | `freeze_key`, `wipe_key`, `fee_schedule_key` and custom fees, for every token an account holds | 11 of the 26 checks |
| **Exchange rate** | The only USD conversion anywhere, printed with the figure it made | `rateUsed` |

## Proven on mainnet

Everything below is **Hedera mainnet**; there is no testnet deployment of this project. Read on
**6 December 2026** — these move with every sale, and the `curl` under the table recomputes all of
them from the chain.

|  |  |
| --- | --- |
| Agent account | [`0.0.10975841`](https://hashscan.io/mainnet/account/0.0.10975841) — **364,012,586** tinybar received, **456,819,908** paid |
| Payers that are **not** ours | **5** — `0.0.10890485` `0.0.10975876` `0.0.10976507` `0.0.10978451` `0.0.10978554` |
| Messages on the topic | **25**, sequence 1 to 25, **0** unreadable |
| Findings · batches · watches | **14** `FINDING` · **4** `BATCH` roots · **5** `WATCH`, 3 still live |
| Staking fixes applied **through a schedule** | **3**, every one executed by Hedera, no admin key on any |
| `authorizeSchedule` calls on all of mainnet | **4** — every one made through this project |
| Spent building and running it | **4.568 ℏ**, of which **1.398 ℏ** is one-off setup |

The track's five requirements, each computed from the chain rather than asserted here:

|  | Requirement | Evidence | |
| --- | --- | --- | --- |
| §1 | Own account that earns and spends | 364,012,586 received · 456,819,908 paid | ✅ |
| §2 | Revenue from counterparties other than the builder | 172,427,015 tinybar from **5 payers** | ✅ |
| §3 | Pays for at least one of its own inputs | 456,819,908 tinybar paid, measured on the chain | ✅ |
| §4 | Revenue and cost ledger viewable on HashScan | 25 messages, sequence 1 to 25 | ✅ |
| §5 | Keeps running without top-ups | net **−92,807,322** tinybar | ❌ |

**§5 is the only one not green, and `/api/books` says so on every read.** Of the 4.568 ℏ ever spent,
1.398 ℏ is one-off setup — the topic and the accounts, paid once. Against the remaining 3.170 ℏ of
operating spend the 3.640 ℏ received is **+0.470 ℏ**, so the work pays for itself and the cost of
coming into existence does not yet. About **five more paid surveys** close it. Marking it green
today would mean dropping setup out of cost, on a project whose whole argument is that a figure you
cannot check is worth nothing.

```bash
# the same five, recomputed from the chain while you watch
curl -s https://fallow-hedera.vercel.app/api/books \
  | jq '.solvency.qualifications[] | {requirement, met, evidence}'
```

### Signing the fix from a browser wallet

A staking fix is a native `CRYPTOUPDATEACCOUNT` and **there is no EVM representation of one on
mainnet** — verified with a control, not assumed:

```
eth_getCode 0x…016a   -> 0x      HIP-1522, the staking precompile
eth_getCode 0x…0167   -> 0xfe    HTS, which does exist
bad selector on 0x167 -> CONTRACT_EXECUTION_EXCEPTION
```

A precompile that exists returns `0xfe` and reverts; one that does not returns empty. So MetaMask
and Rabby could buy a reading here and **could not sign the fix they were shown** — and the only
wallets that could were Hedera-native, one of which (HashPack) reads Blockaid, which returns
`DRAINER` for every `*.vercel.app` subdomain tried.

**A fix does not have to be signed. It can be scheduled.** Fallow wraps the identical transaction in
a `ScheduleCreate`, pays for it, and sets **no admin key** — so it cannot alter or cancel what it
booked, and the `transaction_body` is public before the holder approves. The holder then sends one
ordinary EVM transaction with 36 bytes of calldata.

| | |
| --- | --- |
| Schedule created | [`0.0.10978616`](https://hashscan.io/mainnet/schedule/0.0.10978616) — creator `0.0.10975841`, `admin_key: null` |
| Holder authorised it | `authorizeSchedule(address)` from their own EOA — **36,512 gas**, returned `22` (SUCCESS) |
| Hedera executed it | [`0.0.10975841-1796509115-304727783`](https://mainnet-public.mirrornode.hedera.com/api/v1/transactions/0.0.10975841-1796509115-304727783) — `CRYPTOUPDATEACCOUNT`, `scheduled: true` |
| The account changed | `0.0.10978451` · `staked_node_id` `null` → **43** |

`authorizeSchedule` had been called **zero** times on mainnet before this; the docs describe it as
signing *"with a ContractKey … of the calling contract"*, which reads as contract-only. The other
candidate, `signSchedule`, is what all four prior mainnet callers used and needs a raw secp256k1
signature over `keccak256(shard‖realm‖num)` with **no EIP-191 prefix** — which is `eth_sign`, and
Rabby and MetaMask disable it. Run `pnpm prove:schedule` to make one yourself.

## Architecture

Five packages and one Next.js app. **No database, no indexer, no queue** — the HCS topic is the
store and the mirror node is the audit.

```mermaid
flowchart LR
    subgraph ACT[Anyone can act]
        direction TB
        H1[🌐 Browser<br/>no account]
        H2[🤖 x402 agent<br/>pays $0.01]
        H3[👛 Wallet<br/>Hedera or EVM]
    end

    subgraph FAL[Fallow · no database]
        direction TB
        WEB[fallow-web<br/>Next.js · the site<br/>and both APIs]
        MIR[mirror<br/>reads the chain,<br/>nothing else]
        CORE[core<br/>26 checks<br/>pure, no signer]
        TX[tx<br/>remedy → unsigned<br/>bytes · holds no key]
        AG[agent<br/>records · replay<br/>books · the watch]
    end

    subgraph HED[Hedera mainnet]
        direction TB
        MN[(Mirror Node<br/>every read)]
        HCS[Consensus Service<br/>topic 0.0.10975851]
        HSS[Schedule Service<br/>holds the schedule · and HIP-755<br/>authorizeSchedule at 0x…016b]
        ACC[Agent account<br/>0.0.10975841]
    end

    H1 -->|paste an id| WEB
    H2 -->|402, settled before the work| WEB
    H2 -->|Blocky402 settles it<br/>and pays the Hedera fee| ACC
    WEB --- MIR --- CORE
    WEB --- TX
    WEB --- AG
    MIR -->|13 GETs| MN
    AG -->|writes records| HCS
    TX -->|unsigned bytes| H3
    WEB -->|native ScheduleCreate<br/>no admin key| HSS
    H3 -->|authorizeSchedule| HSS
    HSS -->|executes the scheduled<br/>CryptoUpdateAccount| MN
    HCS -.->|replayed through| MN

    classDef ours fill:#C2762A,stroke:#8A5219,color:#FFFFFF
    classDef hedera fill:#2563EB,stroke:#1E40AF,color:#FFFFFF
    classDef enter fill:#3F3F46,stroke:#27272A,color:#FFFFFF
    class WEB,MIR,CORE,TX,AG ours
    class MN,HCS,HSS,ACC hedera
    class H1,H2,H3 enter
```

`core` imports neither SDK lineage, so the finding logic cannot reach a signer and is testable over
recorded mainnet snapshots. `tx` is the only package that touches `@hiero-ledger/sdk`, and it holds
no key. Bytes are built server-side because wallet-connect peer-pins the SDK at 2.79.0 while
`@x402/hedera` pins 2.90.1 — the browser only ever handles base64.

## The two products

| | Who pays | Price | How |
| --- | --- | --- | --- |
| **Survey**, on the page | nobody | free | the read side costs nothing and the fix is the point |
| `GET /api/v1/scan/{id}` | agents | **$0.01** | x402 `exact` — HBAR (`asset 0.0.0`) or USDC, buyer picks |
| **Watch**, 30 days | people | **$0.01** | a wallet transfer; the register is replayed from the topic |

The watch exists because **node death happens once, dilution is continuous**: on 5 December 2026
five of thirty-one nodes paid below the cap, node 20 at `reward_rate_start` 2401 against 4967 with
930,662,699 HBAR elected to it. [`/watch`](https://fallow-hedera.vercel.app/watch) recomputes that
from `/network/nodes` on every load rather than printing a constant.

**What was bought is settled inside the payment, not in a request.** A Hedera wallet carries
`fallow:watch:<target>` in the memo; an EVM transfer has nowhere to put one, so the amount carries
it — a survey is 19,158,557 tinybar and a watch is 19,158,558, and that one tinybar is the
instruction. Both rails read one definition, [`sales.ts`](packages/fallow-agent/src/sales.ts).

## Tech stack

- **Runtime** — TypeScript · Node 23 · pnpm workspace · no build step
- **Hedera** — Mirror Node REST · Consensus Service · Schedule Service (HIP-755) · staking and the
  address book · HTS token powers · `/network/exchangerate`
- **Payments** — `@x402/core` 2.33.0 · `@x402/hedera` 2.33.0 · Blocky402 facilitator · settled
  **before** the work, so a replay buys nothing and no replay table is needed
- **Signing** — `@hiero-ledger/sdk` 2.90.1, server-side only · HIP-820
  `hedera_signAndExecuteTransaction` · `authorizeSchedule` on `0x…016b`
- **Front end** — Next.js 16 · React 19 · React Server Components · no chain library and no wallet
  SDK in the bundle · money routes `force-dynamic`
- **Quality** — **175 tests**, offline, over snapshots recorded from mainnet · **81 live checks** in
  `verify/`, non-zero exit on divergence

## Security notes

- **No custody is possible, not merely declined** — staking fields need the account's own key.
- **Settlement precedes the work**, so a replayed x402 payment buys nothing.
- **A guessable `Idempotency-Key` is refused** — honouring one would hand a buyer's paid answer to
  whoever guessed it, and ignoring it would quietly charge them twice.
- **A payment is checked against the chain** — `/api/pay/claim` reads the transaction and checks
  success, credit, amount, the memo naming the id, and recency.
- **The schedule route is capped globally** at twelve an hour, counted from the chain.
- **`nodeAccountIds` has no default** — it once defaulted to a list containing `0.0.5`, node 2's.
- **The cron route refuses to run without `CRON_SECRET`.**

## Known limits

- **§5 is not met today** — see above; `/api/books` reports it `false` on every read.
- **The watch does not notify you.** It publishes a verifiable daily check; reporting a *change*
  needs the previous observation stored, and a Merkle root cannot be read back into it.
- **A contract's staking fix cannot be scheduled this way** — it is a `ContractUpdate`. The unsigned
  bytes still work.
- **Token coverage is bounded** — 25 associations read, ten checked in detail, and the page says so.

## Repository layout

```
apps/fallow-web/     the site, the free JSON survey, the paid x402 endpoint, /books
packages/
  fallow-mirror/     reads Hedera and nothing else — detection, snapshots, pagination
  fallow-core/       snapshot → 26 checks → priced findings. Pure: no network, no signer
  fallow-tx/         RemedySpec → unsigned bytes. The only package touching the SDK
  fallow-agent/      record codec · topic replay · books · spend policy · the watch
  fallow-x402/       prices a call in HBAR, which x402 will not do from a dollar price
scripts/             the agent's own operations, one command each, plus five on-chain proofs
verify/              re-checks the specification against live mainnet, claim by claim
```

[`ARCHITECTURE.md`](ARCHITECTURE.md) — the full spec; **§16 lists 46 things this project got wrong**
and how each was caught. [`BUSINESS.md`](BUSINESS.md) — what it charges and what it costs.
[`PAY.md`](PAY.md) — buy a scan in sixty seconds.

## Build and run

Requires **Node 23+**. No build step; the tests need no network and no key.

```bash
git clone https://github.com/Madhav-Gupta-28/Fallow && cd Fallow && pnpm install

pnpm test                        # 175 tests, offline, over recorded mainnet snapshots
pnpm --filter @fallow/web dev    # the site, on :3000
pnpm verify                      # 81 checks against live mainnet (needs python3)
```

<details>
<summary>Buy a scan for $0.01 — one file, no clone</summary>

```bash
mkdir fallow-pay && cd fallow-pay && npm init -y
npm i @x402/core@2.33.0 @x402/hedera@2.33.0 @hiero-ledger/sdk@2.90.1
curl -O https://fallow-hedera.vercel.app/pay.mjs
HEDERA_ACCOUNT=0.0.you HEDERA_KEY=0x... node pay.mjs 0.0.8428337
```

The facilitator pays the Hedera fee, so $0.01 is the whole cost, and your payment then appears in
Fallow's books flagged **external**. Full walkthrough in [`PAY.md`](PAY.md).

</details>

<details>
<summary>Prove each claim yourself, against mainnet</summary>

```bash
pnpm prove:schedule    # create a real schedule and print the authorizeSchedule call to make
pnpm prove:memoless    # a watch bought over the EVM rail, bound by the amount alone
pnpm prove:browser     # the browser payment path, end to end
pnpm prove:unsigned    # decode the fix bytes and show they touch exactly one field
pnpm prove:retry       # pay once, retry, get the answer and no second charge
pnpm verify:slow       # re-count the whole ≥100,000 HBAR population sweep
```

</details>

## Roadmap

- **Alerting, properly.** Store the previous observation so a pass reports what *changed*, not only
  that it looked. One record type and a read — and the difference between a check and a service.
- **Price the scheduled fix above its cost.** A `ScheduleCreate` is ~22.5M tinybar and a survey
  earns 19.2M, so the convenience is rate-limited instead of priced.
- **Reach the 578.** Every account on a dead node is a transaction Fallow can already build.
  Reaching them is outreach, not engineering.
- **More of the twenty-six, priced.** Four checks carry a dollar figure today; allowances and token
  powers are flagged because the loss is real and the arithmetic is not yet defensible.

## Licence

[MIT](LICENSE).

<div align="center">

🌐 [Live app](https://fallow-hedera.vercel.app) ·
📊 [Its own books](https://fallow-hedera.vercel.app/books) ·
📄 [Architecture](ARCHITECTURE.md) ·
💵 [Buy a scan](PAY.md)

</div>
