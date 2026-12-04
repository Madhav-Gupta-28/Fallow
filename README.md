# Fallow

**Find the HBAR that is earning you nothing, and put it back to work.**

Paste any Hedera ID — an account, a token, an NFT collection, a contract. Fallow works out
which it is, then tells you what that ID is losing, in dollars per year, and hands you the
transaction that fixes it.

It never takes custody and never holds your key.

---

## The problem, in one example

Account [`0.0.8428337`](https://hashscan.io/mainnet/account/0.0.8428337) holds
**17,177,968 HBAR**. That is **$896,621** at $0.052196 per HBAR, the rate the network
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

Measured against Hedera mainnet on 2026-12-03, converted at $0.052196 per HBAR. Every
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
mirror node and answers in about 2 seconds. Nothing is written, so a scan of an id you do
not own is exactly as valid as a scan of one you do.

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

## For a judge

Six checks, none of which requires trusting this repository. Each one is a command.

| Claim | Check it |
| --- | --- |
| The scan works on an id nobody here controls | <https://fallow-hedera.vercel.app/scan/0.0.8428337> |
| Node 2 really is absent from the address book | `curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/network/nodes?node.id=eq:2" \| jq '.nodes\|length'` → `0` |
| The account really is staked to it | `curl -s "https://mainnet-public.mirrornode.hedera.com/api/v1/accounts/0.0.8428337" \| jq '{staked_node_id, pending_reward}'` |
| The figures come out of the code, not a slide | `curl -s https://fallow-hedera.vercel.app/api/scan/0.0.8428337 \| jq .blueprint` |
| The tests run with no network and no key | `pnpm install && pnpm test` → 100 pass |
| The specification still matches the chain | `pnpm verify` → 81 checks against live mainnet |
| Whether the agent is actually profitable | <https://fallow-hedera.vercel.app/books> — five qualifications, each computed from the HCS topic |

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
`@fallow/mirror` resolvable. There is deliberately no `vercel.json`: build and install
overrides at the repository root make Vercel look for Next.js in the root `package.json`,
where it is not, and the deploy fails with "No Next.js version detected".

## Licence

MIT
