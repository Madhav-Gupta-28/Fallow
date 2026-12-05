# Fallow

**Find the HBAR that is earning you nothing, and put it back to work.**

Paste any Hedera ID — an account, a token, an NFT collection, a contract. Fallow works out
which it is, then tells you what that ID is losing, in dollars per year, and hands you the
transaction that fixes it.

It never takes custody and never holds your key.

**There are two products.** The **survey** answers the question once — free on the page, $0.01
for the agent endpoint. The **watch** asks it again every day for thirty, for the same $0.01,
because the answer changes without anybody touching the account: a node that fills up quietly
stops paying the full rate and nothing in the wallet looks different. Both are paid in HBAR or
USDC, both are recorded on the same public HCS topic, and because both cost the same, the
payment's memo says which was bought rather than the amount.

---

## The problem, in one example

Account [`0.0.8428337`](https://hashscan.io/mainnet/account/0.0.8428337) holds
**17,177,968 HBAR**. That is **$772,999** at $0.045000 per HBAR, the rate the network
published at 22:40 IST on 2026-12-03.

Every dollar figure below carries the rate it was converted at, because HBAR moves and the
HBAR figure is the assertion. The rate rose 8.5% during the first evening of this build,
which is exactly why the live scan converts at whatever the network publishes at the moment
you ask, and prints that rate on the page.

It is staked to node 2. **Node 2 is not in Hedera's address book.** It has earned nothing
since **22 July 2025**, and its pending reward is **13.74 HBAR** against the ~311,000 HBAR
a year that balance should accrue.

Nothing tells the holder. The wallet says "staked". HashScan says "staked". The rewards
just stopped.

Check it yourself, without trusting us:

```bash
curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/accounts/0.0.8428337" \
  | jq '{balance: .balance.balance, staked_node_id, pending_reward}'

curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/network/nodes?node.id=eq:2" \
  | jq '.nodes | length'      # 0 — the node does not exist
```

## How big this is

Measured against Hedera mainnet on 2026-12-05, converted at $0.045000 per HBAR. Every
figure is reproducible with the verification harness in [`verify/`](verify/).

| | |
| --- | --- |
| Accounts ≥100,000 HBAR staked to a node **not in the address book** | **578** — 318,561,493 HBAR ($16,627,636) |
| Of those, on a node that **provably accrues zero** | **160** — 87,328,965 HBAR ($4,558,223) |
| Accounts ≥100,000 HBAR unstaked and not declining rewards | **10,206** — forgoing 611,239,319 HBAR/yr (~$31.9M) |
| Account updates **a user initiated**, network-wide, per day | **115** (171 total, 56 of them child transactions) |

Ten thousand accounts in a correctable state, and **115 account updates a day** that a
person actually initiated, across the whole network. Nobody is fixing this, because nobody
is being told.

## What was done when

Stated plainly so nobody has to guess.

The **research, the measurements and the specification were done before the event**, and
they are dated throughout: every figure in [`ARCHITECTURE.md`](ARCHITECTURE.md) carries the
date it was read from mainnet, and every test fixture carries a `captured_at` timestamp.
That work is planning — reading HIPs, enumerating accounts, pricing transactions, and
killing ten candidate products by measurement before picking this one.

The **implementation is committed here from kickoff onwards**. If anything about that split
matters for judging, ask and I will answer it directly.

## Try it

**https://fallow-hedera.vercel.app** — paste an id, or use the pre-filled example.

```bash
# the same scan, as JSON, no key and no account needed
curl -s https://fallow-hedera.vercel.app/api/scan/0.0.8428337 \
  | jq '{usd: .blueprint.annualUsd, hbar: .blueprint.annualHbar, rate: .blueprint.rateUsed,
         findings: [.blueprint.findings[].id], requests: .read.totalRequests}'
```

Or run it locally:

```bash
pnpm install
pnpm --filter @fallow/web dev      # then open http://localhost:3000
```

The page takes one id and nothing else. There is no wallet button, no connection prompt and
nothing to sign: the whole scan is GET requests against Hedera's public mirror node, so it
works for an id you do not own and have never seen.

Every card shows the fields it was decided from — endpoint, field, value — so a figure can
be checked against the chain without trusting this repo. The same scan is available as JSON:

```bash
curl -s localhost:3000/api/scan/0.0.8428337 | jq '.blueprint.annualUsd, .read'
```

Measured against mainnet: a cold scan of an account is 13 GET requests to Hedera's public
mirror node, and six accounts never surveyed before answered in 0.68s to 0.93s. Nothing is
written, so a scan of an id you do not own is exactly as valid as a scan of one you do.

That figure used to be far worse for exactly the accounts a judge is most likely to paste.
Detection probed `/accounts/{id}` with no query string, and that endpoint embeds the account's
25 most recent transactions with their full transfer lists — a field nothing in this codebase
has ever read. For `0.0.98` the response was 21,716 bytes and took 7.29 seconds, against 937
bytes and 0.45 seconds with `transactions=false`; the four detection probes run together, so
the slowest one was what every survey cost. `/scan/0.0.98` took **41 seconds** and now takes
1.7. The parameter is valid on `/accounts/{id}` and a 400 on the `/accounts` list, and a
comment in the snapshot reader had conflated the two, which is why it sat there.

## Status

The architecture is complete and verified; the scanner and the page are built against it.

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — the full specification. Every number in it was
  read from mainnet, with the request printed beside it.
- [`verify/`](verify/) — re-checks the specification against the live network, claim by
  claim, and prints PASS/FAIL. Its first run found seven problems in a document that had
  already been written carefully.
- [`packages/`](packages/) — `fallow-mirror` reads the chain and nothing else;
  `fallow-core` turns a snapshot into priced findings and is pure, with no network, no clock
  and no signer; `fallow-tx` is the only package that touches the Hedera SDK and it holds no
  key; `fallow-agent` is the record format for the HCS topic, the replay that rebuilds state
  from it, and the income statement reduced from it; `fallow-x402` prices a call in HBAR,
  which x402 will not do from a dollar price. **100 tests, all offline**, all over snapshots
  recorded from mainnet and against the installed payment package.

  All five input kinds scan: an account, a fungible token, an NFT collection, a contract and
  a topic. Only the account and contract catalogues produce dollar figures — a token's freeze
  key is a power its issuer holds, not a loss anyone has taken, so it is reported with its
  reason and no number.
- [`apps/fallow-web`](apps/fallow-web/) — the page, the free JSON scan, and
  [`/books`](https://fallow-hedera.vercel.app/books).

## Is it profitable?

**Yes, on mainnet** — three of the five requirements are proven on-chain, and the two that are
not read honestly.

| On Hedera mainnet | |
| --- | --- |
| Agent | [`0.0.10975841`](https://hashscan.io/mainnet/account/0.0.10975841), staked to node 43 |
| Topic | [`0.0.10975851`](https://hashscan.io/mainnet/topic/0.0.10975851) |
| seq 1 | `FINDING` — its own treasury unstaked, **published before it was fixed** |
| seq 2, 4 | `BATCH` — 7 findings under two Merkle roots |
| seq 3 | `COST` — 42,606,189 tinybar, reconciled from the chain |
| seq 5 | `REVENUE` — a settled x402 payment |
| Paid scan | [`/api/v1/scan/0.0.8428337`](https://fallow-hedera.vercel.app/api/v1/scan/0.0.8428337) — 402, then HBAR or USDC |
| Books | [`/books`](https://fallow-hedera.vercel.app/books) · [`/api/receipts`](https://fallow-hedera.vercel.app/api/receipts) |

`external-revenue` reads *"no payer yet that is not one of our own accounts"*, because the
buyer that proved the payment path was created with the agent's own key. It proves the
mechanism, not that anyone chose to pay. `runs-without-topups` is false because cumulative
revenue does not yet cover cumulative cost — most of which is the one-off topic creation.

The agent found **its own treasury unstaked**, published that finding at sequence 1, then fixed
it. A receipt citing `finding_seq 1` is due when the first reward lands, and
[`/api/receipts`](https://fallow-hedera.vercel.app/api/receipts) says whether it is owed — read-only,
because publishing needs a key the deployed server does not hold.

What is already settled is the arithmetic. One paid call earns **19,158,557 tinybar** ($0.01).
One HCS message costs Fallow a measured **356,025 tinybar** — but a message carries a Merkle
root over **100** findings, so a finding costs **3,560 tinybar** and every one stays
individually provable against a root the network timestamped. That is a **5,381× margin**: the
same commitment, amortised. Unbatched, one record per finding, it is still **53.8×**.

That 356,025 is what *this* agent is charged, which is not the same as what the network charges
on average. The figure here was 572,667 — a median over every submitter on the topic, which is
the wrong population for a sentence about Fallow's own cost. Fallow's messages are smaller than
the median, so the honest number is lower and the margin wider. So paid work cannot run the treasury down. Unpaid work can, so the free scan is what stops first:
below 200 records of headroom Fallow publishes only work somebody paid for, and below **one
whole HBAR** it spends nothing at all, because staking rewards accrue on whole HBAR and under
that line its own income would silently be zero.

## Running it

Requires Node 23 or newer. There is no build step and the tests need no network.

```bash
pnpm install
pnpm test          # offline, over recorded mainnet snapshots
pnpm verify        # re-checks the spec against live mainnet (needs python3)
```

## Buy a scan for $0.01

One file, no repository, no build step — see [`PAY.md`](PAY.md):

```bash
mkdir fallow-pay && cd fallow-pay && npm init -y
npm i @x402/core@2.33.0 @x402/hedera@2.33.0 @hiero-ledger/sdk@2.90.1
curl -O https://fallow-hedera.vercel.app/pay.mjs
HEDERA_ACCOUNT=0.0.you HEDERA_KEY=0x... node pay.mjs 0.0.8428337
```

HBAR or USDC, your choice; the facilitator pays the Hedera fee, so $0.01 is the whole cost.
Fallow never sees your key — the payment is signed on your machine. Your payment then appears
in Fallow's own books at [`/books`](https://fallow-hedera.vercel.app/books), flagged as
external because it came from an account Fallow does not control.

## Signing the fix from a browser wallet

A staking fix is a native Hedera `CRYPTOUPDATEACCOUNT`, and there is no EVM representation of one
on mainnet. Verified rather than assumed, with a control:

```
eth_getCode 0x…016a   -> 0x      HIP-1522, the staking precompile
stakeToNode call      -> 0x      empty, not a revert
eth_getCode 0x…0167   -> 0xfe    HTS, which does exist
bad selector on 0x167 -> CONTRACT_EXECUTION_EXCEPTION
```

A precompile that exists returns `0xfe` and reverts on a bad call; one that does not returns
empty. So MetaMask and Rabby could buy a reading here and could not sign the fix they were shown,
and the only wallets that could were Hedera-native — one of which, HashPack, reads Blockaid, which
returns DRAINER for every `*.vercel.app` subdomain.

**A fix does not have to be signed directly. It can be scheduled.** Fallow wraps the same
transaction in a `ScheduleCreate` and pays for it; the holder then authorises the schedule through
the Hedera Schedule Service at `0x…016b`, which *is* live. That is one ordinary EVM transaction
with 36 bytes of calldata — no `eth_sign`, no blind signing, no Hedera wallet.

Proven end to end on mainnet, through the production route:

```
POST /api/fix/0.0.10975892/schedule  -> schedule 0.0.10978436, admin_key None
holder's EOA authorizeSchedule       -> 36,512 gas, SUCCESS, returned 22 (SUCCESS)
Hedera executed                       1796494512.728940604
0.0.10975892 staked_node_id           null -> 43
```

`authorizeSchedule` had been called **zero times on mainnet** before this, and the docs describe it
as signing "with a ContractKey … of the calling contract", which reads as contract-only. The other
candidate, `signSchedule`, is what all four prior mainnet callers used and is closed to these
wallets: its signature map needs a raw secp256k1 signature over
`keccak256(shard:u64 ‖ realm:u64 ‖ num:u64)` with no EIP-191 prefix — recovered from one of those
real calls by testing candidates against that caller's published public key — which is `eth_sign`,
and Rabby and MetaMask disable it.

**What Fallow can do with the schedule: pay for it.** No admin key is set, so it cannot alter or
cancel one, and an unauthorised schedule simply expires. The schedule's `transaction_body` is
public on the mirror node before the holder approves, so they read what they are agreeing to
instead of signing opaque bytes. Fallow still holds no key of theirs.

```bash
pnpm prove:schedule        # creates one against mainnet and prints the call to make
```

A `ScheduleCreate` costs Fallow about a cent and the survey is free, so the route reuses a pending
schedule for the same account and finding, and refuses past twelve an hour — a public endpoint that
spends has to have a ceiling, and the unsigned bytes cost nothing and always work.

## The watch — the second product

A scan is a reading. The watch is the standing order, and it exists because of what the
scanner found: node death happens once and is fixed once, but **dilution is continuous**.
Read from the address book on 5 December 2026, **five of thirty-one nodes** were paying below
the cap — node 20 at `reward_rate_start` 2401 against a cap of 4967, **51.7% under**, with
930,662,699 HBAR elected to it. 2,799,811,487 HBAR sits on reduced-rate nodes between them.
Nobody on those nodes sees anything wrong: the wallet says staked, a reward does arrive, and
it is about half the size it should be.

Those figures are a reading, not a constant — they had already drifted from the ones recorded
in `watch.ts` the day before — so the page recomputes all of them from `/network/nodes` on
every load rather than printing them from here. Which nodes are diluted changes as stake
moves, and that is exactly what a one-off survey cannot tell you.

```bash
# the same five, straight from the chain. Two pages, because /network/nodes
# serves 25 at a time whatever limit you ask for — and there are 31 nodes, so
# a single-page read computes the cap from an incomplete list. That mistake
# once had this project reporting that node 43 did not exist.
M=https://mainnet-public.mirrornode.hedera.com/api/v1
curl -s "$M/network/nodes?limit=25" > p1.json
curl -s "https://mainnet-public.mirrornode.hedera.com$(jq -r .links.next p1.json)" > p2.json
jq -s '[.[].nodes[] | {node_id, reward_rate_start}]
       | (max_by(.reward_rate_start).reward_rate_start) as $cap
       | {cap: $cap, under: map(select(.reward_rate_start < $cap)) | map(.node_id)}' p1.json p2.json
# → {"cap":4967,"under":[1,5,12,20,31]}   ... from all 31 nodes, not 25
```

<https://fallow-hedera.vercel.app/watch> — the live list of diluted nodes is recomputed from
the address book on every load, and the register at the bottom is the subscriptions
themselves, reduced from the topic.

```bash
# who is being watched, and when they were last checked — no key, no account
curl -s https://fallow-hedera.vercel.app/api/watch | jq '{watches, lastPass}'
```

Buying one is a transfer with the instruction **inside the payment**, so what was bought is
settled where it cannot be disputed afterwards rather than in a request that could be. There
are two ways to say it, because there are two rails.

With a Hedera wallet, the memo carries it, and the memo can name any account:

```
fallow:watch:<the account to watch>
```

With a browser wallet, the **amount** carries it. An EVM value transfer has nowhere to put a
Hedera memo — Hedera's EVM rail is not optional here, because HashPack reads Blockaid and
Blockaid returns DRAINER/CRITICAL for every `*.vercel.app` subdomain tried, including Vercel's
own `ai-sdk.vercel.app` and a subdomain invented for the test that has never been registered.
So a reading costs 19,158,557 tinybar and a watch costs **19,158,558**, and that one tinybar is
the instruction. The target is then the account that paid, which the chain names two
independent ways; the page resolves and shows it before you sign.

This had been broken and it was not a small break. Both products cost exactly the same, so the
amount said nothing, and an EVM payment carried no memo — so a watch bought with a browser
wallet produced no subscription at all, while the page answered *"Paid, and verified against
the chain."* Money taken, product not delivered. Two other channels were measured and
rejected: the deployment holds no agent key and so cannot write the record itself, and
value-plus-calldata to a plain account has no mainnet precedent to point at (six pages of
`/contracts/results` yielded fourteen value-bearing calls carrying calldata, every one of
them to a real contract). The rule now lives in exactly one place,
`packages/fallow-agent/src/sales.ts`, read by both the key-holding agent and the website, so
the two cannot disagree about what somebody bought.

```bash
pnpm test   # → 163 pass, 14 of them on that one rule
```

The subscription then lives on the topic as a `WATCH` record — target, payer, expiry and the
transaction that paid for it — so a subscriber can prove what they bought by replaying a
public topic instead of asking the seller. Each daily pass publishes a `BATCH` record
committing to the Merkle root of every observation it made, which is what stops "no news"
from being indistinguishable from "nobody looked".

**What it does not do, stated plainly**, because the distinction is worth more than the sales
line it costs: it publishes a daily check you can verify, and it does not push you a message.
Reporting what *changed* needs the previous observation kept somewhere a later pass can read
it — a Merkle root proves a check happened but cannot be read back into the observations that
made it — and it needs the scheduled pass to hold the agent key in order to write one. Neither
is true today. `runPass` in `packages/fallow-agent/src/watch.ts` names both.

## The five qualifications

Hedera's **Most Profitable Agent** track names five requirements. Each is satisfied by a figure
measured on the chain, not asserted here — the status below is a reading taken on 5 December
2026, and the command under it recomputes all five live.

| | Requirement | The figure that satisfies it | |
| --- | --- | --- | --- |
| §1 | Own Hedera account that earns and spends | `229,902,684 tinybar received, 188,320,696 paid` | **MET** |
| §2 | Revenue from counterparties other than the builder | `57,475,671 tinybar from 3 payers: 0.0.10890485, 0.0.10975876, 0.0.10976507` | **MET** |
| §3 | Pays for at least one of its own inputs | `188,320,696 tinybar paid, measured on the chain` | **MET** |
| §4 | Revenue and cost ledger viewable on HashScan | `19 messages on the topic, sequence 1 to 19` | **MET** |
| §5 | Keeps running without top-ups | `revenue 229,902,684 against cost 188,320,696 — net +41,581,988 tinybar` | **MET** |

```bash
# the same five, recomputed from the chain while you watch
curl -s https://fallow-hedera.vercel.app/api/books \
  | jq '.solvency.qualifications[] | {requirement, met, evidence}'
```

A table in a README is a claim, which is why the command is beside it: `met` is derived from a
replay of the public topic reconciled against the mirror node on every request, so if one of
these stops being true the endpoint says so and this table is the thing that is wrong.
[`/books`](https://fallow-hedera.vercel.app/books) shows the same computation as a seal.

## For a judge

Nine checks, none of which requires trusting this repository. Each one is a command.

| Claim | Check it |
| --- | --- |
| The scan works on an id nobody here controls | <https://fallow-hedera.vercel.app/scan/0.0.8428337> |
| Node 2 really is absent from the address book | `curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/network/nodes?node.id=eq:2" \| jq '.nodes\|length'` → `0` |
| The account really is staked to it | `curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/accounts/0.0.8428337" \| jq '{staked_node_id, pending_reward}'` |
| The figures come out of the code, not a slide | `curl -s https://fallow-hedera.vercel.app/api/scan/0.0.8428337 \| jq .blueprint` |
| The tests run with no network and no key | `pnpm install && pnpm test` → 163 pass |
| The specification still matches the chain | `pnpm verify` → 81 checks against live mainnet |
| Whether the agent is actually profitable | <https://fallow-hedera.vercel.app/books> — five qualifications, each computed from the HCS topic |
| A subscription exists and is checked | `curl -s https://fallow-hedera.vercel.app/api/watch \| jq '{watches, lastPass}'` |
| All five track qualifications are met | `curl -s https://fallow-hedera.vercel.app/api/books \| jq '[.solvency.qualifications[].met]'` → five `true` |

Two more things worth a minute:

- **[`ARCHITECTURE.md`](ARCHITECTURE.md) §16 is a list of 46 things this project got wrong**,
  how each was caught and what it cost. Five were found by the verification harness
  disagreeing with the document, three by running a dependency instead of reading its README,
  and two by decoding the bytes of a transaction instead of trusting the method that built
  it — including a fix for a blanket NFT approval that was a valid signature over no effect.
  It is the section to read if you want to know whether the rest is trustworthy.
- **Every card on the page prints the endpoint, field and value it was decided from.** If a
  figure looks wrong, the thing to check is on the card, not in the source.

## Deploying it

The app lives in `apps/fallow-web` inside a pnpm workspace, so the Vercel project's **Root
Directory** must be set to `apps/fallow-web` with the framework left on auto-detect. Vercel
then installs from the workspace root, which is what makes `@fallow/core` and
`@fallow/mirror` resolvable. There is deliberately no `vercel.json` **at the repository
root**: build and install overrides there make Vercel look for Next.js in the root
`package.json`, where it is not, and the deploy fails with "No Next.js version detected". The
one `vercel.json` that does exist is inside `apps/fallow-web`, and it carries nothing but the
daily schedule for the watch:

```json
{ "crons": [{ "path": "/api/cron/watch", "schedule": "0 3 * * *" }] }
```

## Licence

MIT
