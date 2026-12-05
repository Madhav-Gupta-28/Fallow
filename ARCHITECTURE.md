# Fallow — Architecture

**Find the HBAR that is earning you nothing, and put it back to work.**

> Paste any Hedera ID — an account, a token, an NFT collection, a contract.
> Fallow works out which it is, then returns a costed blueprint: what this ID is
> losing, in dollars per year, with the transaction that fixes each line.
>
> It never takes custody, never holds a key, and never claims a number it cannot
> prove. It is an agent with a Hedera account of its own, it is paid by strangers
> and by other agents, it stakes its own treasury, and it publishes its books and
> its recovery record to a consensus topic where neither it nor anyone else can
> backdate them.

---

## §0 How to read this file

This is the complete specification. Someone with no prior context should be able to
build Fallow from this document alone, from an empty directory to a production
deployment against Hedera mainnet.

Every number, account id, endpoint, field name, fee, export name and byte limit below
was **verified against Hedera mainnet or against a primary specification document on
2026-12-03**. The pinned measurement context is in [§3.1](#31-network-and-the-pinned-measurement-context).
The command or request that produced each value is printed beside it so a reader can
re-check rather than trust. Where a claim is an assumption or could not be closed it is
marked **ASSUMPTION** or **UNVERIFIED** in bold, and [§14](#14-open-items-and-known-limits)
lists every one in a single place.

Six conventions:

- **Corrections are kept, not deleted.** Where an earlier belief was wrong and
  measurement killed it, the wrong version is stated next to the right one.
  [§16](#16-corrections) is the ledger of every claim this project got wrong, and it
  is the most expensive part of this document.
- **Where published documentation disagrees with the network, the network wins**, and
  the disagreement is recorded. Two such disagreements are recorded in [§3](#3-verified-chain-facts).
- **A finding is either costed or flagged, never both.** If the arithmetic that prices a
  finding cannot be defended, the finding still ships — without a dollar figure, and
  labelled. [§2.4](#24-a-finding-is-costed-only-when-the-arithmetic-is-defensible) is
  the rule and [§3.5](#35-the-control-group-that-licenses-every-dollar-figure) is what
  licenses the ones that are costed.
- **Nothing is asserted that a test does not cover.** [§12](#12-test-plan) is the audit:
  if a guarantee is claimed here, a named test enforces it.
- **No marketing.** Every sentence is a mechanism, a measurement or a stated limit.
  [§15](#15-positioning) is the one section allowed to be prose, because it exists to be
  copied into a README and a landing page.
- **Every figure decays.** Staking state, node saturation and the HBAR price all move.
  [§12.5](#125-the-freshness-gate) is the gate that refuses to serve a stale number, and
  every figure in [§3](#3-verified-chain-facts) carries the timestamp it was read at.

| Section | What it answers |
| --- | --- |
| [1](#1-the-problem) | The problem, and the concrete failure this design is a response to |
| [2](#2-why-this-mechanism-is-correct) | Why this mechanism is correct, from first principles |
| [3](#3-verified-chain-facts) | Verified chain facts, and how to reproduce every one |
| [4](#4-system-architecture) | System architecture and component boundaries |
| [5](#5-the-scanner) | The scanner, and the finding catalogue in full |
| [6](#6-the-agents-own-books) | The agent's own books — the part the track is scored on |
| [7](#7-user-flows) | User flows, including the judge's |
| [8](#8-the-arithmetic) | The arithmetic |
| [9](#9-failure-modes) | Failure modes |
| [10](#10-threat-model) | Threat model |
| [11](#11-invariants) | Invariants |
| [12](#12-test-plan) | Test plan |
| [13](#13-build-order) | Build order, as a 7-day map with a cut list |
| [14](#14-open-items-and-known-limits) | Open items and known limits |
| [15](#15-positioning) | Positioning, pricing and the scorecard |
| [16](#16-corrections) | Corrections |
| [17](#17-sources) | Sources |

---

## 1. The problem

### 1.1 Staking on Hedera is a standing instruction that nobody ever re-checks

Hedera staking has no lock-up, no bonding period and no slashing. You set
`staked_node_id` once with an account-update transaction and you are done. That design
is why it is popular, and it is also why it rots: **the instruction persists, the thing
it points at does not.**

Nodes leave the address book. Nodes cross their stake cap and their reward rate falls.
Neither event touches your account, neither event emits anything to your wallet, and
neither event changes what HashScan shows you. Your account still says *staked to node
2*. The rate it earns silently became zero sixteen months ago.

Three measurements establish that this is a real, large, present condition rather than
an edge case. All three are reproduced in full in [§3](#3-verified-chain-facts).

| Measured on mainnet, 2026-12-03 | Figure |
| --- | --- |
| Accounts ≥100,000 HBAR staked to a node **not in the address book** | **578 accounts, 318,561,493 HBAR ($15.3M)** |
| Of those, on a node that **provably accrues zero** (nodes 2, 8, 23) | **160 accounts, 87,328,965 HBAR ($4.2M)** |
| Accounts ≥100,000 HBAR unstaked and *not* declining rewards | **10,206 accounts, $1,621,957,674 — forgoing $29,399,443/yr** |
| `CRYPTOUPDATEACCOUNT` **initiated by a user**, network-wide, per day | **115** (of 171 total; 56 are child transactions) |

That last row is the one that makes this a business rather than an observation. There
are ten thousand accounts in a correctable state and one hundred and fifty-one account
updates a day across the entire network, of *all* kinds — key rotations, memo changes,
auto-renew changes, everything. **Nobody is fixing this, because nobody is being told.**

### 1.2 The concrete failure this design is a response to

Account `0.0.8428337`, read on 2026-12-03:

```
GET /api/v1/accounts/0.0.8428337
  balance.balance   1717796845774936 tinybar   = 17,177,968.45 HBAR  (~$828k)
  staked_node_id    2
  decline_reward    false
  pending_reward    1374230720 tinybar         = 13.74 HBAR

GET /api/v1/accounts/0.0.8428337/rewards?limit=1&order=desc
  last staking reward paid: 2025-07-22            (499 days before the read)

GET /api/v1/network/nodes?node.id=eq:2
  { "nodes": [] }                                  node 2 is not in the address book
```

Seventeen million HBAR, configured correctly as far as any interface will tell you,
with **13.74 HBAR of pending reward**. At the network's own published cap rate that
balance should accrue roughly **311,000 HBAR a year**. Its balance changed 85 days
before the read — an event that normally forces a reward payout — and still nothing
arrived.

This is not a misconfiguration the holder made. It is a misconfiguration that *happened
to them*, after the fact, by a network event they were never notified of.

### 1.3 Why no interface tells you

- **Wallets** show `staked_node_id` as a number or a node name resolved from the current
  address book. A node id that is no longer in the book resolves to nothing, which
  renders as a blank or as the raw id — indistinguishable from normal.
- **HashScan** shows the staking election, not its productivity. A correct election to a
  dead node is still a correct election.
- **`pending_reward`** is the only honest signal, and it is a raw tinybar integer with no
  baseline. 13.74 HBAR looks like a number, not like a catastrophe. You only learn it is
  a catastrophe by dividing it by the balance and the elapsed days and comparing against
  the node's published rate — which is exactly what [§5](#5-the-scanner) does and what
  nothing else does.
- **`reward_rate_start`** — the field that actually prices a node — is on the *node*
  object, not the account object. No wallet joins the two.

The gap is a join, and the join is free. That is the whole opportunity.

### 1.4 What this is not, said at the start

- **Not a yield optimiser.** Fallow does not move your money, choose a strategy, or
  compound anything. It finds one class of defect and prices it.
- **Not custodial, ever.** Changing `staked_node_id` requires the account's own key
  ([§3.9](#39-staking-is-settable-only-by-a-hapi-transaction-the-evm-route-is-not-live)).
  Fallow builds an unsigned transaction. The holder signs it in their own wallet. There
  is no deposit, no approval, no allowance and no vault.
- **Not an auditor.** It does not opine on whether a contract is safe. It reports
  declared, machine-readable powers — who can freeze you, who can raise a fee — and
  leaves the judgement to you.
- **Not a tax tool.** It produces no statement intended for a tax authority, in any
  jurisdiction.
- **Not a competitor absence claim.** [§3.14](#314-the-competitive-field-measured-on-chain)
  measures the field on-chain rather than asserting a gap, and that measurement decays.

---

## 2. Why this mechanism is correct

### 2.1 The one invariant

> **Fallow can compute, and can be paid, but can never move a user's money.**

Everything else follows. Fallow holds no user key, takes no allowance, and is never a
`spender` or an `owner` of anything belonging to a user. The only transactions it signs
are its own: its service fees in, its costs out, and its topic messages. The only
transactions it *builds* for a user are returned as unsigned bytes.

This is not a policy. It is the shape of the chain: `staked_node_id` is settable only by
a transaction signed by the account's own key, and there is no precompile, approval or
delegation that changes that today ([§3.9](#39-staking-is-settable-only-by-a-hapi-transaction-the-evm-route-is-not-live)).
The product could not take custody if it wanted to.

### 2.2 The network publishes its own rate, so there is no model to trust

The first version of this scanner *modelled* node dilution from
`min(stake, max_stake) / stake_rewarded`. That model was correct — and it was also
unnecessary and unverifiable. Every node object carries `reward_rate_start`, in tinybar
per hbar per day, and **it is per node, not network-wide**.

```
node 20 (Chainlink Labs) reward_rate_start = 2403
protocol cap                               = 4966
2403 / 4966                                = 48.4%
modelled min(stake,max)/stake_rewarded     = 48.4%
```

Two derivations from different fields agreeing to three significant figures. The model
is now retired in favour of reading the number the network already publishes. A reader
checking Fallow's arithmetic has to check one division, not a reward model.

### 2.3 Fallow's findings are joins, not opinions

Every finding in the catalogue ([§5.2](#52-the-finding-catalogue)) has the same shape:

> two or more fields the mirror node already serves, joined, compared against a
> threshold that is itself read from the chain, and multiplied by a price read from the
> chain.

No finding depends on an off-chain data source, a price feed, a heuristic, a model, or a
language model. There is no oracle anywhere in the system. The HBAR price comes from
`/network/exchangerate`, which is the network's own consensus rate, not a third party's
([§3.1](#31-network-and-the-pinned-measurement-context)).

This is what makes the product checkable by a hostile reader in one request, and it is
the reason the demo is paste-an-id rather than a video.

### 2.4 A finding is costed only when the arithmetic is defensible

Six of the nine absent node ids produce an implied reward rate between 30% and 50% of
cap, and four of them land on *exactly* 50.4% — a figure too clean to be real. It was a
bug in the denominator: for those accounts the balance changed without a reward being
paid, so neither "days since last reward" nor "days since balance change" is the right
elapsed period, and the second yields 196% and 271% of cap, which is impossible
([§16](#16-corrections)).

The rule that came out of it, and which the implementation enforces in the type system
([§5.1](#51-the-finding-type)):

- A finding with a **`usdPerYear`** is one where every input is read, not inferred, and
  the control group in [§3.5](#35-the-control-group-that-licenses-every-dollar-figure)
  confirms the formula against realised payouts.
- A finding without one is **flagged**: it is shown, it is explained, it says *"this is
  wrong and we cannot yet tell you by how much"*, and it carries no number.

Nodes 2, 8 and 23 are costed. Nodes 3, 14, 16, 24, 27 and 29 are flagged. Shipping the
second category honestly is cheaper than shipping it wrongly and being caught.

### 2.5 The recovery receipt, and why the track record cannot be faked — including by us

A scanner that says *"you are losing $X"* is unfalsifiable. Anyone can print a number.
The asymmetry Fallow needs is a record of findings that **were acted on and did pay out**,
which it cannot write for itself.

The loop:

1. Fallow publishes a finding for account `A` to its topic: the defect, the costed
   figure, the unsigned transaction's hash. **Sequence number `n`, consensus timestamp
   assigned by the network.**
2. The holder signs the transaction in their own wallet. It lands on-chain, publicly,
   paid for by them, with their key.
3. Fallow watches `/accounts/A/rewards`. When the first reward lands *after* the fix, it
   publishes the receipt at sequence `m > n`: the finding it refers to, the fix
   transaction id, and the realised reward amount.

Three properties make this load-bearing rather than decorative:

- **The timestamp is not ours.** HCS consensus timestamps are assigned by the network,
  and each message carries a `running_hash` over all prior messages
  ([§3.12](#312-hcs-message-shape-and-limits)). Fallow cannot insert a prediction after
  the outcome, because the hash chain of every later message would have to change.
- **The prediction precedes the outcome, provably.** A finding at sequence `n` with a
  network timestamp earlier than the fix transaction's consensus timestamp is a dated
  prediction. The arithmetic of whether it was right is then public.
- **Fallow cannot forge the payout.** The reward transfer is a network-generated
  `CRYPTOTRANSFER` from account `0.0.800`, not something Fallow can author.

So Fallow's hit rate is a public, adversarially-checkable statistic, and a *bad* hit rate
is equally public. That is the cost of the design and it is the right cost to pay.

**This is why the topic exists from day one and not as a later addition: it changes where
state lives.** The authoritative record of what Fallow has claimed is the topic, not a
database. The database is a cache of the topic ([§4.5](#45-why-the-topic-is-the-database-and-postgres-is-the-cache)).

### 2.6 Why Fallow is an agent and not a dashboard

The track asks for an agent that earns more than it costs. Fallow is one in the literal
sense, and the structure is not rhetorical:

- It has **its own Hedera account**, which receives service fees and pays its own costs
  (mirror node is free; its costs are HCS messages, its own account updates, and
  inference if any).
- **It takes its own advice.** Fallow's treasury is staked to a node verified at the
  full published rate, re-checked daily by the same scanner it sells. Its income
  statement therefore carries a **native staking-income line beside service revenue**,
  which answers *"keeps running without you topping it up"* structurally rather than
  rhetorically. The leading rival's own agent account is unstaked
  ([§3.14](#314-the-competitive-field-measured-on-chain)).
- It **sells to other agents** over x402 at a machine price, not only to humans through a
  web page ([§3.11](#311-x402-on-hedera-verified-from-the-package-rather-than-from-a-blog-post)).

### 2.7 Honest prior art

- **HIP-406** defines the staking reward mechanism, including `rewardSumHistory`, the
  per-node cap, and the 365-period store. Fallow implements no reward mathematics of its
  own; it reads `reward_rate_start` and compares. The dilution formula in
  [§2.2](#22-the-network-publishes-its-own-rate-so-there-is-no-model-to-trust) is HIP-406's,
  used only as a cross-check.
- **HashScan** and the Hedera mirror node already expose every field Fallow reads. Fallow
  claims no new data, only the join. If HashScan shipped a saturation warning tomorrow it
  would cover one finding of the catalogue and none of the receipt loop. This is a real
  and acknowledged moat risk ([§14](#14-open-items-and-known-limits)).
- **Revert Finance** and **HederaLP** do this shape of work for liquidity positions on
  other chains and on Hedera respectively. Neither touches staking configuration.
- **x402** (Coinbase) provides the payment protocol. Fallow implements none of it; it
  registers the published `@x402/hedera` scheme.
- **Our own prior builds.** Fallow inherits three habits from earlier work: an HCS topic
  used as a log nobody can backdate, metered payment as the way an agent charges for what
  it actually did, and the discipline of measuring the chain rather than believing the
  docs. The "flagged, not costed" rule is new to this build.
- **Unclaimed-property finders** are the off-chain institution this is an instance of: a
  private party that locates money owed to you and is paid for locating it. Fallow's
  pricing is deliberately *not* a share of recovery, because a share would require
  custody or trust ([§15.2](#152-pricing)).

### 2.8 Design ledger — what was tried and killed

Each of these was a candidate product in this project and each was killed by a
measurement, not by taste. They are kept because a reader's first reaction to Fallow
will be one of them.

| Candidate | Killed by |
| --- | --- |
| Concentrated AMM liquidity provision | Simulated −$23 on $500 over 4 days on real pool state |
| Cross-venue arbitrage | 1 of 37 pairs showed a spread above cost |
| V3 CLOB market making | Live on mainnet, and every market reports `baseVol24h: "0"` |
| Generic x402 service agent | Global market $6.1M/157d, median call $0.01, and 92.8% of 50,390 providers never got a second buyer |
| LP / yield analytics | Revert and HederaLP already there |
| Escrow / insurance / dispute | Three abandoned Hedera repos, one of which also took the name |
| Key-cluster sybil detection | 0.1% base rate at n=1,500 retail — the 10% I first measured came from 21 non-random transaction payers |
| Unclaimed-airdrop recovery | 0.58% hit rate, and dust |
| **Merchant / agent payment analytics** | **No merchant economy exists to sell to — [§3.16](#316-there-is-no-merchant-economy-to-sell-to)** |
| Year-end broker-style statement | It is a chore. A statement is the paid artefact, not the product |

### 2.9 What is explicitly not claimed

- **Not** that the 578 dead-node accounts are unaware. Some may be deliberate. Fallow
  reports a condition, not an intent.
- **Not** that the large unstaked holders are retail. They are very likely exchanges and
  custodians, which is unprovable from the ledger — memos are blank and there are no
  labels — and for a custodian, not staking may be deliberate policy because rewards are
  taxable income on client assets. [§15.3](#153-who-the-customer-actually-is) states this
  plainly rather than counting $29.4M as addressable revenue.
- **Not** that nodes 3, 14, 16, 24, 27 and 29 pay zero. Only 2, 8 and 23 are claimed.
- **Not** that a freeze key or a wipe key will be used. Only that it is declared and that
  the holder did not know.
- **Not** that Fallow's recovery record proves causation. It proves a dated prediction and
  a later payout. The holder might have fixed it for another reason.

---

## 3. Verified chain facts

Every subsection below names the request that produced it. All are `GET` against the
public mainnet mirror node, which needs no key.

### 3.1 Network and the pinned measurement context

```
Network               Hedera mainnet
Mirror node           https://mainnet-public.mirrornode.hedera.com/api/v1
JSON-RPC (EVM, unused by Fallow's core)   https://mainnet.hashio.io/api
Chain id (EVM)        295
Read at               2026-12-03
Latest block          103,079,707   timestamp 1796304952.338706280
                      hash 0x97039f563fd31a53c5925a...
```

**The HBAR price is the network's own consensus rate, not a third party's.**

```
GET /api/v1/network/exchangerate
  current_rate  cent_equivalent 144628  hbar_equivalent 30000   -> $0.048209
  next_rate                                                     -> $0.048283
  timestamp     1796302856.741954104
```

`usd = (cent_equivalent / hbar_equivalent) / 100`. The endpoint also accepts
`?timestamp=X` and answers with the consensus rate at any past moment, hourly, back to
2019-09-15 — which is how a historical finding is priced at the rate that was true then
rather than the rate today.

> **Figures in this document were computed at $0.048099**, the rate read earlier on
> 2026-12-03, and the rate moved to $0.048209 during the same session. They are left as
> measured rather than silently restated, and the 0.2% difference is why
> [§12.5](#125-the-freshness-gate) exists.

```
GET /api/v1/network/supply
  released_supply 4,432,757,188,511,201,728 tinybar  = 44,327,571,885 HBAR
  total_supply    5,000,000,000,000,000,000 tinybar  = 50,000,000,000 HBAR

GET /api/v1/network/fees
  gas 176 tinybar for ContractCall, ContractCreate, EthereumTransaction
```

### 3.2 The mirror node is free and unmetered, and this is how fast it actually is

No API key. No documented per-key quota. Measured, rather than assumed:

```
Full 24h walk of CRYPTOTRANSFER, filtering client-side for one token:
  12 parallel timestamp slices
  3,579 pages at limit=100
  390 seconds wall clock
  0 errors, 0 rate-limit responses
  -> ~9.2 requests/second sustained
```

A scan of one account needs **9 requests warm and 12 cold**, derived rather than
estimated:

```
detect(), account worst case   4   /contracts 404, /tokens 404, /topics 404, /accounts 200
snapshot, reusing that account 5   allowances/crypto, allowances/tokens, allowances/nfts,
                                   tokens, rewards
/network/nodes                 2   it paginates at 25 and there are 31 nodes
/network/exchangerate          1
                              ---
                        cold  12     warm (nodes + rate cached, 60s)   9
```

A contract costs 9 cold, because `detect()` resolves it on the first request. So one scan
is comfortably under a second and the free tier of the product costs Fallow nothing but
compute. **This is the single most important economic fact about the product: the input
side is free.**

Two measured constraints:

- **`limit` caps at 100.** Higher values are clamped silently, not rejected.
- **`/network/nodes` paginates at 25** and offers a `next` link. There are **31 nodes**.
  Not following `next` undercounts the staking denominator by 1.4B HBAR and inflates a
  published staking rate by ~24% — this cost us a wrong number once
  ([§16](#16-corrections)).

### 3.3 `reward_rate_start` is per node, and the spread is large

```
GET /api/v1/network/nodes?limit=25   (then follow links.next)
  31 nodes returned across 2 pages
  distinct reward_rate_start values: 2403, 4409, 4862, 4922, 4954, 4966
```

`reward_rate_start` is tinybar per hbar per staking period (one day). The protocol cap is
**4966**, which is `4966 / 1e8 * 365 * 100 = 1.813%/yr`.

| node | operator | rate | APR | of cap | `stake_rewarded` vs `max_stake` |
| --- | --- | --- | --- | --- | --- |
| 20 | Chainlink Labs | **2403** | **0.877%** | **48.4%** | 930,168,789 vs 450,000,000 |
| 5 | Google | 4409 | 1.609% | 88.8% | 506,827,564 vs 450,000,000 |
| 31 | BitGo | 4862 | 1.775% | 97.9% | 463,546,144 vs 450,000,000 |
| 1 | Swirlds | 4922 | 1.797% | 99.1% | 453,379,737 vs 450,000,000 |
| 12 | Deutsche Telekom | 4954 | 1.808% | 99.8% | 451,003,499 vs 450,000,000 |
| *26 others* | — | 4966 | 1.813% | 100% | under cap |

A million HBAR staked to node 20 earns **$422/yr instead of $872/yr**. Across the fully
enumerated set of accounts holding ≥1,000,000 HBAR, **2,414,068,176 HBAR ($116.1M) sits
on a diluted node, losing $502,764/yr.**

Two field traps, both of which produced wrong numbers before being understood:

- **`stake` is capped at `max_stake`; `stake_rewarded` is the raw uncapped figure.** Node
  20 reports `stake_rewarded` 930M against a `stake` of 450M. Reading `stake` as the
  denominator hides the dilution entirely.
- **`max_stake` is 450,000,000 HBAR on every node**, so the cap is uniform and only the
  stake differs.

### 3.4 Nine node ids are absent from the address book, and three of them provably pay zero

```
GET /api/v1/network/nodes?node.id=eq:2    -> { "nodes": [] }
  same for 3, 8, 14, 16, 23, 24, 27, 29
  node ids present: 0,1,4,5,6,7,9,10,11,12,15,17,18,19,20,21,22,25,26,30,31,
                    32,33,34,35,36,37,38,39,43,49
```

That is the same endpoint answering twice, which is **not corroboration** — two
measurements that share a failure mode are one measurement. The independent test is
whether accounts staked to those ids actually get paid, which reads payment facts and
touches `/network/nodes` not at all.

```
implied realised rate = pending_reward / balance_hbar / min(days_since_last_reward, 365)
expressed as a percentage of the 4966 cap
```

| Group | n | median | p10 | at exactly 0.0% |
| --- | --- | --- | --- | --- |
| Control: whales on full-rate nodes | 29 | **102.3%** | 97.4% | 0 |
| Whales on an absent node | 43 | **30.1%** | 0.0% | **13** |

All thirteen zeros are staked to **node 2**, and **every one of them last received a
staking reward on the same calendar day, 2025-07-22.** Thirteen unrelated accounts do not
share a payout date by chance; that is the day the node left the address book. Node 8's
stakers all stop at **2025-02-19**. Node 23's single whale stops at **2024-08-17 — 473
days before the read.**

```
Node 2, every staker in the >=1,000,000 HBAR set (13 accounts, 36,175,521 HBAR):
  0.0.8428337   17,177,968 HBAR   pending 13.74 HBAR      last reward 2025-07-22
  0.0.8414876    3,384,994 HBAR   pending  2.71 HBAR      last reward 2025-07-22
  0.0.8458003    2,610,407 HBAR   pending  2.09 HBAR      last reward 2025-07-22
  ... 10 more, all 2025-07-22
  0.0.451        1,000,025 HBAR   pending     0           last reward NEVER
```

**Enumeration at the ≥100,000 HBAR tier, complete, 174 pages, no truncation:**

```
GET /api/v1/accounts?account.balance=gte:10000000000000&limit=100&order=asc
  17,384 accounts enumerated
  578 staked to a node not in the address book  -> 318,561,493 HBAR  ($15,322,595)
  160 of those on nodes {2,8,23}                ->  87,328,965 HBAR  ($4,200,465)
  per node: 27:80 24:51 2:94 3:133 14:86 8:62 16:32 29:17 23:4 13:8 28:11
```

Node ids **13 and 28** appear only at this wider tier, which is why the tier was worth
enumerating rather than extrapolating from whales.

### 3.5 The control group that licenses every dollar figure

The control row above is the most important measurement in this document. A group of
whales staked to nodes publishing the full 4966 rate shows an implied realised rate with
**median 102.3% and p10 97.4% of the published rate**.

That means the chain's `reward_rate_start` field and the rewards that actually land agree
to within a couple of percent. Every `usdPerYear` in the finding catalogue is therefore
grounded in observed payouts, not in arithmetic. The small overshoot above 100% is
expected: `reward_rate_start` is today's rate, and the historical rates over the elapsed
window were marginally higher.

Without this control, the staking findings would be a model. With it, they are a
measurement. **If this control ever falls below 90%, the costed findings must be
downgraded to flagged** — enforced by a test ([§12.2](#122-adversarial-and-invariant-tests)).

### 3.6 The enumerable customer base

`account.balance` is a server-side filter, so the customer list is enumerable rather than
estimated.

```
GET /api/v1/accounts?account.balance=gte:100000000000000&limit=100&order=asc   (>= 1,000,000 HBAR)
  1,628 accounts, 43,328,850,890 HBAR ($2,084,088,842)
  unstaked: 835 (50.7%)   32,393,709,101 HBAR ($1,558,115,812)
  decline_reward set: 52
  largest unstaked: 0.0.640701  2,744,511,365 HBAR  forgoing 49,746,739 HBAR/yr
                                                  = $2,392,768/yr at $0.048099
```

```
>= 100,000 HBAR  : 17,384 accounts, $2,257,682,406 total
                   10,206 unstaked and not declining -> $1,621,957,674, forgoing $29,399,443/yr
>= 10,000 HBAR   : 60,000 enumerated before a self-imposed 600-page cap [TRUNCATED]
                   39,397 unstaked and not declining -> $771,949,205, forgoing $13,992,274/yr
                   1,801 on a dead node (a lower bound; the tier is truncated)
```

Only **52 of 1,628** million-HBAR accounts set `decline_reward`, so the unstaked state is
overwhelmingly *not* a declared choice to refuse rewards. It is either inattention or an
undeclared policy, and the two are indistinguishable from the ledger — which
[§2.9](#29-what-is-explicitly-not-claimed) states rather than papers over.

### 3.7 ID-type detection, and the one overlap that matters

Probed with five real mainnet ids, one of each kind:

| id | kind | `/accounts` | `/tokens` | `/contracts` | `/topics` |
| --- | --- | --- | --- | --- | --- |
| `0.0.8428337` | account | **200** | 404 | 404 | 404 |
| `0.0.456858` | fungible token (USDC) | 404 | **200** | 404 | 404 |
| `0.0.10972921` | NFT collection | 404 | **200** | 404 | 404 |
| `0.0.3964804` | contract (SaucerSwap pool) | **200** | 404 | **200** | 404 |
| `0.0.368908` | HCS topic | 404 | 404 | 404 | **200** |

**A contract answers both `/accounts` and `/contracts`.** Detection order is therefore
load-bearing, and `/accounts` must be tried *last* or a contract is misclassified as an
account and scanned with the wrong finding set. Fungible tokens and NFT collections are
distinguished by the `type` field on `/tokens/{id}`:
`FUNGIBLE_COMMON` or `NON_FUNGIBLE_UNIQUE`.

The resolution order is fixed in [§5.3](#53-the-detector).

### 3.8 Token, NFT and exposure findings

**Fungible tokens**, from a sweep of all 1,532 traded HTS tokens:

```
79  of 1,532 (5.2%)   charge a custom fee on every transfer, and it splits two ways:
  74 of 1,532 (4.8%)    fractional_fees -- a PERCENTAGE of every transfer
                        ETF 70%, WSH/SWZ/CGOLD/$DUDE 10%, LEECH 6.5%, THASH/OTIAINU 5%
   9 of 1,532 (0.6%)    fixed_fees      -- a FLAT amount per transfer
                        (4 tokens carry both, which is why 74 + 9 = 79 and not 83)
217 of 1,532 (14.2%)  have a fee_schedule_key  -> the issuer can raise that fee
61  of 1,532 (4.0%)   can freeze or wipe a holder's balance
                      including USDC, USDT0, HTS-WETH, HTS-WBTC
```

> **A finding test that reads only `fractional_fees` misses nine fee-charging tokens.**
> The catalogue in [§5.2](#52-the-finding-catalogue) therefore tests
> `fractional_fees OR fixed_fees`, and reports which kind. This was found by
> re-verification, not by design ([§16](#16-corrections) item 14).

**NFT collections** carry royalties in the same `custom_fees` object, under
`royalty_fees` rather than `fractional_fees`. A live example read on 2026-12-03:

```
GET /api/v1/tokens/0.0.10972921
  name "KIDDOs"   type NON_FUNGIBLE_UNIQUE
  custom_fees.royalty_fees[0].amount = { numerator: 5, denominator: 100 }   -> 5%
  custom_fees.royalty_fees[0].collector_account_id = 0.0.10972875
  custom_fees.royalty_fees[0].fallback_fee = null
  fee_schedule_key SET    <- the 5% royalty is raisable by the issuer
  admin_key        SET    <- the collection is reconfigurable
  wipe_key, freeze_key, pause_key, kyc_key: none
```

`fallback_fee` is the charge applied when an NFT transfer carries no fungible value —
a zero-price transfer. A `null` fallback with a royalty set means a gift transfer pays
nothing, which is a finding in the opposite direction and is reported as informational.

**Exposure endpoints**, all confirmed to answer on mainnet:

```
GET /accounts/{id}/allowances/crypto     HBAR spending approvals granted to others
GET /accounts/{id}/allowances/tokens     fungible token approvals
GET /accounts/{id}/allowances/nfts       NFT approvals, including approvedForAll
GET /accounts/{id}/tokens                the ASSOCIATION only: token_id, balance,
                                         decimals, freeze_status, kyc_status
GET /tokens/{id}                         the token's own properties: symbol, name,
                                         custom_fees, freeze_key, wipe_key
GET /accounts/{id}/nfts                  held NFTs
GET /accounts/{id}/rewards               realised staking reward payouts
GET /contracts/{id}                      runtime_bytecode (41,000 chars for the pool), admin_key
GET /contracts/{id}/state                contract storage slots
GET /contracts/{id}/results              recent executions
```

**The association endpoint does not carry the token's properties, and this cost a finding.**
`GET /accounts/{id}/tokens` returns seven fields and none of them is `symbol`,
`custom_fees`, `freeze_key` or `wipe_key`. Measured against
`/accounts/0.0.1268012/tokens?limit=3` on 2026-12-03: the response is
`{automatic_association, balance, created_timestamp, decimals, token_id, freeze_status,
kyc_status}`. Feeding that straight into the catalogue makes `holds-taxed-token` and
`holds-freezable-token` **unreachable** — the scan silently says nothing about a token
that charges a fee on every transfer. Each held token therefore costs one further
`GET /tokens/{id}`, capped at ten per scan, and the scan reports how many of the
holder's tokens it actually checked rather than implying it checked them all. See
correction 23 in [§16](#16-corrections).

An outstanding allowance is the one way a user's funds can leave without a fresh
signature from them, which makes `allowances/*` the "insecure contract you have put money
into" finding — stated as *this spender can move this much of yours right now*, with the
revoke transaction attached.

### 3.9 Staking is settable only by a HAPI transaction; the EVM route is not live

This is the fact the entire delivery architecture rests on, so it is stated with its
source and its uncertainty.

**HIP PR #1522**, *Account Staking Configuration via the Hedera Account Service*,
hiero-ledger/hiero-improvement-proposals — opened 2026-07-22, **merged 2026-09-30**. The
HIP text states, of `staked_node_id` / `staked_account_id` / `decline_reward`:

> *"that today are settable only through the HAPI `CryptoUpdate` and `ContractUpdate`
> transactions."*

and describes its own change as adding staking-configuration functions to the
`IHederaAccountService` interface and its `IHRC632` facade at system address **`0x16a`**.

**A merged HIP is a specification, not a deployed network.** Whether the consensus node
implements those functions on mainnet today is **UNVERIFIED** — the implementation PR
appeared to still be open, and Fallow cannot settle this from the mirror node because
system contracts are native precompiles with no bytecode for `eth_getCode` to return.

**Consequence, and it is a good one:** Fallow builds a native
`AccountUpdateTransaction` and the user signs it in their own wallet. This works today
regardless of `0x16a`, requires no contract deployment, and cannot be made custodial. If
the precompile ships, it becomes an optimisation and not a rewrite. **Fallow ships zero
Solidity.**

### 3.10 What the fix transaction costs, measured from mainnet rather than a fee table

```
GET /api/v1/transactions?limit=100&order=desc&transactiontype=<type>
```

| Transaction | median `charged_tx_fee` | in HBAR | in USD | network-wide/day | success |
| --- | --- | --- | --- | --- | --- |
| `CRYPTOUPDATEACCOUNT` — **the fix** | 440,572 tinybar | 0.00441 | **$0.00021** | **115** | 100/100 |
| `CONSENSUSSUBMITMESSAGE` — the receipt | 572,667 | 0.00573 | $0.00028 | 35,640 | 100/100 |
| `CONSENSUSCREATETOPIC` — once, at setup | 37,711,655 | 0.37712 | $0.01816 | 14 | 98/100 |
| `SCHEDULECREATE` | 19,257,926 | 0.19258 | $0.00927 | 8 | 99/100 |
| `SCHEDULESIGN` | 1,929,842 | 0.01930 | $0.00093 | 12 | **67/100** |

Three conclusions the architecture takes directly from this table:

1. **The fix is effectively free** — a fifth of a hundredth of a cent — so cost is never
   the reason a holder does not act. Inertia is, which is what the product attacks.
2. **The receipt is effectively free** at $0.00028, so publishing every finding and every
   outcome to HCS is affordable at any plausible volume. 10,000 messages cost $2.80.
3. **Scheduled transactions are rejected as the delivery mechanism.** `SCHEDULECREATE`
   costs 44× the fix itself, and **a third of all `SCHEDULESIGN` transactions on mainnet
   fail** (67/100 success). A delivery path that fails a third of the time and costs more
   than the thing it delivers is worse than handing over unsigned bytes.

`CONSENSUSCREATETOPIC` shows a 200× fee spread (min 187,836, median 37.7M) which is the
`autoRenewPeriod` and admin-key configuration differing between topics; budget the median.

### 3.11 x402 on Hedera, verified from the package rather than from a blog post

```
GET https://registry.npmjs.org/@x402/hedera
  name        @x402/hedera
  latest      2.33.0
  published   2026-12-01T20:40:59.961Z        <- two days before this document
  versions    22
  deps        @hiero-ledger/proto, @hiero-ledger/sdk, @x402/core
```

The dependency list is itself a finding: **it depends on the Hiero SDK and protobufs, not
on an EVM library.** x402 on Hedera settles as a native Hedera transfer.

Confirmed from the published tarball's own `dist` and README:

```
exported:  ExactHederaScheme, InFlightGuard, createClientHederaSigner,
           HBAR_ASSET_ID, DEFAULT_ASSETS, findDefaultAsset, getDefaultAsset,
           HEDERA_MAINNET_CAIP2, HEDERA_MAINNET_MIRROR_NODE_URL,
           HEDERA_CRYPTO_TRANSFER_METHOD, HEDERA_EXECUTE_TRANSFER_SELECTOR,
           HEDERA_ENTITY_ID_REGEX, CRYPTO_TRANSFER_REQUIREMENT_CODES,
           + ~30 Err* settlement-rejection constants
network identifiers:  "hedera:mainnet", "hedera:testnet", "hedera:*"
schemes implemented:  "exact" only
```

From the README, verbatim on the points that matter:

- *"Hedera implementation of the x402 `exact` payment scheme (v2)"*
- *"HBAR (`asset: 0.0.0`) and HTS fungible token payment validation"*
- *"Facilitator fee payer model via `paymentRequirements.extra.feePayer`"*
- *"Configurable alias handling policy (`allow` or `reject`, **default `reject`**)"*
- *"Two asset transfer methods: `cryptoTransfer` (default, the payer signs a
  `TransferTransaction`) and `transferExecutor` (an admitted executor contract moves
  funds a contract controls)"*

Wiring, from the README:

```ts
// client
import { x402Client } from "@x402/core/client";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";

const signer = createClientHederaSigner("0.0.1111",
  PrivateKey.fromString(process.env.HEDERA_PRIVATE_KEY!), { network: "hedera:testnet" });
const client = new x402Client().register("hedera:*", new ExactHederaScheme(signer));

// server
import { x402ResourceServer } from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";

const server = new x402ResourceServer(facilitatorClient);
server.register("hedera:*", new ExactHederaScheme({
  defaultAssets: { "hedera:mainnet": { asset: "0.0.9001", decimals: 6 } },
}));
```

Five traps, taken from the export list, the README and — for the last two, which the
first three readings missed — from running the installed package, each of which would otherwise be found
at demo time:

1. **Only `exact` exists for Hedera.** There is no `upto` and no `batch-settlement`, so
   Fallow cannot meter a partial call. Price per call, flat.
2. **Alias handling defaults to `reject`, and it is not about the payer.** Read from the
   facilitator source rather than the export list: `const aliasPolicy = config.aliasPolicy ??
   "reject"`, and the only thing it governs is `requirements.payTo` — the account being paid,
   which is **Fallow's own**. `validatePayToPolicy` refuses a `payTo` that is not a plain
   `0.0.N`, or that resolves to an alias, because paying into an alias the facilitator cannot
   resolve can lose the money. The payer's alias is a different path entirely
   (`resolveEvmAddress` on the payer, failing with `ErrAddressResolutionFailed` only when the
   payer has no EVM address at all). Two consequences, both the opposite of what was planned
   here: Fallow's `payTo` is a plain account id so the **default already passes**, and setting
   `allow` would *disable* a check that exists to protect Fallow's own revenue. It is also a
   **facilitator** option, not a resource-server one, so a Fallow running on somebody else's
   facilitator does not get to choose it. See correction 29 in [§16](#16-corrections).
3. **`ErrCustomFeeAsset` exists, and the type `HederaTokenCustomFees` with it.** A token
   that charges a custom fee on transfer cannot be used cleanly as the payment asset —
   which is the same defect Fallow sells findings about ([§3.8](#38-token-nft-and-exposure-findings)).
   Fallow prices in **HBAR (`0.0.0`)** to sidestep it entirely — which x402 will not do from
   a Money string. See trap 4.
4. **A Money-string price on Hedera is a USDC price.** `new ExactHederaScheme().parsePrice(
   "$0.01", "hedera:mainnet")` returns `{amount: "10000", asset: "0.0.456858"}` — USDC at six
   decimals — because `getDefaultAsset("hedera:mainnet")` is USDC. Worse, it cannot be
   configured away: `defaultMoneyConversion` throws `Default Hedera asset must be an HTS
   fungible token ID` for `0.0.0`, so there is **no setting that makes `"$0.01"` mean HBAR**.
   The only route to being paid in HBAR is to pass an `AssetAmount` —
   `{amount: "<tinybar>", asset: "0.0.0"}` — which `parsePrice` validates and returns
   untouched. So the USD-to-tinybar conversion is Fallow's own, in `@fallow/x402`, at the
   rate it already reads from `/network/exchangerate`. Each of these four behaviours was run
   against the installed package, not read; all four are asserted in
   `packages/fallow-x402/src/x402.test.ts`.
5. **`@x402/core` 2.33.0 was published 2026-12-01.** A two-day-old minor version across a
   36-release history is an unstable API surface. Pin the exact version in `package.json`
   with no caret ([§13](#13-build-order)).

### 3.12 HCS message shape and limits

```
GET /api/v1/topics/{id}/messages?limit=25&order=desc
fields on a message:
  chunk_info, consensus_timestamp, message (base64), payer_account_id,
  running_hash, running_hash_version, sequence_number, topic_id
```

Measured across **2,646 messages on 27 live topics**:

```
size bytes            min 6   median 398   p99 1024   MAX 1024
messages over 1024    0 of 2,646
largest single-chunk message (chunk_info.total <= 1)   1022 bytes
multi-chunk messages  predominantly exactly 1024 bytes per chunk (257 of them)
running_hash_version  3, on every topic sampled
sequence numbers      monotonic per topic (one topic at 2,893,061)
```

**1024 is the SDK's default chunk size, not a protocol maximum** — the protocol bound is
the 6KB transaction size, and nothing observed came close to it. The operative fact is
that in 2,646 real messages nothing exceeded 1024 bytes, so a record under 1024 bytes
behaves like every other message on the network and is one consensus entry.

**The receipt record must therefore fit in 1024 bytes to remain a single, atomically
ordered message.** A chunked message is several consensus entries, which weakens the
"one finding, one sequence number" property. The record format in
[§6.2](#62-the-record-format) is a fixed-field single line measured at well under 1024
bytes, with the long-form blueprint kept off-topic and referenced by hash.

### 3.13 Hedera landmines, carried forward and re-verified

1. **`transactions=false` is valid on `/accounts/{id}` but a 400 on `/accounts`.** A
   retry loop that treats a 400 as transient will sleep instead of failing, and the crawl
   looks rate-limited when it is malformed. Never retry a 400.
2. **Unbounded `/transactions?account.id=X` under-reports catastrophically.** It returned
   0 transactions for an account holding 8.5M SAUCE and 20 for an account holding 262.
   **Always pass an explicit `timestamp=gte:` and `timestamp=lt:` window.** Shipping
   without this produces blueprints that read "no activity" on funded accounts.
3. **There is no `payer_account_id` on a transaction object.** The payer is the prefix of
   `transaction_id` before the first `-`. Reading the absent field yields `None` for every
   row, which looks like a single-submitter network.
4. **`/tokens/{id}/balances?order=desc` sorts by account id, not by balance.** There is no
   way to ask the mirror node for a token's top holders.
5. **`balance.timestamp` is when the balance last *changed*, not when it was read.** A
   65-day-old stamp on a dormant account is correct, not a data-quality problem.
6. **`pending_reward` resets on a reward payout, and a balance change normally forces a
   payout — but not always.** Accounts on dead nodes show a balance change with no payout,
   which is precisely why the implied-rate denominator is unsafe for them
   ([§2.4](#24-a-finding-is-costed-only-when-the-arithmetic-is-defensible)).
7. **Long-zero EVM addresses revert for alias-bearing accounts**, as both `from` and `to`,
   and as a *parameter* and not only as a call target. Read `evm_address` from
   `/accounts/{id}`; never hand-derive. Carried from an earlier build, where it cost a deployment.
8. **Accounts that must be recovered by `ecrecover` must be ECDSA with an EVM alias.**
   ED25519 accounts cannot sign for EVM verification. Fallow's own agent account is
   therefore **ECDSA**, so that the EVM-side extra-credit identity options remain open.
9. **HTS tokens require association before an account can receive them.** Fallow accepts
   payment in HBAR, which needs no association, specifically to avoid this.
10. **The SDK's `declineStakingRewards` getter reports `null` for an encoded `false`.**
    Decode an `AccountUpdateTransaction` that sets `decline_reward = false` and the getter
    answers `null`, indistinguishable from a transaction that never set the field.
    Believing it means concluding the "stop declining rewards" remedy is a no-op and that
    the holder pays a fee for nothing. **The wire bytes are correct**: nothing-set is 47
    bytes, `false` is 50, `true` is 52. Verify this field by byte comparison, never by the
    getter.
11. **Hedera meters gas differently from Ethereum; never trust a local estimate.** Not
    load-bearing for Fallow, which deploys no contracts, and recorded so that a future
    reader does not reintroduce one casually.

### 3.14 The competitive field, measured on-chain

The most visible rival at the time of writing announced an agent in the event Discord:
*"give it an address or tx id and it spits back a short HashScan summary with the link.
0.01 HBAR per call via x402, testnet only"*, with agent account `0.0.11709853`.

Measured rather than taken at face value:

```
TESTNET  GET /api/v1/accounts/0.0.11709853
  created_timestamp        2026-12-03 05:54 UTC     <- hours before this measurement
  balance                  2.5376 HBAR
  staked_node_id           null                     <- its own agent is unstaked
  inbound transfers        4
  distinct payers          2    -> 0.0.7162784 (x3) and 0.0.2 (x1)
  total received           10.0300 HBAR, of which 10.0000 came from 0.0.2

MAINNET  GET /api/v1/accounts/0.0.11709853   -> HTTP 404, the account does not exist
```

`0.0.2` is a network account, not a customer. So the real figure is **three calls at 0.01
HBAR from one counterparty — about $0.0014 of revenue** — and there is no mainnet
presence at all.

Its product, confirmed from its own demo page: account id, EVM address, HBAR balance,
created date, latest transaction id and status, network. **No USD values, no analysis, no
recommendation.** Endpoint `https://x402-service-deepluckdust.zocomputer.io/summary?address=0x...`,
0.01 HBAR per lookup, `hedera:testnet`.

Two other entries were announced in the same channel: one selling signed
SaucerSwap-vs-Uniswap divergence signals over x402 with scores on HCS, and a paid-API
marketplace with per-call SLA verification backed by provider bonds. A third participant
publicly solicited services to buy — *"my agents are looking for services to buy, real
payments for real calls"* — which is a counterparty, not a competitor
([§6.3](#63-the-payment-surface)).

**The pattern across the field: everyone returns restatement of what the mirror node
already says. Nobody returns a valuation.** That is the gap Fallow occupies, and per
[§2.9](#29-what-is-explicitly-not-claimed) it is a claim with a short shelf life that must
be re-measured before submission.

**Re-measured on 2026-12-04, across the whole public field rather than one rival.** A
competitor-absence claim rots on somebody else's schedule, so this is the figure to re-take
before submission, not the one above.

GitHub, repositories created since 1 December 2026: **37** matching `hedera`, ~199 matching
`agentic markets`. Every competitor account and topic id found in those repositories was
resolved against both mirror nodes:

```
0.0.11716719  mainnet 404 / testnet topic 200      h10x rebalance market
0.0.11716814  mainnet 404 / testnet account 200    h10x worker
0.0.11716815  mainnet 404 / testnet account 200    h10x worker
0.0.10872949  mainnet 404 / testnet account 200    h10x verifier
0.0.11711903  mainnet 404 / testnet topic 200      AgenticPlace marketspace
0.0.11709853  mainnet 404 / testnet account 200    the HashScan summariser above
```

**Six ids, zero mainnet presence.** One id did answer as a mainnet *topic* — and it was
created 2026-09-18, three months before the event, carrying zstd-compressed payloads from an
unrelated project that happens to share a number across networks. Checking it rather than
counting it is the difference between a measurement and a coincidence.

Two entrants target this exact track, both on the **Continuity** track with pre-existing
codebases:

| Repository | What it is | Where it is |
| --- | --- | --- |
| `dev-ayomide/hederamind-ascension` | The strongest. Sells fact-checks over x402, buys its own sources over x402, books on HCS, an Agent Books dashboard, `/api/ledger`, Mirror-Node external-payer flagging, and a repricing-and-pause policy engine. Extends a November 2025 project. | testnet |
| `enliven17/mimir-ethglobal` | Prediction market with a news-trading agent that earns and spends on its own account. | testnet |

Closest **in kind** is `Panmoni/preflight` — x402-paid HTS token risk checks at $0.005,
scoring admin, freeze, wipe, supply, pause and fee-schedule keys plus fixed, fractional and
royalty fees and holder concentration. That is Fallow's token catalogue, built independently,
which is a useful check that the catalogue is the obvious thing to build. It differs in three
ways that matter: it is **testnet**, it prices in **USDC** (so a payer needs a token
association, and the asset can itself carry a transfer fee), and it returns a **verdict**
where Fallow returns a **dollar figure and the transaction that fixes it**.

So the differentiator is not the finding catalogue, which someone else reached too. It is
**mainnet, valuation, and a remedy** — and the first of those is a facilitator choice
([§6.5](#65-the-facilitator-and-why-everyone-else-is-on-testnet)) rather than a hard problem.


### 3.15 The two SDK lineages, and a peer conflict that will break the install

Hedera's SDK has been renamed, both names are live on npm, and **the two packages Fallow
needs disagree about which version of the new one to use.** Read from the npm registry on
2026-12-03:

```
@x402/hedera 2.33.0                     dependencies
    @hiero-ledger/sdk    2.90.1         <- exact, no range
    @hiero-ledger/proto  2.32.0
    @x402/core          ~2.33.0

@hashgraph/hedera-wallet-connect 2.1.3  peerDependencies
    @hiero-ledger/sdk    2.79.0         <- exact, no range, and ELEVEN MINORS BEHIND
    @hiero-ledger/proto ^2.25.0
    ethers              ^6.13.5
    @reown/appkit       ^1.8.10
    @reown/walletkit    ^1.2.8

@hashgraph/sdk 2.81.0                   the OLD lineage. Fallow does not use it.
```

**`@x402/hedera` pins `@hiero-ledger/sdk` at 2.90.1 and `hedera-wallet-connect` pins it at
2.79.0, both exactly.** Installing both in one package produces an unsatisfiable peer
graph. This is the single most likely thing to cost a day mid-build.

**The fix is already the architecture, and this is the strongest justification for it.**
`fallow-api` (the x402 resource server, Node) and `fallow-web` (WalletConnect, browser) are
*separate packages in the pnpm workspace with separate `node_modules`*
([§4.1](#41-components)), so each resolves its own `@hiero-ledger/sdk` and the two never
have to agree. A single-package Next.js app — the obvious shape for this product — cannot
install.

Two consequences recorded for the build:

- **Use `@hiero-ledger/sdk`, never `@hashgraph/sdk`.** The code in
  [§4.4](#44-data-flow-of-one-fix-and-one-receipt) imports from the former deliberately.
- **`fallow-core` depends on neither.** It is pure functions over a `Snapshot`
  ([§4.2](#42-the-separation-that-makes-an-unsigned-transaction-product-safe)), so the
  transaction-building helper that needs the SDK lives in `fallow-api`, and the conflict
  cannot reach the finding logic.

### 3.16 There is no merchant economy to sell to

This killed an earlier version of the product, so the measurement is kept.

Hedera's own SEC filing states merchants *"have only recently begun accepting HBAR as a
means of payment"*. Native Agent Accounts are scheduled for **mainnet in Q2 2027**. Rather
than rest on either, a full day of USDC movement was walked — USDC (`0.0.456858`) being
the rail any merchant integration would use.

```
Complete 24h, 12 parallel slices, 3,579 pages, 0 errors:
  transactions moving USDC        5,161
  distinct senders / receivers    191 / 182
  distinct fee payers             139
  value moved                     $6,447,811
  median payment                  $199.95   p90 $1,000   p99 $29,927   max $668,272
  largest receiver                0.0.3964804 at 29.9%  = the SaucerSwap USDC/HBAR pool
  top 8 sender->receiver pairs    43.0% of all USDC transactions
  busiest single pair             0.0.3964804 -> 0.0.1686527, 113 times in 3 hours
  mirrored pair                   0.0.439415 sent 0.0.439717 exactly $1,123,310
                                  while 0.0.439717 sent back exactly $598,427
  most repeated exact amounts     $200.00 x37, $1,000.50 x22
```

Nobody buys anything for $1,000.50; that is a bot's position size. Eight address pairs
carrying 43% of traffic with a DEX pool on one end of six of them is machine
round-tripping and treasury movement. **Merchant and agent features are a roadmap hook,
not a market. The customer who exists today is the large HBAR holder**
([§3.6](#36-the-enumerable-customer-base)).

---

## 4. System architecture

### 4.1 Components

```
                     ┌────────────────────────────────────────────┐
                     │  Hedera mainnet mirror node (free, no key) │
                     └────────────────────┬───────────────────────┘
                                          │ read-only HTTP
                     ┌────────────────────▼───────────────────────┐
   paste an id  ───►  │  fallow-core   (pure, no I/O of its own)   │
                     │   detect(id) → Kind                         │
                     │   scan(Kind, Snapshot) → Finding[]          │
                     │   price(Finding[], rate) → Blueprint        │
                     │   remedy(Finding) → RemedySpec | null      │
                     └────────┬───────────────────────┬────────────┘
                              │                       │
         ┌────────────────────▼──────┐   ┌────────────▼─────────────────┐
         │ fallow-web  (Next.js)     │   │ fallow-api  (x402 server)    │
         │  free scan, no wallet     │   │  GET /v1/scan/{id}  paid     │
         │  signs via WalletConnect  │   │  machine clients, HBAR 0.0.0 │
         └────────────┬──────────────┘   └────────────┬─────────────────┘
                      │ unsigned bytes                │ fees in
                      │                               │
         ┌────────────▼───────────────────────────────▼─────────────────┐
         │ fallow-agent   (its own Hedera account, ECDSA)               │
         │   publishes findings + receipts to one HCS topic             │
         │   watches /accounts/{id}/rewards for outcomes                │
         │   stakes its own treasury, scanned daily by fallow-core      │
         └────────────┬─────────────────────────────────────────────────┘
                      │ CONSENSUSSUBMITMESSAGE  ($0.00028 each)
         ┌────────────▼─────────────────────────────────────────────────┐
         │ HCS topic  — the authoritative, unbackdatable record         │
         └────────────┬─────────────────────────────────────────────────┘
                      │ replayed on boot
         ┌────────────▼─────────────────────────────────────────────────┐
         │ Postgres  — a cache of the topic, and nothing else           │
         └──────────────────────────────────────────────────────────────┘
```

Five packages, in a pnpm workspace:

| Package | Contains | Depends on the network? |
| --- | --- | --- |
| `fallow-core` | detection, the finding catalogue, pricing, remedy building | **No.** Pure functions over a `Snapshot` |
| `fallow-mirror` | the only code that makes HTTP calls to the mirror node | Yes, read-only |
| `fallow-tx` | encodes a `RemedySpec` into unsigned bytes. **The only package that depends on the Hedera SDK**, and it holds no key | No |
| `fallow-agent` | the account, the topic, the receipt watcher, the books | Yes, writes |
| `fallow-api` | the x402 resource server | Yes |
| `fallow-web` | the page a stranger uses with no wallet | No, calls `fallow-api` |

### 4.2 The separation that makes an unsigned-transaction product safe

`fallow-core` is pure and has no network access, no key material and no clock of its own.
It takes a `Snapshot` — a plain object of everything `fallow-mirror` read, with the
timestamp it was read at — and returns findings. Three consequences:

- **Every finding is reproducible from a fixture.** A judge can be handed the JSON
  snapshot of `0.0.8428337` and get byte-identical findings offline. This is how
  [§12.1](#121-unit-tests-over-recorded-snapshots) works and why the test suite needs no
  network.
- **The code that reads cannot write.** `fallow-mirror` exposes only `GET`. The signing
  key lives in `fallow-agent` and nothing in the scan path can reach it.
- **`remedy()` returns bytes, never a sent transaction.** The function's return type is
  a `RemedySpec` — the account, the operation, the one new value — and `fallow-tx`
  encodes it to frozen, unsigned bytes. Neither has access to a signer by construction:
  `fallow-core` depends on no SDK at all, and `fallow-tx` depends on the SDK but holds no
  key. Measured: a staking fix is **210 unsigned bytes** and signing the same transaction
  takes it to **525**, which is how a test proves what leaves here is unsigned.

### 4.3 Data flow of one scan

```
1. id arrives, normalised against HEDERA_ENTITY_ID_REGEX or an EVM 0x address
2. fallow-mirror.detect(id)      -> 1 request for a contract, 4 for an account (§5.3)
3. fallow-mirror.snapshot(kind)  -> 6 further requests for an account, in parallel
                                    plus 1 per held token, capped at 10  (3.8)
4. fallow-mirror also fetches /network/nodes (cached 60s) and
                              /network/exchangerate (cached 60s)
5. fallow-core.scan(kind, snapshot)  -> Finding[]        (pure, ~1ms)
6. fallow-core.price(findings, rate) -> Blueprint
7. fallow-agent publishes the blueprint digest to the topic   (fire and forget)
8. the Blueprint is returned
```

**13 requests cold, 10 warm for an account holding no tokens**, plus one per held token
up to ten ([§3.2](#32-the-mirror-node-is-free-and-unmetered-and-this-is-how-fast-it-actually-is)),
against an endpoint measured at ~9 requests/second sustained. Measured end to end against
mainnet on 2026-12-03: 10 requests and 2.50s for `0.0.8428337`, 11 and 2.33s for
`0.0.640701`, 12 and 1.12s for the contract `0.0.3964804` whose two held tokens are read
in full.

The detector's fourth probe is `GET /accounts/{id}`, and the snapshot reads that endpoint
again rather than reusing the probe's body. That is one avoidable request, kept on purpose:
threading a response body out of the detector would couple what an id *is* to what the
scanner then *reads*, and the budget is 13 free GETs either way. The earlier figure of 12
assumed the reuse that the code does not do — correction 24 in
[§16](#16-corrections).

### 4.4 Data flow of one fix, and one receipt

```
     holder                   fallow                      Hedera
       │                        │                            │
       │  GET /scan/0.0.8428337 │                            │
       │───────────────────────►│  reads mirror node ───────►│
       │                        │  publishes FINDING  ──────►│  topic seq n, network ts
       │◄── Blueprint + unsigned AccountUpdateTransaction ───│
       │                        │                            │
       │  signs in own wallet (HashPack / Blade / Kabila)     │
       │─────────────────── CRYPTOUPDATEACCOUNT ────────────►│  $0.00021, their key
       │                        │                            │
       │                        │  watcher polls             │
       │                        │  /accounts/{id}/rewards ──►│
       │                        │                            │
       │                        │  first reward after the fix lands
       │                        │  publishes RECEIPT  ──────►│  topic seq m > n
```

The holder's wallet is the only thing that ever holds their key. Fallow's contribution to
the fix transaction is the bytes and the explanation.

**The unsigned transaction**, in full, using `@hiero-ledger/sdk`:

```ts
import { AccountUpdateTransaction, AccountId, Transaction } from "@hiero-ledger/sdk";

// remedy for FINDING_DEAD_NODE / FINDING_UNSTAKED / FINDING_DILUTED_NODE
const tx = new AccountUpdateTransaction()
  .setAccountId(AccountId.fromString(target))   // the holder's own account
  .setStakedNodeId(bestNodeId)                  // chosen per §8.3
  .setDeclineStakingReward(false)
  .setTransactionMemo("fallow:fix:" + findingId)
  .freezeWith(client);                          // client is read-only; it never signs

const bytes: Uint8Array = tx.toBytes();         // this is what crosses the wire
```

`setStakedNodeId(-1)` is the documented sentinel that *clears* a staking election, and is
offered only as an explicit "unstake me" action, never as a remedy.

Nothing in the Fallow process signs this. `freezeWith` needs a client only for the node
account id and transaction id; the resulting bytes carry no signature, and a wallet
reconstructs, displays and signs them.

### 4.5 Why the topic is the database, and Postgres is the cache

This is the decision that moves state, and it is why the receipt loop is in the
architecture from the first commit rather than bolted on.

- **The topic is authoritative.** Every finding Fallow has ever published and every
  outcome it has ever observed is a message on one HCS topic, ordered by a sequence number
  and timestamped by the network, with a `running_hash` over all prior messages
  ([§3.12](#312-hcs-message-shape-and-limits)).
- **Postgres holds nothing that is not derivable from the topic.** On boot, Fallow replays
  `/topics/{id}/messages?order=asc` from sequence 1 and rebuilds its state. The database
  exists for query speed and for the web page's pagination, not as a source of truth.
- **Therefore Fallow's track record survives Fallow.** If the server is deleted, the record
  is still on mainnet and still verifiable by anyone with `curl`. If the database is
  tampered with, the replay disagrees with it and a test catches the divergence
  ([§12.2](#122-adversarial-and-invariant-tests)).
- **And Fallow cannot rewrite its own history.** It can only append. A finding it got wrong
  stays on the topic at its original sequence number, next to the receipt that contradicts
  it.

Had the receipt loop been added later, the natural design would have been "Postgres is
truth, HCS is an export", and an export is worth nothing: an export is a claim about
history made by the party whose history it is.

### 4.6 Why there is no keeper and no cron on the critical path

The receipt watcher is the only background process, and it is **not** on the critical
path: if it stops, scans still work, payments still work, and the topic simply stops
gaining receipts until it restarts, at which point it catches up by replay. It has no
key beyond the agent's own and it can take no action other than appending to the topic.

There is deliberately no keeper that acts on a user's behalf, because there is nothing it
could be authorised to do ([§2.1](#21-the-one-invariant)).

---

## 5. The scanner

### 5.1 The `Finding` type

The type system enforces [§2.4](#24-a-finding-is-costed-only-when-the-arithmetic-is-defensible):
a finding is either costed or flagged, and the two are different shapes.

```ts
type Severity = "costed" | "flagged" | "info";

interface FindingBase {
  id: string;              // stable slug, e.g. "dead-node"
  kind: Kind;              // which input type produced it
  title: string;           // one line, plain English, no jargon
  evidence: Evidence[];    // every field read, with its endpoint — see below
  readAt: string;          // consensus timestamp of the snapshot
}

interface Evidence {
  endpoint: string;        // "/accounts/0.0.8428337"
  field: string;           // "pending_reward"
  value: string | number;  // 1374230720
}

interface CostedFinding extends FindingBase {
  severity: "costed";
  hbarPerYear: number;     // integer arithmetic throughout, six decimal places kept
  usdPerYear: number;      // floor(hbarPerYear * rateUsed * 100) / 100, exactly
  rateUsed: number;        // the rate, recorded so the figure can be recomputed
  oneOff: boolean;         // true when the loss happens once rather than yearly
  remedy: RemedySpec;      // never null on a costed finding
}

interface FlaggedFinding extends FindingBase {
  severity: "flagged";
  whyNotCosted: string;    // mandatory. the exact reason the arithmetic is unsafe
  remedy: RemedySpec | null;
}

type Finding = CostedFinding | FlaggedFinding | InfoFinding;
```

**`remedy` is a declarative `RemedySpec`, not encoded bytes.** Building this changed it:
bytes need the Hedera SDK, and `fallow-core` must depend on neither SDK lineage
([§3.15](#315-the-two-sdk-lineages-and-a-peer-conflict-that-will-break-the-install)), so a
spec names the account, the operation and the one new value, and `fallow-tx` turns it into
bytes. The result is better than the original design: the finding logic cannot reach a
signer, because there is no signer anywhere in its dependency tree.

**`hbarPerYear` keeps six decimal places, and `usdPerYear` is derived from it exactly.**
Flooring the HBAR figure to a whole number made the dollar figure irreproducible: a
13.742307 HBAR finding printed `13` and `$0.66`, while a reader multiplying 13 by the rate
gets `$0.62` — 6% off, on precisely the number the card invites them to check
([§16](#16-corrections) item 19).

Two rules a compiler can enforce and a test does check:

- `CostedFinding` has no optional `usdPerYear` and no optional `remedy`. If a finding
  cannot produce both, it is not a `CostedFinding` and will not typecheck as one.
- `FlaggedFinding.whyNotCosted` is required and non-empty. A flagged finding that cannot
  explain itself does not compile.

### 5.2 The finding catalogue

Each row is: the join, the endpoints, the threshold source, the dollar formula, and the
remedy. `R` is `reward_rate_start` of the node, `CAP` is the maximum
`reward_rate_start` across the 31 live nodes (**read, not hardcoded** — it was 4966 on
2026-12-03), `B` is the balance in HBAR, `rate` is USD per HBAR from
`/network/exchangerate`.

#### Account findings

| id | severity | test | dollars per year | remedy |
| --- | --- | --- | --- | --- |
| `dead-node-zero` | **costed** | `staked_node_id` ∉ live node ids **and** node ∈ {2,8,23} | `B * CAP/1e8 * 365 * rate` | `AccountUpdateTransaction.setStakedNodeId(best)` |
| `dead-node-unknown` | **flagged** | `staked_node_id` ∉ live node ids, other ids | — (`whyNotCosted`: implied-rate denominator unsafe, §16) | same |
| `unstaked` | **costed** | `staked_node_id == null` and `decline_reward == false` | `B * CAP/1e8 * 365 * rate` | same |
| `diluted-node` | **costed** | `R < CAP` | `B * (CAP - R)/1e8 * 365 * rate` | same |
| `declining-rewards` | info | `decline_reward == true` | — | offer `setDeclineStakingReward(false)` |
| `pending-will-lapse` | **costed** | `pending_reward > 0` and days since last reward > 300 | `pending_reward/1e8 * rate` (one-off, not per year) | any balance-changing tx; a 1 tinybar self-transfer suffices |
| `crypto-allowance-open` | **flagged** | `/allowances/crypto` non-empty | — (the spender's intent is unknowable) | `AccountAllowanceApproveTransaction` with amount 0 |
| `token-allowance-open` | **flagged** | `/allowances/tokens` non-empty | — | same, per token |
| `nft-approved-for-all` | **flagged** | `/allowances/nfts` has `approved_for_all: true` | — | `AccountAllowanceDeleteTransaction` |
| `holds-freezable-token` | info | any held token has `freeze_key` or `wipe_key`, read from `/tokens/{id}` | — | none; disclosure only |
| `holds-taxed-token` | info | any held token has `fractional_fees` **or** `fixed_fees`, read from `/tokens/{id}` | — | none; disclosure only |

#### Fungible token findings (`type == FUNGIBLE_COMMON`)

| id | severity | test | remedy |
| --- | --- | --- | --- |
| `transfer-tax-pct` | info | `custom_fees.fractional_fees` non-empty — report `numerator/denominator` | none |
| `transfer-tax-flat` | info | `custom_fees.fixed_fees` non-empty — report the flat amount and its asset | none |
| `tax-is-raisable` | **flagged** | `fee_schedule_key != null` | none; the issuer's power is the finding |
| `can-freeze` | **flagged** | `freeze_key != null` | none |
| `can-wipe` | **flagged** | `wipe_key != null` | none |
| `can-pause` | **flagged** | `pause_key != null` | none |
| `token-reconfigurable` | **flagged** | `admin_key != null` | none; **added after the fact** — see below |
| `supply-unbounded` | **flagged** | `supply_key != null` and `supply_type == INFINITE` | none |

`token-reconfigurable` was **not** in this table when it was first written, and the NFT
table below did have `collection-reconfigurable` for the identical field. That asymmetry was
an oversight rather than a decision: an admin key lets an issuer add a power the token does
not have today, so a fungible holder was being told less than an NFT holder about the same
risk. USDC is the case that exposed it — `admin_key` set, `wipe_key` absent, and the first
can produce the second.

#### NFT collection findings (`type == NON_FUNGIBLE_UNIQUE`)

| id | severity | test | remedy |
| --- | --- | --- | --- |
| `royalty` | info | `custom_fees.royalty_fees[].amount` — report `numerator/denominator` | none |
| `royalty-is-raisable` | **flagged** | `fee_schedule_key != null` with a royalty set | none |
| `royalty-no-fallback` | info | `royalty_fees[].fallback_fee == null` — a zero-value transfer pays no royalty | none |
| `collection-reconfigurable` | **flagged** | `admin_key != null` | none |
| `can-wipe-nft` | **flagged** | `wipe_key != null` | none |

#### Contract findings

| id | severity | test | remedy |
| --- | --- | --- | --- |
| `contract-mutable-admin` | **flagged** | `/contracts/{id}.admin_key != null` | none |
| `contract-is-also-account` | info | answers `/accounts` too; report its HBAR balance and staking state | if unstaked, the **`ContractUpdateTransaction`** variant |
| `contract-unstaked` | **costed** | contract balance > 0 and `staked_node_id == null` | `ContractUpdateTransaction.setStakedNodeId(best)` |

A contract holding HBAR is subject to exactly the same staking defect as an account, and
`ContractUpdate` is the second transaction type the HIP text names as able to set those
fields ([§3.9](#39-staking-is-settable-only-by-a-hapi-transaction-the-evm-route-is-not-live)).
This is a finding class nobody is looking at.

#### Topic findings

| id | severity | test | remedy |
| --- | --- | --- | --- |
| `topic-admin-key` | info | `admin_key != null` — the topic is mutable | none |
| `topic-has-fees` | info | HIP-991 custom fees set — submitting costs more than the base fee | none |

### 5.3 The detector

Order is fixed and non-negotiable, because a contract answers `/accounts` as well as
`/contracts` ([§3.7](#37-id-type-detection-and-the-one-overlap-that-matters)).

```ts
async function detect(id: string): Promise<Kind> {
  if (/^0x[0-9a-fA-F]{40}$/.test(id)) id = await resolveEvmAddress(id);  // via /accounts/{0x..}
  if (!HEDERA_ENTITY_ID_REGEX.test(id)) throw new BadId(id);

  if (await ok(`/contracts/${id}`))  return "contract";   // MUST be first
  const t = await get(`/tokens/${id}`);
  if (t) return t.type === "NON_FUNGIBLE_UNIQUE" ? "nft" : "token";
  if (await ok(`/topics/${id}`))     return "topic";
  if (await ok(`/accounts/${id}`))   return "account";    // MUST be last
  throw new NotFound(id);
}
```

- A **schedule id** and a **file id** share the `0.0.N` shape and answer none of the four.
  They fall through to `NotFound`, which the UI renders as *"this is a valid Hedera id but
  not something Fallow scans"* rather than as an error.
- An EVM `0x` address is resolved through `/accounts/{0x…}`, which the mirror node accepts
  directly. Never hand-derive a long-zero id
  ([§3.13](#313-hedera-landmines-carried-forward-and-re-verified)).
- The detector costs 1 request for a contract and 4 for an account, which is why the
  common case is not the cheapest case. Accepted: a wrong classification is worse than
  three extra free requests.

### 5.4 Choosing the replacement node

A remedy is only as good as the node it points at. `best` is chosen by
[§8.3](#83-choosing-the-replacement-node) and it is **not** simply "the highest rate",
because recommending one node to everyone would saturate it and recreate the defect.

---

## 6. The agent's own books

This is the section the track is actually scored on. The **Most Profitable Agent**
qualifications, as another entrant's submission pack reproduces them:

1. an own Hedera account that **earns and spends**;
2. revenue from **counterparties other than the builder**;
3. it **pays for at least one of its own inputs**;
4. a **revenue and cost ledger viewable on HashScan**;
5. it **keeps running without top-ups**.

Plus a public repository and a demo video.

**Item 5 was missing from this document until 4 December**, and it is the one Fallow is
structurally best placed to meet, so it is now stated as arithmetic rather than intent
([§6.4](#64-why-it-cannot-spend-itself-to-death)). All five are computed from the topic by
`sustainability()` in `@fallow/agent` and rendered at `/books`, each reading **unmet until
the chain says otherwise** — a judge table that cannot show `false` is a brochure.

### 6.1 The account

```
fallow-agent account   ECDSA with an EVM alias (per §3.13 item 8)
staked_node_id         a node verified at the full published rate, re-checked daily
decline_reward         false
```

Fallow's treasury being staked is not decoration: it is the product applied to itself, and
it means the income statement has two revenue lines, one of which requires no customers.

### 6.2 The record format

Every message is a single line under 1024 bytes so that it is one consensus entry with one
sequence number ([§3.12](#312-hcs-message-shape-and-limits)). Four record types:

```
FINDING  v1 | ts | target | finding_id | severity | hbar_per_yr | usd_per_yr | rate | tx_hash
RECEIPT  v1 | ts | target | finding_id | fix_tx_id | realised_tinybar | finding_seq
REVENUE  v1 | ts | payer  | amount_tinybar | asset | what_was_sold
COST     v1 | ts | payee  | amount_tinybar | asset | what_it_bought
```

`finding_seq` on a `RECEIPT` points back at the sequence number of the `FINDING` it
settles, which is what makes the prediction-then-outcome ordering checkable by a third
party without trusting Fallow's own database. The long-form blueprint is **not** on the
topic; `tx_hash` is the SHA-384 of the canonical blueprint JSON, so the served document
can be checked against the dated commitment.

The income statement is therefore not a document Fallow writes. It is a reduction over the
`REVENUE` and `COST` records, computable by anyone from the topic alone — which is exactly
what *"revenue and cost ledger viewable on HashScan"* asks for.

Two decisions the format forced, both settled when it was implemented:

**A field containing a `|` is refused at write time, never escaped.** `what_was_sold` and
`what_it_bought` are free text, and a pipe inside one of them would shift every field after
it, so the line would decode *successfully* into a different record. That is worse than
failing, because nothing downstream can tell. Escaping was rejected because the reason for
a pipe-delimited line is that a human can read it on HashScan, and an escaped line is not
readable by eye. Encoding therefore throws on a separator, a newline or an empty field, and
a test asserts each case.

**The topic has no submit key, so anybody can append to it.** That is deliberate — a submit
key would make the record Fallow's private log rather than a public one — and it means the
replay must expect messages it cannot read. It counts them and reports the count in the
books rather than dropping them, because silently discarding what we cannot parse would let
a stranger's message quietly change our own totals. What it will not do is let a foreign
message *contribute* to revenue: a record only counts if this codec can read every field of
it.

**An amount that will not parse is an error, not a zero.** A silent zero understates a cost
and so overstates the net, and that is the one direction an income statement must never err
in.

### 6.3 The payment surface

Two priced surfaces and one free one.

| Surface | Who | Price | Mechanism |
| --- | --- | --- | --- |
| `fallow-web` scan | humans | **free** | none — the input side costs Fallow nothing |
| `GET /v1/scan/{id}` | agents | **$0.01-equivalent in HBAR per call** | x402 `exact`, asset `0.0.0`, priced as an explicit tinybar `AssetAmount` |
| `POST /v1/watch/{id}` | humans | flat monthly, in HBAR | x402 `exact`, asset `0.0.0` |

Decisions, each with its reason:

- **Priced in HBAR (`0.0.0`), not a stablecoin.** HBAR needs no token association
  ([§3.13](#313-hedera-landmines-carried-forward-and-re-verified) item 9) and cannot carry
  a custom transfer fee, which sidesteps `ErrCustomFeeAsset` entirely
  ([§3.11](#311-x402-on-hedera-verified-from-the-package-rather-than-from-a-blog-post)).
- **Alias policy left at its default, deliberately.** This reverses an earlier decision
  here. The policy governs `payTo` — the account Fallow is paid into — and not the payer, so
  the default `reject` already passes for Fallow's plain `0.0.N` account, while `allow` would
  switch off a check that exists to stop Fallow quoting a receiving address the facilitator
  cannot resolve. It is a facilitator-side option in any case
  ([§3.11](#311-x402-on-hedera-verified-from-the-package-rather-than-from-a-blog-post) trap 2).
- **The price is converted from USD to tinybar by Fallow, not by x402.** A Money string
  resolves to USDC and cannot be made to mean HBAR, so `@fallow/x402` computes the tinybar
  amount integer-first at the rate read from `/network/exchangerate` and rounds **up**, so a
  rounding error can never underprice a call. One consequence to state plainly: the quoted
  tinybar moves with the HBAR rate, so two `402` responses minutes apart can legitimately
  name different amounts for the same $0.01. HBAR moved 8.5% during the first evening of this
  build, so that is not hypothetical.
- **$0.01 per call** matches the observed global x402 median and is 20× the nearest rival's
  0.01 HBAR (~$0.0005), justified because the response is a costed finding rather than a
  restated balance ([§3.14](#314-the-competitive-field-measured-on-chain)).
- **Not a share of recovery.** A success fee would require either custody or trust, and
  [§2.1](#21-the-one-invariant) forbids the first. The HCS record is the marketing instead.
- **The first external counterparty is a named one.** A participant in the event Discord
  publicly solicited x402 services to buy. That is the cheapest path to the *"revenue must
  come from counterparties other than the builder"* qualification, and it should be
  arranged before the endpoint is polished rather than after
  ([§13](#13-build-order)).

---

### 6.4 Why it cannot spend itself to death

The fifth qualification is *"keeps running without top-ups"*, and it is answered with two
measured numbers rather than a promise.

| | Tinybar | Source |
| --- | --- | --- |
| One paid call earns | **19,158,557** | $0.0086 at $0.045000/HBAR — priced in tinybar, so the dollar figure moves |
| One HCS message costs Fallow | **356,025** | `CONSENSUSSUBMITMESSAGE` median over Fallow's own 14 |
| …but it carries 100 findings | **3,560** each | one Merkle root per batch ([§6.6](#66-what-the-field-taught-us-and-what-we-did-differently)) |
| Margin | **5,381×** | both sides measured, neither assumed |
| Unbatched, one record per finding | **53.8×** | the same division without the Merkle root |

Paid work therefore cannot run the treasury down. **Unpaid work can** — the free scan is the
only thing that spends with nothing coming back — so the free scan is what stops first. Three
stances, in `@fallow/agent`:

- **normal** — publish everything.
- **frugal** — below 200 records of headroom, publish only for work somebody paid for. The
  free scan still *answers*; it is simply not written to the topic.
- **paused** — below the floor, spend nothing at all.

**The floor is one whole HBAR, and that number is not arbitrary.** Staking rewards accrue on
whole HBAR, so a treasury that drifts below 1 HBAR stops earning anything and the revenue
line that needs no customers silently becomes zero. Pausing above that line is what keeps the
income statement honest.

Each change of stance is published as a `POLICY` record, because an agent that merely claims
to be frugal is indistinguishable from one that got lucky.

### 6.5 The facilitator, and why everyone else is on testnet

x402 settlement needs a facilitator, and the choice of one decides whether an agent can be
paid on mainnet at all.

```
GET https://api.blocky402.com/supported
  {"kinds":[{"x402Version":2,"scheme":"exact","network":"hedera:mainnet",
             "extra":{"feePayer":"0.0.10571514"}}],
   "extensions":["bazaar"],"signers":{"hedera:*":["0.0.10571514"]}}
```

Read live on 2026-12-04. Three things follow:

1. **`hedera:mainnet` with scheme `exact` is supported**, which is exactly what Fallow needs.
2. **The facilitator is the fee payer.** `ExactHederaScheme.enhancePaymentRequirements` copies
   `supportedKind.extra.feePayer` into the payment requirements by itself, so Fallow pays no
   Hedera fee on settlement.
3. **`x402.org/facilitator` is testnet-only**, which is the mechanical reason every competitor
   measured in [§3.14](#314-the-competitive-field-measured-on-chain) is on testnet. Being paid
   on mainnet is not a harder engineering problem; it is a different facilitator.

`extensions: ["bazaar"]` advertises a discovery directory, but no public listing endpoint
answers at `/bazaar`, `/services` or `/resources`, so whether a resource server can be listed
for other agents to find is an **open question** ([§14](#14-open-items-and-known-limits)).

### 6.6 What the field taught us, and what we did differently

Two entrants were read in full on 4 December — not their READMEs, their source. Both are
good, and taking an idea from a rival and saying so is cheaper than inventing a worse one.

**From `Panmoni/preflight` — batch the receipts.** Its `merkle.ts` builds a SHA-256 tree over
check hashes so that many paid checks share one HCS message, with a per-check inclusion proof.
That is the single best idea in the field for this track, because the track is about margin and
this divides the marginal cost of recorded work. Fallow's version is in
[`merkle.ts`](packages/fallow-agent/src/merkle.ts), with three deliberate differences:

- **SHA-384, not SHA-256**, so one hash function spans the project and a batch leaf is the same
  `blueprintDigest` already published on a `FINDING`.
- **A `BATCH` record with a named algorithm** (`sha384-merkle-v1`), so a reader never has to
  guess which tree produced a root, and the decoder refuses any other value.
- **The books count what a batch commits to, not how many messages were sent.** A `BATCH` of
  250 adds 250 to `findings`. Counting messages would understate the work; counting the batch
  as one finding would be a lie in the other direction.

Both of its safety properties are kept and tested as adversarial cases: leaves and inner nodes
are **domain-separated** so a leaf cannot be passed off as a node, and an odd tail is
**promoted rather than self-paired**, because self-pairing lets `[a,b,c]` and `[a,b,c,c]` share
a root — a batch of three claiming a fourth finding it never made.

**From `dev-ayomide/hederamind-ascension` — measure your own unit cost.** Its policy engine
computes cost per call from its own ledger over a rolling window and prices at a target margin,
rate-limited so one noisy reading cannot move the price far. Fallow had a hardcoded unit cost,
which is exactly the kind of constant this document spends §16 complaining about, so
`measuredUnitCost()` now reads it from the agent's own `COST` records and falls back to the
mainnet median only below five samples — saying which of the two it used.

**Where we went simpler, on purpose.** Its ledger, and Preflight's, both carry application-level
payment-replay machinery: a `(type, txId)` dedup table in one, a five-state
`claimed → worked → settled` machine over `node:sqlite` in the other. Both exist because they
settle **after** the handler runs, under x402's `authorization` flow, so work can be done for a
payment that never settles. `ExactHederaScheme` also offers **`upfront`**, which settles before
the handler and, in the scheme's own words, *"re-runs verification (re-simulating) before it
submits, so it skips no check"*. Choosing `upfront` makes a failed settlement mean no work was
done, and needs no database at all — which matters for a serverless deployment where SQLite
would not survive the request. **Correction 32's lesson applies to designs as well as
constants: a mechanism is cheaper to delete than to maintain.**

**What we deliberately did not take.** Preflight's ENS and ERC-8004 identity layers belong to
other prizes. Its LLM-written reasons would put a model in the scan path, and Fallow's findings
are reproducible from a recorded fixture precisely because nothing in that path is
non-deterministic. Hederamind's demand-responsive pricing (±10% on call volume) is sound but
noise against a 5,381x margin.

## 7. User flows

### 7.1 The holder, with no wallet connected

1. Opens `fallow.xyz`, which shows one input and one pre-filled example:
   **`0.0.8428337`**.
2. Pastes an id. No connect button, no signature, no email.
3. Gets the blueprint: a single headline dollar figure, then one card per finding with
   the endpoint and field that produced it printed on the card.
4. The costed findings each have a **Fix** button, which is inert until a wallet is
   connected. This is deliberate — the value is visible before anything is asked for.

### 7.2 The holder, fixing it

1. Connects HashPack, Blade or Kabila via `@hashgraph/hedera-wallet-connect` (v2.1.3).
2. Presses **Fix**. The browser receives the unsigned `AccountUpdateTransaction` bytes
   from `fallow-api`, reconstructs them with `Transaction.fromBytes`, and hands them to
   the wallet.
3. The wallet displays the account being updated, the new `staked_node_id`, and the memo
   `fallow:fix:<finding-id>`. **The holder can see that the transaction changes exactly
   one field.**
4. They sign. Fee: $0.00021.
5. Fallow's watcher notices the first reward that lands after the fix and appends the
   `RECEIPT` to the topic.

### 7.3 The agent

```bash
# a machine client with a Hedera account and no browser
curl -s https://api.fallow.xyz/v1/scan/0.0.8428337
# -> 402 Payment Required, with x402 paymentRequirements (asset 0.0.0, hedera:mainnet)
# the @x402/fetch wrapper pays and retries automatically, then:
# -> 200 { headline: {...}, findings: [...], remedies: [...] }
```

### 7.4 The judge

This flow is the deliverable, and it is designed to need nothing from us.

1. Open the live page. Paste `0.0.8428337`. See **17,177,968 HBAR, staked to node 2, node
   2 does not exist, nothing earned since 22 July 2025.**
2. Check it without Fallow, in two requests:
   ```bash
   curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/accounts/0.0.8428337" \
     | jq '{balance:.balance.balance, staked_node_id, pending_reward}'
   curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/network/nodes?node.id=eq:2" \
     | jq '.nodes | length'      # -> 0
   ```
3. Read Fallow's own books by replaying the topic, with no access to our server:
   ```bash
   curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/topics/<TOPIC>/messages?order=asc&limit=100" \
     | jq -r '.messages[] | "\(.sequence_number) \(.consensus_timestamp) \(@base64d "\(.message)")"'
   ```
4. Confirm a prediction preceded its outcome: find a `RECEIPT`, take its `finding_seq`,
   and check that the `FINDING` at that sequence has an earlier consensus timestamp than
   the `fix_tx_id`'s own.
5. Run the test suite with no network and no keys: `pnpm test`.

---

## 8. The arithmetic

### 8.1 Integer first, float last

All chain values are integers: tinybar, tinybar-per-hbar-per-day, fee numerators. The
rule is that **every multiplication happens in integer arithmetic and the conversion to a
display float happens exactly once, at the end.**

```ts
// forgone reward, in tinybar per year, exactly
const tinybarPerYear = (balanceTinybar / 100_000_000n) * BigInt(CAP - R) * 365n;
// ^ balance in whole HBAR, times tinybar-per-hbar-per-day, times days

const usdPerYear = Number(tinybarPerYear) / 1e8 * rate;   // the only float step
```

**Fixtures assert the HBAR figure, never the USD figure.** Writing this document mixed two
HBAR prices — $0.050794 from an earlier run and $0.048099 from a later one — and quoted
`0.0.640701` as forgoing $2,527,441/yr when at the pinned rate it is $2,392,768. The HBAR
figure, 49,746,739/yr, was identical in both. So **the chain figure is the assertion and the
USD figure is a presentation detail** carrying the rate it was computed at
([§16](#16-corrections) item 17).

`balanceTinybar / 100_000_000n` truncates sub-HBAR dust, which is the correct direction:
rewards accrue on whole HBAR staked, and truncating **understates** the finding. Every
rounding in Fallow rounds against Fallow's own headline number.

### 8.2 The three formulas

With `B` = balance in whole HBAR, `CAP` = max `reward_rate_start` across live nodes,
`R` = the node's own `reward_rate_start`, `rate` = USD/HBAR:

```
unstaked          forgone/yr = B * CAP       / 1e8 * 365 * rate
dead node (zero)  forgone/yr = B * CAP       / 1e8 * 365 * rate
diluted node      forgone/yr = B * (CAP - R) / 1e8 * 365 * rate
pending will lapse  one-off  = pending_reward / 1e8 * rate
```

Worked, on `0.0.8428337` at `rate = 0.048099`:

```
B    = 17,177,968 HBAR
CAP  = 4966 tinybar/hbar/day
      17,177,968 * 4966 = 85,305,789,088 tinybar/day
      / 1e8 = 853.06 HBAR/day
      * 365 = 311,366 HBAR/yr
      * 0.048099 = $14,976/yr          <- the costed finding
pending_reward = 13.74 HBAR = $0.66     <- the one-off, which is the proof it is broken
```

The $14,976 is the recurring loss; the 13.74 HBAR is the evidence. **Both go on the card,
because the second is what makes the first credible.**

### 8.3 Choosing the replacement node

Recommending the single highest-rate node to every user would saturate it and recreate the
defect Fallow sells against. So `best` is chosen as:

```ts
function bestNode(nodes: Node[], myBalanceHbar: number): number {
  const CAP = Math.max(...nodes.map(n => n.reward_rate_start));
  const headroom = (n: Node) =>
    Number(BigInt(n.max_stake) - BigInt(n.stake_rewarded)) / 1e8;   // HBAR before the cap

  return nodes
    .filter(n => n.reward_rate_start === CAP)          // full rate only
    .filter(n => !n.decline_reward)                    // the node itself must not decline
    .filter(n => headroom(n) > myBalanceHbar * 10)     // my stake cannot be what saturates it
    .sort((a, b) => headroom(b) - headroom(a))         // most headroom first
    [0]?.node_id ?? pickLeastSaturatedFullRate(nodes);
}
```

- **`headroom > balance * 10`** means a holder is never sent to a node their own stake
  would push over the cap, with an order of magnitude of margin.
- Sorting by headroom rather than randomly spreads load toward the emptiest full-rate
  nodes — on 2026-12-03 that was node 49 (1,192,635 HBAR against a 450,000,000 cap) and
  node 43 (6,491,648).
- There were **26 full-rate nodes** on 2026-12-03, so the filter is never empty in
  practice; the fallback exists for the case where saturation has spread.
- **This is advice, and it is labelled as advice.** Fallow does not claim the recommended
  node is well-operated, only that it currently pays the full published rate and has
  room. Node operator quality is explicitly out of scope
  ([§2.9](#29-what-is-explicitly-not-claimed)).

### 8.4 Why the headline is a sum of costed findings only

The blueprint's headline figure is `sum(f.hbarPerYear)` over costed findings. Flagged
findings contribute **zero** to it, even though some of them are certainly losing money.
The headline therefore understates, which is the only safe direction for a number a judge
will try to break.

**Recurring and one-off losses are summed separately.** A pot of pending rewards about to
lapse is money lost once, and folding it into a per-year figure would overstate that
figure. The blueprint carries `annualHbar` and `oneOffHbar`, and the USD form of each is
`null` rather than zero when the exchange rate is too old to present.

---

## 9. Failure modes

| Failure | Detection | Behaviour |
| --- | --- | --- |
| Mirror node unreachable or 5xx | request throws after 3 retries with backoff | serve nothing. **No cached findings are ever served as fresh** |
| Mirror node returns 400 | status check | **fail immediately, never retry** — a 400 is malformed, not transient (§3.13 item 1) |
| `/network/nodes` truncated to 25 | `links.next` present after the loop | hard error. A short node list silently corrupts `CAP` and every figure |
| Exchange rate stale | `/network/exchangerate.timestamp` older than 2h | serve HBAR figures, suppress every USD figure, show a banner |
| Control group drifts below 90% | nightly job (§12.5) | **demote every costed staking finding to flagged**, automatically |
| Snapshot partially failed | any required endpoint missing from `Snapshot` | omit the findings that depended on it; never infer a missing field |
| Topic publish fails | SDK error | the scan still returns. The publish retries, and a gap in the record is visible as a missing sequence, not as a silent loss |
| Postgres diverges from the topic | boot-time replay comparison | trust the topic, rebuild, log the divergence |
| x402 settlement pending | `ErrSettlementPending` | hold the response; do not serve before settlement confirms |
| Wallet rejects the transaction | no `CRYPTOUPDATEACCOUNT` appears | nothing to undo. The `FINDING` stays on the topic with no `RECEIPT`, which is honest |
| Recommended node saturates after we recommended it | next daily scan | the holder's next scan reports `diluted-node` against the node Fallow chose. **Fallow's own bad advice shows up in Fallow's own output**, by design |

---

## 10. Threat model

### 10.1 What an attacker cannot do

- **Cannot make Fallow move a user's money.** There is no code path that signs for a user
  and no key to steal that would help. Compromising the Fallow server yields the agent's
  own treasury and nothing else ([§2.1](#21-the-one-invariant)).
- **Cannot forge a recovery.** The reward payout is a network-authored transfer from
  `0.0.800`. Fallow can publish a false `RECEIPT`, and anyone can disprove it from the
  mirror node in one request, permanently, against a timestamp Fallow did not choose.
- **Cannot backdate a prediction.** The `running_hash` chain means inserting an earlier
  message requires rewriting every later one, which is not available on HCS.
- **Cannot get paid twice for the same call.** `InFlightGuard` in `@x402/hedera` is the
  replay guard; Fallow uses it rather than writing one.
- **Cannot poison a finding with a malicious id.** Input is matched against
  `HEDERA_ENTITY_ID_REGEX` or a 40-hex EVM address before any request is made, so an id
  cannot become path traversal or an SSRF target. The mirror node base URL is a constant,
  never taken from input.

### 10.2 What a malicious *target* can do

A scanned id is attacker-controlled data. A token name, a memo or a topic message is a
string an attacker chose.

- **All of it is untrusted and none of it is interpreted.** Token names, symbols and memos
  are rendered as text with escaping, never as HTML or markdown, and never passed to an
  LLM that could act on them.
- **A contract's `runtime_bytecode` is 41,000 characters on a real pool**
  ([§3.8](#38-token-nft-and-exposure-findings)). It is hashed and length-reported, never
  rendered and never decompiled.
- **A token can have 10,000 associated accounts and a deliberately enormous `custom_fees`
  array.** Every list read from the chain is bounded before iteration, and the bound is a
  constant, not a parameter.

### 10.3 What is deliberately trusted

- **The mirror node's honesty.** Fallow reads one public mirror node and does not
  cross-check against a second. A dishonest mirror node could fabricate a finding. This is
  stated rather than mitigated, because the user can re-check every figure against any
  other mirror node with the commands printed on the card.
- **The published `reward_rate_start`.** Licensed by the 102.3% control group
  ([§3.5](#35-the-control-group-that-licenses-every-dollar-figure)) and re-checked nightly.
- **The wallet.** Fallow hands over bytes; what the wallet displays is the wallet's
  responsibility. Fallow mitigates by keeping the transaction to a single changed field so
  that a wallet's display is easy for a human to verify.

---

## 11. Invariants

Each is enforced by a named test in [§12](#12-test-plan).

1. `fallow-core` makes no network call and reads no clock. *(enforced by a lint rule and
   a test that runs it with `fetch` deleted)*
2. No function in `fallow-core` has access to a private key or a signer.
3. A `RemedySpec` encodes to unsigned bytes which, decoded, set **exactly one** of the
   eleven account fields an `AccountUpdateTransaction` can set. The transaction memo lives
   on the envelope rather than the account body and so does not count — and it is what
   lets a wallet show the holder a single changed value.
4. Every `CostedFinding` has a non-null `usdPerYear`, a non-null `remedy`, and a
   `rateUsed` such that `floor(hbarPerYear * rateUsed * 100) / 100 === usdPerYear`
   **exactly**, not approximately.
5. Every `FlaggedFinding` has a non-empty `whyNotCosted`.
6. The headline figure equals the sum of costed findings and nothing else.
7. `CAP` is derived from the live node list at scan time and appears nowhere as a literal.
8. The node list used in any scan has length 31 or whatever `links.next` exhausts to —
   never 25.
9. Every finding carries at least one `Evidence` entry naming the endpoint and field it
   came from.
10. Replaying the topic from sequence 1 reproduces the database exactly.
11. `RECEIPT.finding_seq` always references an existing `FINDING` with a strictly earlier
    consensus timestamp.
12. Every rounding in the pricing path rounds the headline figure **down**.
13. No USD figure is served when the exchange rate is older than 2 hours.
14. A `Blueprint` survives `JSON.stringify`: no internal `bigint` reaches a finding.
15. Every user-facing number is grouped with an explicit locale, because
    `toLocaleString()` without one renders 448810000 as `44,88,10,000` on this machine.

---

## 12. Test plan

### 12.1 Unit tests over recorded snapshots

The fixture set is JSON captured from mainnet on 2026-12-03 and committed, so the suite
runs offline, in CI, and in front of a judge.

| Fixture | Asserts |
| --- | --- |
| `0.0.8428337` account, node 2 | `dead-node-zero`, costed, **311,366 HBAR/yr** (= $14,976 at the pinned rate) |
| `0.0.640701` account, unstaked, 2.74B HBAR | `unstaked`, costed, **49,746,739 HBAR/yr** *for the frozen snapshot* (= $2,392,768 at the pinned rate). The live account has since moved; a fixture asserts against its recorded JSON, never against the network |
| an account staked to node 20 | `diluted-node`, costed at `(4966-2403)` and not at `4966` |
| an account staked to node 24 | `dead-node-unknown`, **flagged**, `whyNotCosted` non-empty |
| `0.0.456858` USDC | `can-freeze`, `can-wipe`, both flagged; no account findings emitted |
| `0.0.10972921` KIDDOs NFT | `royalty` 5%, `royalty-is-raisable`, `royalty-no-fallback` |
| `0.0.3964804` pool | classified **contract**, not account; `contract-is-also-account` |
| `0.0.368908` topic | classified **topic**; no account findings |
| a schedule id | `NotFound`, rendered as "not something Fallow scans" |
| a 25-node truncated node list | **hard error**, not a silently wrong `CAP` |

### 12.2 Adversarial and invariant tests

- A token whose `name` is `<script>alert(1)</script>` renders escaped.
- A `custom_fees` array of 10,000 entries is bounded and does not hang the scan.
- A fabricated node list where every node is over cap: `bestNode` falls back rather than
  returning `undefined`.
- A `Snapshot` missing `/network/nodes`: zero staking findings, no crash, no inferred CAP.
- `fetch` deleted from the global scope: `fallow-core`'s whole suite still passes.
- A decoded `remedy` that touches two fields fails invariant 3.
- A `CostedFinding` constructed without `usdPerYear` fails to compile — asserted with a
  type-level test.
- **The control-group test:** recompute the implied realised rate for a committed sample of
  full-rate whales; assert median ≥ 90% of published. Below that, the costed staking
  findings are demoted. This is the test that protects every dollar figure in the product.
- Replay divergence: mutate a row in Postgres, boot, assert the divergence is detected.

### 12.3 Integration, against live mainnet and testnet

- Scan `0.0.8428337` live; assert the finding matches the fixture modulo the rate.
- Build a remedy for a **testnet** account Fallow controls, sign it, submit it, and assert
  `staked_node_id` changed and the fee was under 0.01 HBAR.
- Submit one `FINDING` and one `RECEIPT` to a testnet topic; read them back; assert
  `sequence_number` ordering and that each message is a single un-chunked entry under 1024
  bytes.
- Pay `GET /v1/scan/{id}` from a second account using `@x402/fetch`, from an **alias**
  account, and assert the `allow` policy works ([§6.3](#63-the-payment-surface)).
- Replay the testnet topic from sequence 1 and rebuild state from scratch.

### 12.4 The verification harness

`verify/verify_fast.py` and `verify/verify_slow.py` re-check **this document** against the
live network: every node rate, the flagship account, the eleven absent node ids, the
node-2 payout dates, the five fee medians, the detection table, the NFT collection, the
token sweep, the HCS sample, the rival's account, and both tier enumerations. It prints
PASS/FAIL per claim with claimed-vs-actual.

Its first run found **seven** problems in a document that had already been written
carefully, of which one was a specification bug and one was a build-breaking dependency
conflict ([§16](#16-corrections) items 12–16 and
[§3.15](#315-the-two-sdk-lineages-and-a-peer-conflict-that-will-break-the-install)). It is
part of CI and must pass before submission. **Run it before trusting any number here.**

```
verify_fast.py   74 passed,  4 failed on first run   -> all four fixed
verify_slow.py   22 passed,  1 failed on first run   -> drift, not error (see below)
```

### 12.5 The freshness gate

A nightly job, and a precondition on serving:

1. Re-read the node list and recompute `CAP`.
2. Re-run the control group; refuse to serve costed staking findings if median < 90%.
3. Re-check that nodes 2, 8 and 23 are still absent and still at zero accrual. **If any
   returns to the address book, `dead-node-zero` must stop being costed for it**, because
   the finding would then be wrong.
4. Re-count the enumerable customer base, and update the figures quoted in the README and
   on the page from that run rather than from this document.

Item 3 is the one that matters most: Fallow's headline finding is about an absence, and
**an absence claim decays on somebody else's schedule.**

**This is not theoretical, and the evidence is from re-verifying this document.** Between
the morning and the evening of 2026-12-03, `0.0.640701` spent **10,136,138 HBAR**, moving
its balance from 2,744,511,365 to 2,734,375,227 and its forgone reward from 49,746,739 to
**49,563,012 HBAR/yr**. Over the same hours the dead-node count moved 578 to 576, node 3's
stakers 133 to 132, node 24's 51 to 50, and the unstaked count 10,206 to 10,210. Nothing
structural changed; every figure did. **A number in this document is a reading, not a
fact about the world.**

---

## 13. Build order

The event window runs 3–10 December 2026, **but submissions close on Sunday 6 December at
12:00 EST — 17:00 UTC, 22:30 IST.** Two independent entrants' repositories state that same
moment, one as *"Sun Dec 6, 2026, 12:00 pm EST"* and one as *"7 ธ.ค. 2026 00:00"* Thai time;
ETHGlobal's own pages return HTTP 403 to automated requests, so it is confirmed from those two
and should be re-checked on the Hacker Dashboard. **The seven-day order below was written
against a 10 December submission and would have missed by four days.** The days after the 6th
are judging.

The surface a judge touches is built first and the depth second, because the best-engineered
entry still loses if the judge cannot reach it.

**Hedera's pool is $15,000 across several tracks**, each $7,000 split 1st $4,000 / 2nd $2,000
/ 3rd $1,000: *Most Profitable Agent*, *Smartest DeFi Agent* and *Built on Hedera
(Continuity)*. Selecting Hedera as a partner prize **covers all of its tracks as one of three
picks**, so one submission competes for both $7,000 pools and Fallow should be entered for the
DeFi-agent track as well at no extra cost.

| Day | Build | Done when |
| --- | --- | --- |
| **0** | Repo, pnpm workspace, `fallow-mirror` + `detect()`, the fixtures captured from mainnet | **done** — `pnpm test` passes offline, no build step |
| **0** | **Message the counterparty who is soliciting x402 services.** Before any code is polished | a reply |
| **1** | `fallow-core`: the account finding set, `Finding` types, pricing, the control-group test | **done** — `0.0.8428337` yields `dead-node-zero`, costed at 311,366 HBAR/yr, from a fixture |
| **1** | `fallow-tx`: `RemedySpec` to unsigned bytes, plus the one-field invariant | **done** — decoded remedy asserted; 47 tests across three packages |
| **2** | `fallow-web`: one input, the example id, the cards with their evidence. **No wallet** | **done** — every input kind resolves live; 86 tests pass |
| **2** | Deploy. Live URL. | **done** — https://fallow-hedera.vercel.app answers |
| **3** | The agent account (ECDSA, staked), the topic, `FINDING` publishing, topic replay | **record format, replay and books done and tested offline**; the account and topic need a funded key |
| **3** | `fallow-api` + x402 `exact`, HBAR `0.0.0`, price $0.01 | **pricing done and asserted against the installed package**; the paid route needs a facilitator and a funded key |
| **4** | The receipt watcher; a real end-to-end fix on **testnet** with a `RECEIPT` | `finding_seq` ordering asserted on-chain |
| **4** | **Mainnet**: one real paid call from an external counterparty; one own cost paid | both visible on HashScan |
| **5** | Token, NFT and contract finding sets; WalletConnect sign flow | **finding sets done** — all five kinds scan, 76 tests; WalletConnect outstanding |
| **5** | `BUSINESS.md` with the price, `README.md` with the judge table | a judge can self-serve |
| **6** | Re-measure every decaying figure (§12.5). Record the deltas | the page's numbers are from today |
| **6** | Demo video, ≤5 min, showing earning and spending | uploaded |
| **7** | Submit. Buffer. | submitted |

**Cut list, in the order things get cut:** contract findings; the topic findings; the
monthly watch endpoint; the NFT finding set; WalletConnect (the unsigned bytes can be
downloaded and signed in HashPack by hand for the demo). **Never cut:** the free scan,
`0.0.8428337` working live, the topic record, one real mainnet payment from a
counterparty that is not us.

---

## 14. Open items and known limits

Every **ASSUMPTION** and **UNVERIFIED** in this document, in one place.

1. **UNVERIFIED — whether `0x16a` staking functions are live on mainnet today.** HIP PR
   #1522 merged 2026-09-30, its own text says the fields are *"today settable only through
   the HAPI `CryptoUpdate` and `ContractUpdate` transactions"*, and the consensus-node
   implementation appeared still open. Fallow's HAPI path works either way, so this is an
   optimisation question, not a risk ([§3.9](#39-staking-is-settable-only-by-a-hapi-transaction-the-evm-route-is-not-live)).
2. **UNVERIFIED — why nodes 3, 14, 16, 24, 27 and 29 show 30–50% implied accrual.** Those
   findings are flagged, not costed, precisely because of this. Resolving it needs two
   `pending_reward` reads across a staking-period boundary, which takes a day.
3. **ASSUMPTION — that the 835 unstaked million-HBAR accounts are addressable.** They are
   very likely exchanges and custodians, which is unprovable from the ledger, and for a
   custodian not staking may be deliberate policy because rewards are taxable income on
   client assets. **$29.4M/yr is a measurement of forgone rewards, not a revenue forecast**
   ([§15.3](#153-who-the-customer-actually-is)).
4. **The moat is thin on the scanner and thick only on the record.** Any wallet could ship
   a saturation warning in a week. What they cannot ship in a week is a dated, hash-chained
   history of findings and outcomes ([§2.5](#25-the-recovery-receipt-and-why-the-track-record-cannot-be-faked-including-by-us)).
5. **The competitor-absence claim decays.** [§3.14](#314-the-competitive-field-measured-on-chain)
   was true at 2026-12-03 and must be re-measured before submission.
6. **Single mirror node.** No cross-check against a second provider
   ([§10.3](#103-what-is-deliberately-trusted)).
7. **The `@hiero-ledger/sdk` peer conflict is real and unresolved at the version level**:
   `@x402/hedera` wants 2.90.1 exactly, `hedera-wallet-connect` wants 2.79.0 exactly. The
   workspace split avoids it rather than solving it, and a future single-process deployment
   would hit it again
   ([§3.15](#315-the-two-sdk-lineages-and-a-peer-conflict-that-will-break-the-install)).
8. **`@x402/core` and `@x402/hedera` are at 2.33.0, published 2026-12-01.** Two days old
   across a 36-release history. Pin exact versions; expect a breaking change mid-build.
9. **Only the `exact` scheme exists for Hedera.** No metered or partial pricing is possible
   ([§3.11](#311-x402-on-hedera-verified-from-the-package-rather-than-from-a-blog-post)).
10. **The median Hedera account holds 0.02 HBAR** and only ~3.7–5.2% clear a $3 fee. Retail
   will not pay. The tail must, and that is why the free scan is free.
11. **No tax or accounting claim is made**, in any jurisdiction. IRS Rev. Proc. 2024-28 has
    been cited in this project's notes and **has not been read in full**; it is therefore
    cited nowhere in this document.
12. **Submission deadline unconfirmed** against the ETHGlobal dashboard; the 7-day map
    assumes 10 December.

---

## 15. Positioning

### 15.1 The one-paragraph version

Hedera staking is a standing instruction with no expiry. Nodes leave the address book and
nodes cross their reward cap, and when either happens nothing tells the holder: the wallet
still says staked, HashScan still says staked, and the rewards quietly stop. Fallow is an
agent that reads the chain, finds that defect, prices it in dollars, and hands back the
transaction that fixes it — without ever holding a key. It publishes every finding and
every outcome to a Hedera consensus topic, so its hit rate is a public number that it
cannot backdate, inflate or delete. It is paid by humans and by other agents, it stakes
its own treasury, and its books are a reduction over that same topic.

### 15.2 Pricing

| | Price | Why |
| --- | --- | --- |
| Human scan | **free** | the mirror node is free and unmetered; the input side costs nothing |
| Agent call | **$0.01-equivalent in HBAR** | the observed x402 global median; 20× the nearest rival because the answer is a valuation, not a restatement |
| Human watch | **flat monthly in HBAR** | recurring, because the defect recurs — a node can saturate next month |
| Share of recovery | **never** | it would require custody, and [§2.1](#21-the-one-invariant) forbids it |

### 15.3 Who the customer actually is

Not retail: the median Hedera account holds 0.02 HBAR. The customer is the large holder,
and uniquely for this product **the customer list is enumerable rather than estimated**,
because `account.balance` is a server-side filter. 10,206 accounts above 100,000 HBAR are
unstaked and not declining rewards. 578 are staked to a node that no longer exists. Those
are names, not a market-size estimate.

What is *not* claimed: that they will pay. Most are probably custodians, and some of their
inaction is probably policy. The honest statement is that Fallow can name every prospect
it has, for free, which is more than any comparable product can say — and that converting
them is unproven.

### 15.4 The scorecard

| Track requirement | How Fallow meets it |
| --- | --- |
| Own Hedera account that earns and spends | §6.1, ECDSA, staked |
| ≥1 payment received, ≥1 own input paid | §13 day 4, on mainnet |
| Revenue and cost ledger viewable on HashScan | §6.2 — a reduction over the topic, not a document we write |
| Revenue from counterparties other than the builder | §6.3 — a named counterparty, contacted day 0 |
| Public repo with setup, architecture, economic model | this file, plus `README.md` and `BUSINESS.md` |
| Demo video ≤5 min showing earning and spending | §13 day 6 |
| *Extra:* mainnet with real revenue | §13 day 4 |
| *Extra:* earning from other teams' agents | §6.3 |
| *Extra:* ledger published on HCS | §4.5 — the topic **is** the ledger |
| *Extra:* discoverable via a directory | the paid-API marketplace announced in the event channel |
| *Extra:* on-chain identity (ERC-8004 / HCS-14) | kept open by making the agent account ECDSA (§3.13 item 8); **not yet specified** |

---

## 16. Corrections

The claims this project got wrong, how each was caught, and what it cost. This is the most
expensive section of this document and the reason the rest of it can be trusted.

1. **A 10% key-sharing base rate, inferred from 21 accounts.** Two products were designed
   on it. At n=1,500 retail accounts the real rate is **0.1%**; the 21 were transaction
   payers, where fleets actually live (9.5%). Killed an entire candidate.
2. **"Hedera's traffic is single-submitter."** Read from a `{None}` set, because there is
   no `payer_account_id` field on a transaction. The payer is the `transaction_id` prefix.
   A silent zero read as a result.
3. **A 14× node APR spread (0.327%–4.649%), from an assumed reward model.** Caught only
   because node 20 reported `stake_rewarded` (0.930B) greater than its own `stake`
   (0.450B). `stake` is capped at `max_stake`; `stake_rewarded` is raw. The real spread is
   0.877%–1.813%.
4. **A published staking rate ~24% too high**, because `/network/nodes` paginates at 25 and
   the `next` link was never followed. There are 31 nodes; the denominator was short 1.4B
   HBAR. Corrected to the 1.813% cap and ground-truthed at 1.910% realised.
5. **Modelling node dilution at all.** Correct, and unnecessary: `reward_rate_start` is
   published per node ([§2.2](#22-the-network-publishes-its-own-rate-so-there-is-no-model-to-trust)).
6. **"Only 45 senders and 54 receivers move USDC in a day."** Off by 4×. The crawl hit a
   self-imposed 400-page cap that was read as a complete window. The full day is 191 and
   182 ([§3.16](#316-there-is-no-merchant-economy-to-sell-to)). The conclusion survived;
   the number did not, and a judge with one longer crawl could have broken it.
7. **An implied accrual rate of exactly 50.4% on four different absent nodes.** Too clean
   to be real, and it was a bug: those accounts' balances changed without a reward being
   paid, so neither candidate denominator is right — the other one yields 196% and 271% of
   cap, which is impossible. Produced the costed-vs-flagged rule
   ([§2.4](#24-a-finding-is-costed-only-when-the-arithmetic-is-defensible)).
8. **Treating a 400 as transient.** `transactions=false` is valid on `/accounts/{id}` and a
   400 on `/accounts`. The retry loop slept 22 seconds per key and three crawlers looked
   rate-limited when they were malformed.
9. **Reading `balance.timestamp` as the read time.** It is the last-change time. A 65-day-old
   stamp on a dormant account was nearly logged as a data-quality bug.
10. **Trusting an unbounded `/transactions?account.id=`.** It returned 0 transactions for an
    account holding 8.5M SAUCE. Without the explicit window, Fallow would have shipped
    blueprints reading "no activity" on funded accounts.
11. **Two queries to the same endpoint read as corroboration.** Nine node ids were absent
    from `/network/nodes` both in bulk and individually — the same failure mode twice. The
    independent test was whether those accounts get paid
    ([§3.4](#34-nine-node-ids-are-absent-from-the-address-book-and-three-of-them-provably-pay-zero)).
12. **A fabricated-looking exact figure.** `0.0.8428337`'s balance was written as
    `1717796800000000` tinybar — which is 17,177,968 x 1e8, i.e. the *rounded HBAR figure
    multiplied back up*, not a value ever read from the chain. The real balance is
    `1717796845774936`. Caught by a verification script comparing the document against a
    fresh read. **A precise-looking number that was never read is worse than a rounded
    one**, because it invites a reader to check it and then disbelieve everything else.
13. **A wrong intermediate under an ellipsis.** The worked example printed
    `17,177,968 * 4966 = 85,305,587,...` where the product is `85,305,789,088`. The final
    answer, $14,976/yr, was right — so only the step a reader would re-do by hand was
    wrong, and the `...` hid it. **Ellipses are now banned from arithmetic in this
    document.**
14. **A finding test that read only `fractional_fees`.** The 79 fee-charging tokens are
    74 fractional plus 9 fixed, with 4 carrying both. The catalogue tested only the
    percentage kind and would have silently missed nine tokens that charge a flat cut.
    A real specification bug, found by re-deriving the figure rather than re-reading it
    ([§3.8](#38-token-nft-and-exposure-findings)).
15. **An under-counted request budget.** The scan was costed at "4 to 11 requests"; it is
    9 warm and 12 cold, because `/network/nodes` paginates at 25 and is two requests, not
    one. The same pagination fact had already caused correction 4 — **the same landmine,
    twice, in two different forms.**
16. **A 100-message sample presented as a limit.** "Largest single message observed: 1024
    bytes" was true of four topics and is now measured over 2,646 messages on 27 topics,
    where nothing exceeded 1024. It is the SDK's default chunk size, not a protocol
    maximum, and the document previously implied otherwise.
17. **Mixing two HBAR prices inside one document.** `0.0.640701` was quoted as forgoing
    $2,527,441/yr from a run at $0.050794, beside figures computed at $0.048099, where the
    right number is $2,392,768. Caught by recomputing every USD figure from its HBAR figure
    before this document was finished. The rule it produced: **assert the chain figure, present
    the USD figure, and carry the rate** ([§8.1](#81-integer-first-float-last)).
18. **An internal value leaking onto every finding.** The costed-finding helper spread its
    own argument object, so an internal `tinybarPerYear` bigint landed on every finding it
    produced. TypeScript did not catch it, because a spread can add properties a declared
    type never mentions, and the result was that **a blueprint could not be serialised to
    JSON** — the API would have failed on its first real response. Caught by a test that
    does nothing but `JSON.stringify` the output.
19. **A dollar figure that could not be recomputed from the HBAR figure printed beside it.**
    `hbarPerYear` floored to whole HBAR while `usdPerYear` kept tinybar precision, so a
    13.742307 HBAR finding printed `13` and `$0.66` where `13 x rate` is `$0.62`. Pennies on
    a large finding and **6% on a small one**, on exactly the number a card invites a reader
    to check.
20. **A product string that changed shape with the machine's locale.** `toLocaleString()`
    with no locale rendered a node's headroom as `44,88,10,000`, because this machine is set
    to India. Every judge must read the same string.
21. **A fixture loader that selected files by name.** It skipped anything beginning with
    `network`, so adding `control-group.json` broke the detector tests immediately. It now
    selects by content: a lister keyed to a naming convention breaks whenever a new kind of
    fixture appears.
22. **The name.** *Toll* was chosen on a frame that fit the smaller half of the product —
    ~$500k of dilution against $29.4M forgone. The product is about capital producing
    nothing, not about a charge. Also rejected: *Claim*, which is semantically perfect and
    is the most phished word in crypto, on a product that hands users transactions to sign.
23. **Two findings that could never fire.** `holds-taxed-token` and `holds-freezable-token`
    test `custom_fees`, `freeze_key` and `wipe_key` on the holder's tokens, and
    `/accounts/{id}/tokens` returns none of those fields — it returns the association only.
    So both were **unreachable code against live data**, and no test caught it because the
    one fixture with a non-empty token list carries the real association shape and nothing
    exercised either finding. Found by probing the endpoint before writing the page that
    would have displayed the result. This is correction 14's landmine a second time: there
    the fix was *which* fee array to read, and nobody asked whether the fee data arrived at
    all. **Checking that a field is read correctly is not the same as checking that it is
    present.**
24. **A request budget that assumed a reuse the code does not do.** 12 cold / 9 warm counted
    the detector's `GET /accounts/{id}` as doing double duty as the snapshot's account read.
    It does not; the real figures are 13 and 10, plus one per held token. Correction 15 fixed
    this budget once already by counting the node list's two pages — **the same figure wrong
    twice, for two different reasons.**
25. **The verification harness carried bugs this document had already fixed.** Three of its
    checks encoded the superseded value rather than the corrected one: the flagship balance
    as `1717796800000000` (correction 5's rounded figure), the node-2 total rounded up by one
    HBAR, and — worst — the fee-charging token count computed from `fractional_fees` alone,
    which is **correction 14 still live in the verifier** after being fixed in the catalogue.
    A harness that re-checks a document against the chain is itself a claim about the chain,
    and nothing was re-checking it. It now reports 74 percentage, 9 flat, 4 both and 79 in
    total, so the arithmetic is visible rather than asserted.
26. **Two checks that no run could pass.** `largest single message == 1024` asserted a
    sample would reproduce a ceiling; two runs minutes apart saw 363 and 256 bytes, because
    1024 is the SDK's chunk size and not a protocol maximum (correction 16, half-applied —
    the prose was fixed and the check was not). And `gas price == 176 tinybar` pinned a
    USD-denominated fee in tinybar, so an 8.5% HBAR move failed it. The invariant that
    actually holds is the product: 163 tinybar at $0.052196 is 8.5079 cents against 176 at
    $0.048209 being 8.4848, a 0.3% difference. **A check that fails on a correct chain is
    worse than no check, because it trains you to ignore the output.**
27. **A harness that only ran on the machine that wrote it.** Section H loaded a 624 KB
    token sweep from an absolute path inside one session's scratchpad directory, so
    `pnpm verify` crashed for anybody else — including every judge. The sweep is a recorded
    measurement, exactly like the test fixtures, and now lives in `verify/` and resolves
    relative to the script.
28. **The price this document specified would have been charged in USDC.** §6.3 said "$0.01
    in HBAR, asset `0.0.0`", and the obvious implementation — handing `"$0.01"` to
    `ExactHederaScheme` — returns `{amount: "10000", asset: "0.0.456858"}`, because the
    package's default asset for Hedera mainnet is USDC. Setting HBAR as the default asset
    does not fix it; the scheme throws for `0.0.0` by design. So the stated price and the
    stated asset were not reachable together by any configuration, and the defect would have
    surfaced as a demo taking stablecoin — needing a token association, and carrying exactly
    the custom-fee exposure HBAR was chosen to avoid. §3.11 had read the export list and the
    README; it had not run `parsePrice`. **Reading a package's surface is not the same as
    running it.**
29. **An override this document planned would have removed a protection.** §6.3 decided to
    set the x402 alias policy to `allow`, reasoning that an agent paying from a HIP-32 alias
    would otherwise be refused. The policy does not govern the payer. It governs `payTo` —
    Fallow's own receiving account — and refuses one that is not a plain `0.0.N` or that
    resolves to an alias, so that a payment cannot be directed at an address the facilitator
    cannot resolve. Fallow's `payTo` passes under the default; `allow` would have switched
    the check off and weakened nothing but Fallow's own revenue. It is also a facilitator
    option, so on a third-party facilitator it was never Fallow's to set. **A default that
    looks like an obstacle is sometimes the thing protecting you**, and the direction a check
    points has to be read, not assumed from its name.
30. **Every finding on a contract claimed to be a finding on an account.** `scanAccount`
    set `kind = "account" as const` rather than taking it from the snapshot, so a scan of
    contract `0.0.3964804` returned a blueprint with `kind: "contract"` whose findings each
    said `kind: "account"`. `@fallow/tx` chooses between `AccountUpdateTransaction` and
    `ContractUpdateTransaction`, and that field is the obvious thing to choose by — so the
    defect's natural consequence is handing a contract's owner an `AccountUpdate` that does
    not set staking on a contract at all. Caught by writing the contract finding set and
    asserting the label, not by the existing tests, which only ever checked that a contract
    *produced* the staking finding. **A field that is right for the common case and constant
    is a field that is wrong for every other case.**
31. **A remedy that did nothing, on the one finding that is about security.** The fix for
    `nft-approved-for-all` was built with `AccountAllowanceDeleteTransaction`
    `.deleteAllTokenNftAllowances(new NftId(token, 0), owner)`. Decoded, those bytes delete
    **serial "0"** of the collection — serial numbers start at 1, so an NFT that cannot
    exist — and **the spender appears nowhere in the transaction at all**, while the summary
    promised "Revoke 0.0.X's approval for all 0.0.Y". A holder told that a spender can move
    every NFT they own would have signed a no-op and believed themselves safe. Revoking
    approved-for-all is an *approve* transaction with the all-serials flag set false, i.e.
    `AccountAllowanceApproveTransaction.deleteTokenNftAllowanceAllSerials(token, owner,
    spender)`. Found by decoding the bytes of every remedy rather than trusting a method
    name. **The most dangerous bug in a product that hands you something to sign is the one
    where the signature is valid and the effect is nothing.**
32. **A hardcoded node account list containing a node that no longer exists.** Freezing a
    transaction needs the node accounts it may be submitted to, and `@fallow/tx` defaulted
    to `["0.0.3", "0.0.4", "0.0.5"]`. **`0.0.5` is not a live node account.** It belonged to
    node 2 — the dead node this entire product exists to find — so roughly one submission in
    three of a Fallow-built transaction would have failed with `INVALID_NODE_ACCOUNT`, for
    precisely the reason Fallow sells findings about. `nodeAccountIds` is now required with
    no default, and `submitNodeAccounts(network)` reads them from the address book that every
    scan already fetches. **Every chain constant in this document is dated for this reason;
    this one lived in code, where nobody thought to date it.**
33. **A fee median contaminated by transactions nobody initiated.** Section E of the
    verification harness took the median `charged_tx_fee` of the most recent 100
    `CRYPTOUPDATEACCOUNT` transactions. One account's burst of **child** transactions —
    `nonce > 0`, whose fee the parent already paid, so `charged_tx_fee` is 0 — owned 53% of
    that window and dragged the median to **zero**, failing a check against a perfectly
    correct chain. Filtering to `nonce == 0` over a full 24 hours gives 171 transactions, of
    which **115 were user-initiated** and 56 were children, with a median of **440,339
    tinybar** — so this document's 440,572 was right all along, and its *151 per day* was
    counting children. The honest figure is **115 account updates a day that a person
    actually initiated**, which makes the thesis stronger rather than weaker. Same family as
    corrections 1, 4, 15 and 16: **a sample is not a population, and the most recent N is
    not a random N.**
34. **A canonical form that disagreed with the document it committed to.** `tx_hash` is the
    SHA-384 of the canonical blueprint JSON, published on the topic so a third party can
    check the served document against a dated commitment. `canonicalJson` emitted
    `"k":null` for a key whose value was `undefined`, where `JSON.stringify` — which is what
    the API actually serves — omits the key entirely. One undefined value anywhere in a
    blueprint would have produced a commitment that did not match the thing it committed to,
    defeating the whole mechanism. Inside an array both forms give `null`, so only object
    values were affected.
35. **A codec that could write what it could not read.** `encodeRecord` accepted a `RECEIPT`
    with `findingSeq: 0`, and `decodeRecord` then rejected the line it had just produced. On
    an append-only topic an unreadable record stays there for good, so encode now validates
    the sequence number too. Also removed: a `try/catch` for "invalid base64" in the topic
    replay, which was dead code — `Buffer.from(x, "base64")` never throws, it discards what
    it cannot read.
36. **Findings reported one at a time where only the total means anything.** A token may
    charge any number of percentage fees and they all come off the same transfer. `MOUTH`
    (`0.0.4929186`) charges six — 4%, 1.25%, 0.25%, 0.25%, 0.25% and 0.001% — and the page
    rendered six cards while **never stating that the total is 6.001%**, which is the only
    number a holder needs. Because a catalogue id names a finding *type*, all six also
    carried the id `transfer-tax-pct`, so the page keyed six React elements identically; 7 of
    the 1,532 tokens in the recorded sweep do this. Percentage fees, flat fees and NFT
    royalties are now each a single finding carrying the exact summed total with every
    component in the evidence, and the total is summed as a **rational** rather than in
    floating point. To be precise about that last part: across all 74 fee-charging tokens
    measured, the float sum prints identically, so it is a latent defect and not a live one —
    `7% + 0.1% + 0.01%` is the shape with no such luck.
37. **A fix offered for something no key on earth could sign.** A contract's staking election
    is changed by `ContractUpdate`, which must be signed with the contract's **admin key**.
    An immutable contract has none, so its idle HBAR can never be re-staked by anybody — and
    the account catalogue was handing it `set-staked-node` anyway, as a **costed** finding,
    promising a recovery that is impossible. 151 of the 400 oldest mainnet contracts have no
    admin key, and 97 of those hold HBAR while unstaked, though all at dust balances below
    the one-whole-HBAR floor where rewards accrue, so none produces a costed finding today.
    Such a finding is now flagged, with the loss still reported and the reason stated,
    because the headline figure means *what you could recover*.
38. **A commit that could not run, produced by committing from a directory under edit.** The
    commit history was landed by a script that copied each file group out of a staging
    directory and committed it on a timer. That directory was still being edited while the
    script ran, so the commit *Add the finding sets for tokens, NFT collections, contracts
    and topics* picked up an `entity.ts` that imports `addFractions` and `percentString` from
    an `arithmetic.ts` the same commit did not include: `node --test` on that tree fails with
    *"The requested module './arithmetic.ts' does not provide an export named
    'addFractions'"*. The script **did** run `pnpm test` before committing — and piped it to
    `tail -4` for display without checking the exit status, so it printed the failure and
    committed anyway. Two lessons, and the second is the real one: never commit from a tree
    that something else is writing to, and **a check whose result is displayed rather than
    acted on is not a check.** Fixed forward rather than by rewriting pushed history, so one
    commit in the history does not build and every commit after it does.
39. **A measurement that could never be taken, committed with a message saying it was.** The
    unit cost was meant to come from the agent's own books rather than a constant in the
    source — the fix for exactly the sort of rotting figure §16 is full of. It divided the
    total cost by `countOf(revenueByAsset)`, which returns the number of **distinct assets**.
    Everything is priced in HBAR, so that is always `1`, which is always below the five-sample
    threshold, so the function **always returned the hardcoded constant** while reporting
    `samples: 1`. Unreachable code wearing the costume of a measurement, and the commit
    message — *"Take the unit cost from the agent's own books instead of a constant"* — was
    false when it was written. `Books` now counts `revenueEntries` and `costEntries`
    separately from their totals, because a per-asset total cannot tell you how many calls
    produced it. Same family as correction 23: **a field that is read correctly is not the
    same as a field that contains what you think.**
40. **Cost-plus pricing used as the price, which walked $0.01 down to $0.003.** The price was
    recomputed each evaluation as cost over a target margin, rate-limited to 25% a step.
    Measured against the real figures that converges on 5,726,670 tinybar in five steps —
    down from the 19,158,557 that §6.3 justifies as the observed global x402 median and 20×
    the nearest rival. The cost here is so small that cost-plus is **far below** what the
    market pays, so following it discards the pricing rationale to chase a constraint that
    does not bind. Cost-plus is now a **floor**: `priceFor()` returns the market price
    unchanged while it clears that floor, and moves only upwards, rate-limited, if measured
    cost ever rises above it. **A number that should respond to a constraint must not be
    driven by it when it is not the binding one.**
41. **A truncation guard that made testnet unscannable.** `rewardCap` refused any node list of
    25 or fewer nodes on one page, on the reasoning that the list paginates at 25 so a short
    single page must be truncated. Mainnet has 31 nodes over two pages, so this looked right
    for a month. **Testnet has 7 nodes on one page, and that is the complete list** — so
    Fallow threw `TruncatedNodeList` on every testnet scan and could not be tested anywhere
    except the network it was already pointed at. Worse, the fact was already being computed
    and discarded: `paginate` returns `truncated` from whether a `links.next` went unfollowed,
    and `networkFromChain` was dropping it on the floor before the guard re-derived a guess.
    `NetworkSnapshot` now carries `nodesTruncated` and the guard reads it. **A proxy for a
    fact, standing next to the fact.**
42. **`AccountBalanceQuery` no longer exists.** The signer read its own balance with it, and in
    `@hiero-ledger/sdk` 2.90.1 the class throws on construction: *"no longer supported. Use
    MirrorNodeAccountBalanceQuery or the mirror node REST API"*. It failed on the signer's
    first real use. The fix is better than the original: the signer now does not read at all.
    Reading is the mirror node's job everywhere else in this project, and a component that
    only writes is easier to reason about than one that does both — three write operations, no
    reads, no generic sign-arbitrary-bytes method, and no target parameter on `stakeSelf`.
43. **The x402 client refuses to pay in HBAR by default, and that nearly cost the one payment
    that matters.** §3.11 trap 4 established that the *server* cannot price in HBAR from a
    Money string. The client side is the mirror image: `x402Client`'s default `spendControls`
    permit only "default assets", the default asset on Hedera is **USDC**, and so a buyer
    running stock configuration cannot pay an HBAR quote at all. It fails with *"All payment
    requirements were rejected by spendControls"* — a message that reads like Fallow's bug,
    arriving on the single most important request this project will ever serve, from the one
    counterparty whose payment is a track qualification. The route now offers **both** HBAR
    and USDC, so a default buyer pays without changing anything. USDC is safe on the axis
    Fallow cares about — no custom fees, and `fee_schedule_key` null so it cannot gain them —
    though its `freeze_key` is set, which Fallow's own catalogue flags as `can-freeze`.
    **Pricing is not only a server-side decision; half of it lives in the buyer's defaults.**
44. **A self-payment is structurally impossible, which is worth knowing before demo day.** The
    first attempt to prove the paid route had the agent pay itself, and settlement failed with
    `invalid_exact_hedera_payload_amount_mismatch`. Decoding the signed transaction showed
    why: the exact scheme builds **one** transfer list, so a debit of 19,158,557 from the payer
    and a credit of the same to the payee collapsed into a single entry reading
    `0.0.10367270 -> 0 tinybar`. The facilitator was asked to confirm a credit the transaction
    does not make, and correctly refused. Not a configuration problem and not fixable — a
    second account is required, which is also the honest position, since a self-payment was
    never going to be a counterparty. Creating that account is a **test fixture** and lives in
    `scripts/`, not on the signer, whose narrowness is a property worth keeping.
45. **The live page claimed a qualification it had not earned, because config drifted.** The
    deployed server's `FALLOW_SELF_ACCOUNTS` was set before the fixture buyer existed, so it
    held one account where the operator's machine held two. A payment from an account **we
    created, with the agent's own key** therefore looked like a stranger's, and
    `/api/books` reported *"external-revenue: PROVEN — 19158557 tinybar from 0.0.10975892"* on
    mainnet while the same reduction on the operator's machine read *"no payer yet that is not
    one of our own accounts"*. Caught by running both and noticing they disagreed, which is
    the only reason it was caught at all. Two fixes: the deployment's list is now copied from
    `.env.local` rather than typed twice, and the books **publish the list** beside the figure
    it governs, so a short one is visible to any reader instead of silently generous.
    **Config that decides a claim belongs next to the claim** — and a Vercel environment
    change needs a forced rebuild, because the first redeploy after the change served the old
    value.
46. **A harness that cried wolf, one day after it was written.** Seven checks pinned figures the
    network recomputes every staking period: the reward cap, node 20's rate and stake, the
    cap's APR, and the flagship account's forgone HBAR. By 4 December the cap had gone 4966 →
    4961 — a **0.1%** move — and `pnpm verify` reported **7 FAILED** against a perfectly
    healthy chain. The README tells a judge to run that command, so the first thing a judge
    would have seen is a project that appears broken. The opposite fix is just as bad:
    re-pinning the numbers each day means the check can never catch anything. These are now
    **bounded** — they assert a tolerance and print the pinned value with the percentage
    movement, so a tenth of a percent passes while showing the drift, and a real move still
    fails. **A check that fails on a correct chain trains you to ignore the output**, which is
    correction 26's lesson arriving a second time from the other direction: that one asserted
    something no run could reproduce, this one asserted something only one day could.

---

## 17. Sources

**Primary — the chain itself.** Every figure in [§3](#3-verified-chain-facts) came from
`https://mainnet-public.mirrornode.hedera.com/api/v1` on 2026-12-03, with the request
printed beside it.

**Specifications**

- HIP-406, *Staking Reward Mechanism* —
  `github.com/hiero-ledger/hiero-improvement-proposals/blob/main/HIP/hip-406.md`
- HIP PR #1522, *Account Staking Configuration via the Hedera Account Service* —
  `github.com/hiero-ledger/hiero-improvement-proposals/pull/1522` (merged 2026-09-30)
- HIP-18 custom fees; HIP-32 alias accounts; HIP-991 priced topics
- Hedera protobuf reference — `hashgraph.github.io/hedera-protobufs/`
- Hedera mirror node REST API reference — `docs.hedera.com`

**Packages, verified from the npm registry and the published tarballs on 2026-12-03**

- `@x402/hedera` 2.33.0, published 2026-12-01 — deps `@hiero-ledger/proto`,
  `@hiero-ledger/sdk`, `@x402/core`
- `@x402/core` 2.33.0, `@x402/fetch` 2.33.0, both published 2026-12-01
- `@hiero-ledger/sdk` 2.90.1 (required by `@x402/hedera`) and 2.79.0 (required by
  `@hashgraph/hedera-wallet-connect` 2.1.3) — **in conflict, see
  [§3.15](#315-the-two-sdk-lineages-and-a-peer-conflict-that-will-break-the-install)**
- `@hiero-ledger/proto` 2.32.0; `@x402/hedera` exports `.`, `./exact/client`,
  `./exact/server`, `./exact/facilitator`
- `@hashgraph/sdk` 2.81.0 — the old lineage, listed only to say Fallow does **not** use it
- `github.com/coinbase/x402` — schemes `exact`, `upto`, `batch-settlement`; only `exact`
  is implemented for Hedera

**Secondary, used only where labelled**

- Hedera's SEC filing, on merchant acceptance of HBAR — quoted in
  [§3.16](#316-there-is-no-merchant-economy-to-sell-to) and superseded there by direct
  measurement
- Hedera's own announcement of Agent Accounts: testnet Q4 2026, mainnet Q2 2027
- The event Discord, for the competitive field and for the counterparty in
  [§6.3](#63-the-payment-surface) — treated as claims, and the one that could be checked
  on-chain was ([§3.14](#314-the-competitive-field-measured-on-chain))
