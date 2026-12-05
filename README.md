<div align="center">

# 🌾 Fallow

### Your Hedera account can lose money while nothing looks wrong.

**A wallet shows you what you own. Nothing shows you what owning it is costing you.**
Paste any Hedera id — an account, a token, an NFT collection, a contract, a topic — and Fallow
tells you what that id is losing in dollars a year, prints the mirror-node field behind every
figure, and hands you the one transaction that fixes it. **Unsigned.** It never holds your key
and never submits anything on your behalf.

![tests](https://img.shields.io/badge/tests-175%20passing-2E7D5B)
![verify](https://img.shields.io/badge/pnpm%20verify-81%20checks%20vs%20live%20mainnet-2E7D5B)
![hedera](https://img.shields.io/badge/Hedera-mainnet-2563EB)
![x402](https://img.shields.io/badge/paid-x402%20·%20HBAR%20or%20USDC-C2762A)
![licence](https://img.shields.io/badge/licence-MIT-lightgrey)

🌐 [**Live app**](https://fallow-hedera.vercel.app) ·
📊 [**Its own books**](https://fallow-hedera.vercel.app/books) ·
📄 [**Architecture**](ARCHITECTURE.md) ·
💵 [**Buy a scan**](PAY.md) ·
✅ [**Verify on-chain**](#proven-on-mainnet)

</div>

---

## For judges — Hedera · Agentic Markets · Most Profitable Agent

|  |  |
| --- | --- |
| **Try it, no wallet** | [`/scan/0.0.8428337`](https://fallow-hedera.vercel.app/scan/0.0.8428337) — an account losing **311,429 HBAR a year** that nobody has told |
| **Its own books** | [`/books`](https://fallow-hedera.vercel.app/books) — every figure replayed from a public HCS topic, not asserted by this server |
| **Agent account** | [`0.0.10975841`](https://hashscan.io/mainnet/account/0.0.10975841) — earns, spends, and stakes to node 43 |
| **HCS topic** | [`0.0.10975851`](https://hashscan.io/mainnet/topic/0.0.10975851) — 25 messages, the whole ledger |
| **Paid endpoint** | `GET /api/v1/scan/{id}` → **402**, then HBAR or USDC over x402. Settles *before* it works |
| **Real buyers** | **5 payers that are not ours** have paid this agent, on mainnet |
| **The novel bit** | A browser wallet **cannot** sign a Hedera staking fix. Fallow schedules it instead — all **4** `authorizeSchedule` calls ever made on Hedera mainnet were made through this project ([§ Signing the fix](#signing-the-fix-from-a-browser-wallet)) |
| **Check every claim** | `pnpm test` → 175 offline · `pnpm verify` → 81 checks against live mainnet, non-zero exit on divergence |
| **What is not true yet** | Qualification §5 reads **false** today, and the endpoint says so. [§ The five qualifications](#the-five-qualifications) |

---

## The problem

**Hedera pays you to stake. It does not tell you when it stops.**

Account [`0.0.8428337`](https://hashscan.io/mainnet/account/0.0.8428337) holds **17,177,968 HBAR**.
It is staked to node 2. Node 2 is not in Hedera's address book — it left in July 2025 — so the
account has earned **nothing** since **22 July 2025**, against the ~311,000 HBAR a year that
balance should accrue.

Nothing tells the holder. The wallet says *staked*. HashScan says *staked*. A reward is still
shown as pending. The rewards just stopped.

```bash
curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/accounts/0.0.8428337" \
  | jq '{balance: .balance.balance, staked_node_id, pending_reward}'

curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/network/nodes?node.id=eq:2" \
  | jq '.nodes | length'      # 0 — the node does not exist
```

**And it is not one account.** Swept across every mainnet account holding ≥100,000 HBAR
on 2026-12-05, converted at `$0.045000`:

| What we counted | Accounts | HBAR |
| --- | ---: | ---: |
| Staked to a node **not in the address book** | **578** | 318,561,493 |
| Of those, on a node that **provably accrues zero** | **160** | 87,328,965 |
| Unstaked and **not** declining rewards | **10,206** | forgoing 611,239,319 / yr |
| Account updates a person actually initiated, **network-wide, per day** | **115** | — |

Ten thousand accounts in a correctable state, and 115 account updates a day across the whole
network. A `CRYPTOUPDATEACCOUNT` cost a median 440,572 tinybar when that sweep
was taken, so **fixing all ten thousand costs about two dollars.** Nobody is fixing it because nobody is being told.

`pnpm verify:slow` re-counts the whole sweep against live mainnet and prints the drift.

---

## What Fallow is

**A surveyor that gets paid, and pays its own way.**

Paste an id. Fallow works out what it is, reads Hedera's public mirror node, asks
**26 questions** of what it finds, and prices the ones whose arithmetic is defensible.
Every finding carries the **endpoint, field and value** it was decided from, so a figure can be
checked against the chain without trusting this repository.

- **Staking is only six of the twenty-six.** An approval you signed once can still move your
  tokens. A token you hold can be frozen under you, or quietly take a bigger cut. Rewards you
  already earned expire after 365 periods. Fallow reads all of it.
- **A finding that cannot be priced honestly is not priced.** It ships as `flagged` with a
  required `whyNotCosted`, saying *this is wrong and we cannot yet tell you by how much*.
- **The fix is handed over unsigned.** Fallow builds the bytes and your wallet signs them, or
  you decline. Staking fields are settable only by a transaction signed with the account's own
  key, so Fallow could not take custody if it wanted to.
- **It is an agent, not a website.** It has its own Hedera account, sells to other agents over
  x402, pays for its own inputs, and publishes revenue and cost to a public topic that anyone
  can replay.

> 🔓 **Try it** — [fallow-hedera.vercel.app](https://fallow-hedera.vercel.app). No login, no
> wallet, nothing signed. The whole survey is `GET` requests against Hedera's public mirror
> node, so a scan of an id you have never seen is exactly as valid as a scan of your own.

---

## How it works

One id, from a paste to an account that earns again.
**Amber is Fallow's own code, blue is Hedera doing the work, green is an ending, red is a refusal.**

```mermaid
flowchart TD
    P([👤 A person pastes an id<br/>no wallet · nothing signed · free]):::enter
    Q([🤖 An agent calls<br/>GET /api/v1/scan/:id]):::enter

    Q --> Q1[402 Payment Required + a quote it can read<br/>19,158,557 tinybar of HBAR<br/>or 10,000 units of USDC — the buyer picks]:::ours
    Q1 --> Q2[Blocky402 settles the transfer<br/>and pays the Hedera fee itself]:::hedera
    Q2 --> Q3{settled?}
    Q3 -- no, or a replay --> QR[no scan is performed<br/>settlement comes BEFORE the work,<br/>so a replayed payment buys nothing]:::refuse

    P --> B
    Q3 -- yes --> B

    B[detect — four mirror probes at once<br/>/contracts · /tokens · /topics · /accounts?transactions=false<br/>a contract is also an account, so contract wins on precedence]:::ours
    B --> C[snapshot — only the reads this kind needs<br/>balance · staking · rewards · held tokens · 3 allowance lists<br/>+ the address book, both pages, and /network/exchangerate]:::ours
    C --> D[buildBlueprint — the 26 checks<br/>pure: no network, no clock, no signer, no key<br/>every finding carries endpoint · field · value]:::ours
    D --> E{is any finding costed?}

    E -- no --> F([flagged or info — stated with the field<br/>it came from, and deliberately no number]):::done
    E -- yes --> G[priced in HBAR per year, converted at the rate<br/>just read, which is printed beside it]:::ours
    G --> H{what can the holder sign with?}

    H -- a Hedera wallet --> I[GET /api/fix/:id → unsigned TransactionList<br/>free, 249 bytes, one account field]:::ours
    I --> J[hedera_signAndExecuteTransaction<br/>the holder's own key, the holder's own submit]:::hedera

    H -- a browser wallet, MetaMask or Rabby --> K[POST /api/fix/:id/schedule<br/>Fallow pays the ScheduleCreate and sets no admin key,<br/>so it cannot alter or cancel what it just booked]:::ours
    K --> L[the holder sends authorizeSchedule address<br/>to 0x…016b from their own EOA<br/>0 HBAR of value · 36,512 gas · no blind signing]:::hedera

    H -- neither --> X([copy the bytes and sign them anywhere<br/>they cost Fallow nothing and always work]):::done

    J --> M[Hedera applies the CryptoUpdateAccount]:::hedera
    L --> M
    M --> N([staked_node_id changes · the account earns again]):::done

    Q3 -- yes --> R[a REVENUE record goes on the HCS topic<br/>payer, amount and the asset actually paid in]:::ours
    R --> S([/books reduces it, and anyone can replay the same topic<br/>and get the same number without this server running]):::done

    classDef ours fill:#C2762A,stroke:#8A5219,color:#FFFFFF
    classDef hedera fill:#2563EB,stroke:#1E40AF,color:#FFFFFF
    classDef done fill:#2E7D5B,stroke:#1D5740,color:#FFFFFF
    classDef refuse fill:#A33A3A,stroke:#7A2626,color:#FFFFFF
    classDef enter fill:#3F3F46,stroke:#27272A,color:#FFFFFF
```

Measured against mainnet: a cold survey of an account is **13 GET requests** to Hedera's public
mirror node and answers in about a second warm. Nothing is written, so a survey of an id you do
not own is exactly as valid as a survey of one you do.

```bash
# the same survey, as JSON, no key and no account needed
curl -s https://fallow-hedera.vercel.app/api/scan/0.0.8428337 \
  | jq '{usd: .blueprint.annualUsd, hbar: .blueprint.annualHbar, rate: .blueprint.rateUsed,
         findings: [.blueprint.findings[].id], requests: .read.totalRequests}'
```

---

## What you would normally have to trust

A tool that tells you what you are losing normally asks you to trust six things. Each row
removes one.

| You'd normally trust | Fallow | Where |
| --- | --- | --- |
| 📊 **The dashboard's number** | Every finding prints the endpoint, field and value it was decided from. A finding a reader cannot re-check by hand does not compile | `Evidence` is required on `Finding` |
| 🔑 **That it does not hold your key** | It *cannot*. Staking fields are settable only by the account's own key, and the package that builds bytes imports no signer | [`@fallow/tx`](packages/fallow-tx) |
| 🏦 **The seller's revenue claim** | The books are a replay of a public topic, reconciled line by line against the mirror node | [`/books`](https://fallow-hedera.vercel.app/books) |
| 🔮 **A price oracle** | There is none in the path. HBAR→USD is Hedera's own `/network/exchangerate`, and the rate travels with every figure it produced | `rateUsed` on every costed finding |
| ⏰ **That the daily check happened** | Each pass commits a Merkle root over every observation to the topic, so "no news" is distinguishable from "nobody looked" | `BATCH` records |
| ✍️ **That the fix does what it says** | The schedule's `transaction_body` is public on the mirror node **before** you authorise it, and Fallow set no admin key on it | `admin_key: null`, on every one |

---

## Hedera, used end-to-end

Take any one of these away and the design stops working.

| Capability | What Fallow does with it | Live |
| --- | --- | --- |
| **Mirror Node REST** | Every figure on the site. No indexer, no database, no cache of record — 13 GETs and a pure reduction | [`/api/scan/0.0.8428337`](https://fallow-hedera.vercel.app/api/scan/0.0.8428337) |
| **Staking & the address book** | The whole first product: a node that left, a node that is full, a reward about to lapse. Read from `/network/nodes`, **both pages** | [`/checks`](https://fallow-hedera.vercel.app/checks) |
| **Consensus Service** | The agent's ledger. `FINDING · BATCH · REVENUE · COST · WATCH · RECEIPT · POLICY`, one line each, under 1024 bytes | [topic `0.0.10975851`](https://hashscan.io/mainnet/topic/0.0.10975851) |
| **Schedule Service · HIP-755** | A browser wallet authorises a native staking fix it could never sign, through `0x…016b` | [`0.0.363`](https://hashscan.io/mainnet/contract/0.0.363) |
| **x402 on Hedera** | The paid survey, priced in **HBAR** — which x402 will not do from a dollar price | [`@fallow/x402`](packages/fallow-x402) |
| **HTS token powers** | `freeze_key`, `wipe_key`, `fee_schedule_key` and custom fees, read for every token an account holds | 11 of the 26 checks |
| **Exchange rate** | The only USD conversion anywhere, from `/network/exchangerate`, printed with the figure it made | `rateUsed` |

---

## Proven on mainnet

Everything below is **Hedera mainnet**. There is no testnet deployment of this project.

| | |
| --- | --- |
| Agent account | `0.0.10975841` — **364,012,586** tinybar received, **456,819,908** paid |
| Payers that are **not** ours | **5** — `0.0.10890485`, `0.0.10975876`, `0.0.10976507`, `0.0.10978451`, `0.0.10978554` |
| Messages on the topic | **25**, sequence 1 to 25, **0** unreadable |
| Watches sold and recorded | **5** `WATCH` records, 3 still live |
| Findings published | **14**, plus **4** `BATCH` roots |
| Staking fixes applied **through a schedule** | **3**, every one executed by Hedera, no admin key on any |
| Of those, authorised from an **ordinary EVM browser wallet** | **1** — Rabby, `0xd64c…c0e4` = `0.0.10978451` |
| `authorizeSchedule` calls on all of Hedera mainnet | **4** — every one of them made through this project |
| Spent building and running all of it | **4.568 ℏ**, of which **1.398 ℏ** is one-off setup |

```bash
# count them yourself — no key, no account, no clone
curl -s https://fallow-hedera.vercel.app/api/books \
  | jq '.solvency.qualifications[] | {requirement, met, evidence}'

curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/topics/0.0.10975851/messages?limit=100" \
  | jq '[.messages[] | (.message|@base64d)] | length'
```

### Signing the fix from a browser wallet

A staking fix is a native `CRYPTOUPDATEACCOUNT`, and **there is no EVM representation of one on
mainnet.** Verified rather than assumed, with a control:

```
eth_getCode 0x…016a   -> 0x      HIP-1522, the staking precompile
stakeToNode call      -> 0x      empty, not a revert
eth_getCode 0x…0167   -> 0xfe    HTS, which does exist
bad selector on 0x167 -> CONTRACT_EXECUTION_EXCEPTION
```

A precompile that exists returns `0xfe` and reverts on a bad call; one that does not returns
empty. So MetaMask and Rabby could buy a reading here and **could not sign the fix they were
shown**, and the only wallets that could were Hedera-native — one of which, HashPack, reads
Blockaid, which returns `DRAINER` for every `*.vercel.app` subdomain tried.

**A fix does not have to be signed directly. It can be scheduled.** Fallow wraps the identical
transaction in a `ScheduleCreate` and pays for it; the holder then authorises it through the
Hedera Schedule Service at `0x…016b`, which **is** live. That is one ordinary EVM transaction
with 36 bytes of calldata — no `eth_sign`, no blind signing, no Hedera wallet.

| | |
| --- | --- |
| Schedule created | [`0.0.10978616`](https://hashscan.io/mainnet/schedule/0.0.10978616) — creator `0.0.10975841`, **`admin_key: null`** |
| Holder authorised it | `authorizeSchedule(address)` from their own EOA — **36,512 gas**, SUCCESS, returned `22` |
| Hedera executed it | `0.0.10975841-1796509115-304727783` — `CRYPTOUPDATEACCOUNT`, `scheduled: true`, **SUCCESS** |
| The account changed | `0.0.10978451` · `staked_node_id` `null` → **43** |

`authorizeSchedule` had been called **zero** times on mainnet before this, and the docs describe
it as signing *"with a ContractKey … of the calling contract"*, which reads as contract-only.
The other candidate, `signSchedule`, is what all four prior mainnet callers used and is closed to
these wallets: its signature map needs a raw secp256k1 signature over
`keccak256(shard‖realm‖num)` with **no EIP-191 prefix** — recovered from one of those real calls
by testing candidates against that caller's published public key — which is `eth_sign`, and
Rabby and MetaMask disable it.

**What Fallow can do with the schedule: pay for it.** No admin key is set, so it cannot alter or
cancel one, and an unauthorised schedule simply expires. The `transaction_body` is public on the
mirror node before the holder approves, so they read what they are agreeing to instead of signing
opaque bytes.

```bash
pnpm prove:schedule        # creates one against mainnet and prints the call to make
```

A `ScheduleCreate` costs Fallow about a cent and the survey is free, so the route reuses a
pending schedule for the same account and finding, and refuses past **twelve an hour** —
a public endpoint that spends has to have a ceiling, and the unsigned bytes from `/api/fix`
cost nothing and always work.

---

## Architecture

Five packages and one Next.js app. **No database, no indexer, no queue, and no state this
project keeps privately** — the HCS topic is the store, and the mirror node is the audit.

```mermaid
flowchart LR
    subgraph ACT["Anyone can act"]
        direction TB
        H1[🌐 A browser<br/>no account, nothing signed]:::enter
        H2[🤖 An x402 agent<br/>pays $0.01, gets JSON]:::enter
        H3[👛 A wallet<br/>Hedera-native, or MetaMask/Rabby]:::enter
    end

    subgraph FAL["Fallow · one app, five packages, no database"]
        direction TB
        WEB[apps/fallow-web — Next.js<br/>/ · /scan/:id · /watch · /books · /checks · /how]:::ours
        MIR[@fallow/mirror<br/>reads the chain and nothing else<br/>detection · snapshot · pagination]:::ours
        CORE[@fallow/core<br/>snapshot → 26 checks → priced findings<br/>pure: no network, no clock, no signer]:::ours
        TX[@fallow/tx<br/>RemedySpec → unsigned bytes<br/>the only package that touches the SDK · holds no key]:::ours
        X402[@fallow/x402<br/>prices a call in HBAR, which x402<br/>will not do from a dollar price]:::ours
        AG[@fallow/agent<br/>record codec · topic replay · books<br/>spend policy · Merkle batches · the watch]:::ours
        WEB --- MIR --- CORE
        WEB --- TX
        WEB --- X402
        WEB --- AG
    end

    subgraph HED["Hedera mainnet"]
        direction TB
        MN[(Mirror Node REST<br/>every read on the site<br/>no indexer, no database)]:::hedera
        HCS[Consensus Service<br/>topic 0.0.10975851<br/>FINDING · BATCH · REVENUE<br/>COST · WATCH · RECEIPT · POLICY]:::hedera
        HSS[Schedule Service · HIP-755<br/>0x…016b<br/>authorizeSchedule address]:::hedera
        ACC[Agent account 0.0.10975841<br/>earns · spends · staked to node 43]:::hedera
        FAC[Blocky402 facilitator<br/>settles x402 and pays the Hedera fee]:::hedera
        LED[Consensus nodes<br/>where the holder's account<br/>is actually updated]:::hedera
    end

    H1 -->|paste an id| WEB
    H2 -->|GET /api/v1/scan/:id| X402
    X402 <-->|402, then settle BEFORE the work| FAC
    FAC -->|HBAR or USDC lands| ACC

    MIR -->|13 GETs per survey| MN
    AG -->|writes FINDING · BATCH · REVENUE · COST · WATCH| HCS
    HCS -.->|every message, readable by anyone| MN
    AG -->|replays the topic and reconciles it| MN

    TX -->|unsigned TransactionList| H3
    H3 -->|signs and submits, or declines| LED
    WEB -->|ScheduleCreate, and no admin key| HSS
    H3 -->|authorizeSchedule from its own EOA| HSS
    HSS -->|executes the scheduled CryptoUpdateAccount| LED
    LED -.->|which is then a fact anyone can read| MN

    classDef ours fill:#C2762A,stroke:#8A5219,color:#FFFFFF
    classDef hedera fill:#2563EB,stroke:#1E40AF,color:#FFFFFF
    classDef enter fill:#3F3F46,stroke:#27272A,color:#FFFFFF
```

**The dependency direction is the design.** `@fallow/core` cannot reach a signer, because it
imports neither SDK lineage — so the finding logic is pure and testable over recorded mainnet
snapshots. `@fallow/tx` is the only package that touches `@hiero-ledger/sdk`, and it holds no
key. The deployment holds the agent's key only so it can pay for a schedule and write its own
books; it holds nothing of yours, ever.

**Why bytes are built on the server.** The wallet-connect library peer-pins
`@hiero-ledger/sdk` 2.79.0 while `@x402/hedera` pins 2.90.1 exactly, and they cannot share one
resolution. Building the bytes server-side and handing the browser base64 means the conflict
never arises — and the browser never needs megabytes of Hedera SDK.

---

## The two products

A survey is a reading. The watch is the standing order, and it exists because of what the
scanner found: **node death happens once and is fixed once, but dilution is continuous.**

Read from the address book on 5 December 2026, **five of thirty-one nodes** were paying below the
cap — node 20 at `reward_rate_start` 2401 against a cap of 4967, **51.7% under**, with
930,662,699 HBAR elected to it. **2,799,811,487 HBAR** sits on reduced-rate nodes between them.
Nobody on those nodes sees anything wrong: the wallet says staked, a reward does arrive, and it is
about half the size it should be.

| | Who pays | Price | How |
| --- | --- | --- | --- |
| **The survey** on the page | nobody | **free** | the read side costs nothing and the fix is the point |
| `GET /api/v1/scan/{id}` | agents | **$0.01** | x402 `exact` — HBAR (`asset 0.0.0`) **or** USDC, the buyer picks |
| **The watch**, 30 days | people | **$0.01** | a wallet transfer; the register is on the topic |

Those figures are a reading, not a constant — they had already drifted from the ones recorded in
`watch.ts` the day before — so [`/watch`](https://fallow-hedera.vercel.app/watch) recomputes all of
them from `/network/nodes` on every load.

**Buying a watch is a transfer with the instruction inside the payment**, so what was bought is
settled where it cannot be disputed afterwards rather than in a request that could be. There are
two ways to say it, because there are two rails:

```
Hedera wallet     the memo carries it, and can name any account:   fallow:watch:<target>
browser wallet    the AMOUNT carries it: a survey is 19,158,557 tinybar
                  and a watch is 19,158,558 — that one tinybar is the instruction
```

This had been broken, and it was not a small break. Both products cost exactly the same, so the
amount said nothing, and an EVM value transfer carries no Hedera memo — so a watch bought with a
browser wallet produced **no subscription at all**, while the page answered *"Paid, and verified
against the chain."* Money taken, product not delivered. The rule now lives in exactly one file,
[`packages/fallow-agent/src/sales.ts`](packages/fallow-agent/src/sales.ts), read by both the
key-holding agent and the website, so the two cannot disagree about what somebody bought.

**What the watch does not do, stated plainly, because the distinction is worth more than the sales
line it costs:** it publishes a daily check you can verify, and it does **not** push you a message.
Reporting what *changed* needs the previous observation kept somewhere a later pass can read it —
a Merkle root proves a check happened but cannot be read back into the observations that made it.
`runPass` in [`watch.ts`](packages/fallow-agent/src/watch.ts) names both gaps.

---

## The five qualifications

Hedera's Most Profitable Agent track names five requirements. Each is satisfied — or not — by a
figure measured on the chain, **not asserted here**. A judge table that cannot show `false` is a
brochure.

| | Requirement | The figure that satisfies it | Status |
| --- | --- | --- | --- |
| §1 | Own Hedera account that earns and spends | 364,012,586 tinybar received, 456,819,908 paid | ✅ **MET** |
| §2 | Revenue from counterparties other than the builder | 172,427,015 tinybar from **5 payers** | ✅ **MET** |
| §3 | Pays for at least one of its own inputs | 456,819,908 tinybar paid, measured on the chain | ✅ **MET** |
| §4 | Revenue and cost ledger viewable on HashScan | 25 messages on the topic, sequence 1 to 25 | ✅ **MET** |
| §5 | Keeps running without top-ups | revenue 364,012,586 against cost 456,819,908 — net **−92,807,322** tinybar | ❌ **not yet** |

```bash
# the same five, recomputed from the chain while you watch
curl -s https://fallow-hedera.vercel.app/api/books \
  | jq '.solvency.qualifications[] | {requirement, met, evidence}'
```

**§5 is false, and the endpoint says so on every read.** Of the **4.568 ℏ** this agent has ever
spent, **1.398 ℏ is one-off setup** — creating the topic and the accounts, paid once, ever. Against
the remaining **3.170 ℏ** of operating spend, the **3.640 ℏ** the chain shows it has received is
**+0.470 ℏ**: the work pays for itself, and the cost of coming into existence is not yet earned
back. `/books` puts that at **8 more paid calls**. Marking §5 green today would mean either
inventing revenue or quietly dropping setup out of cost, on a project whose entire argument is
that a figure you cannot check is worth nothing.

What *is* settled is the arithmetic. One paid call earns **19,158,557** tinybar. One HCS message
costs Fallow a measured **356,025** tinybar — but a message carries a Merkle root over 100
findings, so a finding costs **3,560** tinybar and every one stays individually provable against a
root the network timestamped. That is a **5,381×** margin on the same commitment, amortised;
unbatched, one record per finding, it is still **53.8×**. So paid work cannot run the treasury
down. **Unpaid work can**, which is why the free survey is what stops first: below 200 records of
headroom Fallow publishes only work somebody paid for, and below **one whole HBAR** it spends
nothing at all — because staking rewards accrue on whole HBAR, and under that line its own second
revenue line would silently be zero.

That 356,025 is what *this agent* is charged, which is not what the network charges on average.
The figure here was once 572,667 — a median over every submitter on the topic, which is the wrong
population for a sentence about Fallow's own cost. Fallow's messages are smaller than the median,
so the honest number is lower and the margin wider.

---

## Repository layout

```
apps/fallow-web/     the site, the free JSON survey, the paid x402 endpoint, and /books
packages/
  fallow-mirror/     reads Hedera and nothing else — detection, snapshots, bounded pagination
  fallow-core/       snapshot → 26 checks → priced findings. Pure: no network, no clock, no signer
  fallow-tx/         RemedySpec → unsigned bytes. The only package that touches the SDK
  fallow-agent/      record codec · topic replay · books · spend policy · Merkle · the watch
  fallow-x402/       prices a call in HBAR, which x402 will not do from a dollar price
scripts/             the agent's own operations, one command each, plus five on-chain proofs
verify/              re-checks the specification against live mainnet, claim by claim
```

[`ARCHITECTURE.md`](ARCHITECTURE.md) — the full specification; every number in it was read from
mainnet with the request printed beside it. **§16 is a list of 46 things this project got wrong**,
how each was caught and what it cost — five found by the verification harness disagreeing with the
document, three by running a dependency instead of reading its README, and two by decoding the
bytes of a transaction instead of trusting the method that built it. It is the section to read if
you want to know whether the rest is trustworthy.
[`BUSINESS.md`](BUSINESS.md) — what it charges, what it costs, and what would have to be true for
this to be a business. [`PAY.md`](PAY.md) — buy a scan in sixty seconds.

---

## Build and run

Requires **Node 23+**. There is no build step and the tests need no network and no key.

```bash
git clone https://github.com/Madhav-Gupta-28/Fallow && cd Fallow
pnpm install

pnpm test                          # 175 tests, offline, over recorded mainnet snapshots
pnpm --filter @fallow/web dev      # the site, on :3000
```

Then the one that checks this README against reality:

```bash
pnpm verify        # 81 checks against live mainnet (needs python3), non-zero exit on divergence
pnpm verify:slow   # re-counts the whole ≥100,000 HBAR population sweep
```

Its first run found seven problems in a document that had already been written carefully.

<details>
<summary><b>Buy a scan for $0.01 — one file, no clone, no build step</b></summary>

```bash
mkdir fallow-pay && cd fallow-pay && npm init -y
npm i @x402/core@2.33.0 @x402/hedera@2.33.0 @hiero-ledger/sdk@2.90.1
curl -O https://fallow-hedera.vercel.app/pay.mjs
HEDERA_ACCOUNT=0.0.you HEDERA_KEY=0x... node pay.mjs 0.0.8428337
```

HBAR or USDC, your choice; the facilitator pays the Hedera fee, so $0.01 is the whole cost.
Fallow never sees your key — the payment is signed on your machine. Your payment then appears in
Fallow's own books at [`/books`](https://fallow-hedera.vercel.app/books), flagged **external**
because it came from an account Fallow does not control. Full walkthrough in [`PAY.md`](PAY.md).

</details>

<details>
<summary><b>Prove each claim yourself, against mainnet</b></summary>

```bash
pnpm prove:schedule    # create a real schedule and print the authorizeSchedule call to make
pnpm prove:memoless    # a watch bought over the EVM rail, bound by the amount alone
pnpm prove:browser     # the browser payment path, end to end
pnpm prove:unsigned    # decode the fix bytes and show they touch exactly one field
pnpm prove:retry       # the x402 replay path: pay once, retry, get the answer and no second charge
```

</details>

### Deploying it

The app lives in `apps/fallow-web` inside a pnpm workspace, so Vercel's **Root Directory** must be
`apps/fallow-web` with the framework left on auto-detect. Vercel then installs from the workspace
root, which is what makes `@fallow/core` and `@fallow/mirror` resolvable. There is deliberately no
`vercel.json` at the repository root: build and install overrides there make Vercel look for
Next.js in the root `package.json`, where it is not, and the deploy fails with *"No Next.js version
detected"*. The one `vercel.json` that does exist is inside `apps/fallow-web` and carries nothing
but the daily schedule for the watch.

---

## Tech stack

- **Runtime** — TypeScript, Node 23, pnpm workspace, no build step, no bundler for the packages
- **Hedera** — Mirror Node REST · Consensus Service · Schedule Service (HIP-755) · staking &
  the address book · HTS token powers · `/network/exchangerate`
- **Payments** — `@x402/core` 2.33.0 · `@x402/hedera` 2.33.0 · Blocky402 facilitator ·
  HBAR (`asset 0.0.0`) and USDC, settled **before** the work
- **Signing** — `@hiero-ledger/sdk` 2.90.1, server-side only. HIP-820
  `hedera_signAndExecuteTransaction` for Hedera wallets; `authorizeSchedule` on `0x…016b` for
  browser wallets
- **Front end** — Next.js 15, React Server Components, no client-side chain library, no wallet
  SDK in the bundle, pages rendered on a revalidate interval and money routes `force-dynamic`
- **Quality** — **175 tests**, all offline, all over snapshots recorded from mainnet and against
  the installed payment package; **81 live checks** in `verify/`

---

## Security notes

- **No custody is possible, not merely declined.** Staking fields are settable only by a
  transaction signed with the account's own key. `@fallow/core` imports no SDK; `@fallow/tx`
  imports one and no signer.
- **Settlement precedes the work.** A replayed x402 payment therefore buys nothing, with no
  database to keep a replay table in — and a serverless deployment could not keep one anyway.
- **An `Idempotency-Key` that is not unique is refused, not ignored.** Ignoring it would quietly
  take a second payment from an honest caller; accepting a guessable one would hand a buyer's paid
  answer to whoever guessed it.
- **A payment is checked against the chain, never against the request.** `/api/pay/claim` reads the
  transaction from the mirror node and checks five things: that it succeeded, that the agent was
  credited, that the credit covers the price, that the **memo names the id being claimed**, and
  that it happened recently enough to be this purchase. The fourth check was once missing, and one
  payment could claim an unbounded number of *different* surveys.
- **The schedule route is capped globally**, at twelve an hour counted from the chain, because a
  caller is not something a public endpoint can identify and this site publishes that there are 578
  accounts worth attacking it with.
- **`nodeAccountIds` has no default.** It once defaulted to `["0.0.3","0.0.4","0.0.5"]`, and
  `0.0.5` belonged to node 2 — the dead node this product exists to find. One submission in three
  would have failed for exactly the reason Fallow sells findings about.
- **The cron route refuses to run without `CRON_SECRET`**, because it walks the mirror node on
  every hit and an open version is a free amplifier pointed at somebody else's public endpoint.

---

## What it does not do

A build that hides its edges is not worth trusting.

- **§5 is not met today.** Net is **−92,807,322** tinybar, and `/api/books` says so on every read.
- **The watch does not notify you.** It publishes a verifiable daily check. Detecting a *change*
  needs the previous observation stored somewhere a later pass can read; a Merkle root cannot be
  read back into the observations that made it.
- **The deployed cron pass computes and does not publish.** Committing its root is the key-holding
  agent's own pass, which applies the spend policy before paying for a record.
- **A contract's staking fix cannot be scheduled this way.** It is a `ContractUpdate`, authorised
  by the contract's admin key rather than by an EOA calling the Schedule Service. The unsigned
  bytes still work.
- **Token findings carry no dollar figure.** A freeze key is a power its issuer holds, not a loss
  anyone has taken, so it is reported with its reason and no number.
- **Token coverage is bounded and the page says so.** A scan reads the first 25 token
  associations and pulls full detail for ten of them, because each detail read is another
  request. `tokensFound`, `tokensChecked` and `tokenListTruncated` are printed rather than implied.

---

## Roadmap

- **Alerting, properly.** Store the previous observation so a pass can report what *changed*
  rather than only that it looked. That is one record type and a read, not a redesign — and it is
  the difference between a verifiable check and a service somebody would renew.
- **Price the scheduled fix above what it costs.** A `ScheduleCreate` is ~22.5M tinybar and a
  survey earns 19.2M, so the convenience currently runs at a loss and is rate-limited instead of
  priced. It should be a paid upgrade on a free product.
- **Fix as a product, not a courtesy.** 578 accounts on a dead node is a list, and every one of
  them is a transaction Fallow can already build. Reaching them is outreach, not engineering.
- **More of the twenty-six, priced.** Four checks produce a dollar figure today —
  `dead-node-zero`, `unstaked`, `diluted-node`, `pending-will-lapse`. Allowances and token powers
  are flagged instead, because the loss is real and the arithmetic is not yet defensible.
- **Receipts that close the loop.** A `RECEIPT` citing the `FINDING` it settles already exists in
  the codec and has fired once. Every fix applied through the site should write one, which turns
  "what we told you" into "what it actually recovered".

---

## Licence

[MIT](LICENSE).

<div align="center">

🌐 [**Live app**](https://fallow-hedera.vercel.app) ·
📊 [**Its own books**](https://fallow-hedera.vercel.app/books) ·
📄 [**Architecture**](ARCHITECTURE.md) ·
💵 [**Buy a scan**](PAY.md)

</div>
