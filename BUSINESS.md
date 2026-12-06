# What Fallow charges, what it costs, and where the money is

Every figure here is a measurement from Hedera mainnet or arithmetic over one.
**HBAR is the assertion; the dollar beside it is a conversion.** One rate is used throughout —
**$0.051318**, read from `/network/exchangerate` on **6 December 2026** — because a document that
mixes two rates misstates itself, which is what the previous version of this file did.

Anything here that is a reading rather than a fact moves. `pnpm verify` re-checks 81 of these
against live mainnet and exits non-zero when one has drifted.

---

## 1. The price

| Surface | Who pays | Price | How |
| --- | --- | --- | --- |
| The survey, on the page | nobody | **free** | nothing to charge for: the read side costs nothing |
| `GET /api/v1/scan/{id}` | agents | **19,158,557 tinybar**, or **10,000 units of USDC** | x402 `exact` — the buyer picks the asset |
| The watch, 30 days | people | **19,158,558 tinybar** | a wallet transfer, **not** x402 |

**The HBAR price is a pinned constant, not a conversion done per request.** `DEFAULT_SCAN_TINYBAR`
is 19,158,557 tinybar, which was $0.01 at **$0.052196/HBAR**, the rate when it was set. At today's
rate the same amount is **$0.0098**. `@fallow/x402` does contain `tinybarForCents`, which converts
integer-first and rounds up so a rounding error can never leave Fallow paid less — but the paid
route does not call it, and saying otherwise would be describing a product that is not deployed.
Pinning has one property worth keeping: the buyer is quoted the same tinybar every time, so a
retry cannot be refused for quoting yesterday's amount.

**Why HBAR and not only a stablecoin.** HBAR needs no token association and cannot carry a custom
transfer fee, so the payment asset cannot have the defect Fallow sells findings about. Getting
there took writing the conversion by hand: `@x402/hedera` prices a dollar amount in **USDC**, and
refuses HBAR as a default asset outright. USDC is quoted alongside because the x402 client's
default spend controls only permit a network's default asset — which on Hedera is USDC — so an
agent on stock configuration can pay without changing a line.

**Why a cent and not less.** The nearest comparable agent on this chain charges 0.01 HBAR to
restate a HashScan balance. Fallow returns a priced finding and the unsigned transaction that
fixes it.

**Why not a share of what we recover.** A success fee needs custody or trust. Fallow takes
neither — it holds no key and submits nothing — so the public HCS record is what earns trust.

---

## 2. What a call costs to serve

| Item | Tinybar | USD | Note |
| --- | ---: | ---: | --- |
| Mirror node reads — 13 GETs | 0 | $0.000000 | free and unmetered, no key |
| One record on the topic | 356,025 | $0.000183 | median of Fallow's own messages |
| Hosting | 0 | $0.000000 | within the free tier at this volume |
| **Marginal cost of a paid call** | **356,025** | **$0.000183** | |

| | Tinybar | USD |
| --- | ---: | ---: |
| Revenue per call | 19,158,557 | $0.009832 |
| Cost per call | 356,025 | $0.000183 |
| **Gross per call** | **18,802,532** | **$0.009649** |

**Gross margin 98.1%.** That 356,025 is what *this agent* is charged, not what the network charges
on average: the figure here was once 572,667, a median over every submitter on the topic, which is
the wrong population for a sentence about Fallow's own cost. Fallow's records are one short line,
so the honest number is lower and the margin wider.

Batching widens it again. One message carries a Merkle root over 100 findings, so a finding costs
**3,560 tinybar** and each stays individually provable against a root the network timestamped.

**Setup is two transactions, not one**, and both are on the chain:

| One-off | Tinybar | USD |
| --- | ---: | ---: |
| `CONSENSUSCREATETOPIC` | 40,504,961 | $0.020786 |
| `CRYPTOCREATEACCOUNT` | 99,337,089 | $0.050978 |
| **Total, paid once ever** | **139,842,050** | **$0.071765** |

At 18,802,532 tinybar of gross per call, setup is repaid by the **8th** paid call — which is the
figure `/api/books` reports as `callsToRecoverSetup`, derived the same way.

The free survey costs nothing to serve, which is why it is free rather than freemium. There is no
quota to meter and no tier to upsell.

---

## 3. Two revenue lines, one of which needs no customers

**Sold surveys.** x402 calls from other agents, and wallet purchases from people. This is the line
that requires a counterparty, and a counterparty is the one thing a build cannot manufacture.

**Its own treasury.** The agent account is staked to node 43, which publishes `reward_rate_start`
**4971** — the full cap, verified against all 31 nodes on 6 December 2026 by the same scanner it
sells. At that rate:

| Treasury | Earns | |
| --- | ---: | ---: |
| 1,000 HBAR | 18.14 HBAR/yr | $0.93 |
| 10,000 HBAR | 181.44 HBAR/yr | $9.31 |
| 100,000 HBAR | 1,814.41 HBAR/yr | $93.11 |

At the balance it actually holds — 178,034,121 tinybar, about 1.78 HBAR — that line is worth
fractions of a cent a year. It is not yet income; it is the product applied to itself, and it is
checkable. An agent that sells staking hygiene and leaves its own treasury unstaked is the most
checkable form of hypocrisy on this chain.

---

## 4. Costs Fallow pays, and one it never pays

| Cost | Who pays | |
| --- | --- | --- |
| A record on the topic | **Fallow** | 356,025 tinybar · the topic is the product's memory |
| Topic and account creation | **Fallow** | 139,842,050 tinybar, once ever |
| A `ScheduleCreate`, when a browser wallet needs one | **Fallow** | 22,524,889 tinybar · $0.011559 |
| `CRYPTOUPDATEACCOUNT` to apply a fix | **the holder** | 440,572 tinybar median at the sweep · $0.000226 |
| Mirror node reads | nobody | free |

The holder paying their own fix fee is the architecture, not thrift: Fallow hands over unsigned
bytes and the holder's wallet signs them. Nothing else is possible without custody.

That fee is worth stating next to what it buys: **$0.000226 to recover $15,995 a year** on
`0.0.8428337`.

**One line here loses money and is not priced for it.** A `ScheduleCreate` costs Fallow 22,524,889
tinybar and the survey earns 19,158,557, so the convenience that lets a browser wallet apply a fix
runs at a loss. It is capped at twelve an hour rather than priced, and the unsigned bytes — which
cost Fallow nothing — always work.

---

## 5. The market, counted rather than estimated

Enumerated across every mainnet account holding ≥100,000 HBAR on **2026-12-05**, complete at 174
pages with no truncation. `pnpm verify:slow` re-counts the whole sweep and prints the drift.

| | Accounts | HBAR | USD |
| --- | ---: | ---: | ---: |
| Staked to a node **not in the address book** | 578 | 318,561,493 | $16.3M |
| Of those, on a node that **provably accrues zero** | 160 | 87,328,965 | $4.5M |
| Unstaked and **not** declining rewards | 10,206 | 611,239,319 / yr | $31.4M / yr |
| `CRYPTOUPDATEACCOUNT` **a user initiated**, network-wide, per day | 115 | — | — |

The last row is the whole thesis. Ten thousand accounts are in a correctable state and the entire
network performs 115 user-initiated account updates a day. The gap is not unwillingness, and it is
not fees at two hundredths of a cent. It is that **nobody is told** — the wallet says *staked*,
HashScan says *staked*, and the rewards simply stopped.

---

## 6. What would have to be true for this to be a business

Stated as conditions, not projections, because a projection here would be invention.

- **Buyers who are not us keep paying.** Five accounts that Fallow does not control have now paid
  it 172,427,015 tinybar. That is no longer a forecast; the condition is whether it repeats
  without being arranged.
- **Holders act on being told.** Measurable directly: a `RECEIPT` on the topic records the first
  reward that lands after a fix, against the `FINDING` the network timestamped earlier. One
  receipt exists. If findings accumulate and receipts do not, the product is information nobody
  wants — and the topic will say so in public.
- **The defect persists.** 578 accounts and 115 daily user-initiated updates say it does today. If
  Hedera shipped a wallet warning tomorrow the staking catalogue would be worth little, which is
  why the other twenty of the twenty-six checks cover allowances, token powers and contracts,
  where no such warning exists.

---

## 7. What is not yet true

Written plainly, because a business document that lists only what works is a brochure. All of it
is readable at [`/api/books`](https://fallow-hedera.vercel.app/api/books).

- **Cumulative revenue has not covered cumulative cost.** 364,012,586 tinybar received against
  456,819,908 paid — net **−92,807,322**. The track's fifth qualification reads `false` because
  of it, and the endpoint says so on every read. Against *operating* cost alone, setup excluded,
  the agent is +47,034,728 tinybar; about five more paid surveys close the whole gap.
- **Most of the revenue is still ours.** Of the eighteen purchases made at a quoted price, **ten
  — 191,585,571 tinybar — came from `0.0.10975892`**, an account the agent created and funded, so
  that money went in a circle. Eight came from outside, and with the one USDC sale counted at the
  published price that is **172,427,015 tinybar from 5 payers**. That is the number that counts,
  and it is the smaller one; the books flag the rest `ownPayers` and exclude it.
- **The watch does not notify anyone.** It publishes a daily check that can be verified; reporting
  what *changed* needs the previous observation stored somewhere a later pass can read it, and a
  Merkle root cannot be read back into the observations that produced it.
- **The scheduled fix is not priced.** See §4 — it is rate-limited instead, which caps the loss
  without turning it into a product.
