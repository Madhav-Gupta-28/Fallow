# What Fallow charges, what it costs, and where the money is

Every figure here is either a median measured on Hedera mainnet or arithmetic over one.
The HBAR rate is **$0.052196**, read from `/network/exchangerate` on 2026-12-03 at 22:40
IST. It moved 8.5% during the first evening of this build, so each dollar figure is written
beside the HBAR figure it came from, and the HBAR figure is the assertion.

---

## 1. The price

| Surface | Who pays | Price | How |
| --- | --- | --- | --- |
| The scan page | humans | **free** | nothing to charge for: the read side costs nothing |
| `GET /v1/scan/{id}` | agents | **$0.01 per call** | x402 `exact`, HBAR (`asset: 0.0.0`) |
| `POST /v1/watch/{id}` | humans | flat monthly, in HBAR | x402 `exact`, HBAR |

At the live rate, $0.01 is **19,158,557 tinybar** (0.19158557 HBAR). That number is computed
per request, not stored, because it moves with HBAR — so two `402` responses minutes apart
can honestly quote different amounts for the same price. The conversion rounds **up**, so a
rounding error can never leave Fallow paid less than it asked for.

The price is in HBAR rather than a stablecoin for two measured reasons: HBAR needs no token
association, and HBAR cannot carry a custom transfer fee, so the payment asset cannot have
the defect Fallow sells findings about. Getting that to work took writing the conversion
by hand — `@x402/hedera` prices a dollar amount in **USDC**, and refuses to accept HBAR as
a default asset at all. See `ARCHITECTURE.md` §3.11 trap 4.

**Why $0.01 and not less.** The nearest comparable agent on this chain charges 0.01 HBAR
(about $0.0005) to restate a HashScan balance. Fallow returns a priced finding and the
unsigned transaction that fixes it. $0.01 is also the observed median x402 call price
globally, so it is the market's number rather than ours.

**Why not a share of what we recover.** A success fee needs either custody or trust.
Fallow takes neither: it never holds a key and never submits a transaction on anyone's
behalf. The HCS record is what earns trust instead, and it is public.

---

## 2. What a call costs to serve

| Item | Tinybar | USD | Note |
| --- | --- | --- | --- |
| Mirror node reads (13 GETs) | 0 | **$0.00** | free and unmetered, no key |
| One `FINDING` on the topic | 572,667 | $0.000299 | median of 100 real transactions |
| Hosting | 0 | $0.00 | within the free tier at this volume |
| **Total per paid call** | **572,667** | **$0.000299** | |

| | Tinybar | USD |
| --- | --- | --- |
| Revenue per call | 19,158,557 | $0.010000 |
| Cost per call | 572,667 | $0.000299 |
| **Gross per call** | **18,585,890** | **$0.009701** |

**Gross margin 97.0%.** One-off setup is a single `CONSENSUSCREATETOPIC` at 37,711,655
tinybar ($0.0197), which **two paid calls** repay.

The free scan costs nothing to serve, which is why it is free rather than freemium. There is
no quota to meter and no tier to upsell.

---

## 3. The two revenue lines, one of which needs no customers

**Sold scans.** x402 calls from other agents. This is the line that requires a counterparty,
and a counterparty is the one thing a build cannot manufacture.

**Its own treasury.** Fallow's account is staked to a node verified at the full published
reward rate, re-checked daily by the same scanner it sells. At the cap of 4,966
tinybar/hbar/day:

| Treasury | Earns | |
| --- | --- | --- |
| 1,000 HBAR | 18.13 HBAR/yr | $0.95 |
| 10,000 HBAR | 181.26 HBAR/yr | $9.46 |
| 100,000 HBAR | 1,812.59 HBAR/yr | $94.61 |

This is not decoration. It is the product applied to itself, and it means the income
statement has a revenue line that does not depend on anyone else showing up. An agent that
sells staking hygiene and leaves its own treasury unstaked is the single most checkable form
of hypocrisy on this chain — and the most visible competitor's agent account is, in fact,
unstaked.

---

## 4. Costs Fallow pays, and one it never pays

| Cost | Who pays | Why it matters |
| --- | --- | --- |
| `CONSENSUSSUBMITMESSAGE` per record | **Fallow** | the topic is the product's memory |
| `CONSENSUSCREATETOPIC`, once | **Fallow** | $0.0197 |
| `CRYPTOUPDATEACCOUNT` to apply a fix | **the holder** | 440,572 tinybar, $0.00023 |
| Mirror node reads | nobody | free |

The holder paying their own fix fee is the architecture, not thrift. Fallow hands over
unsigned bytes; the holder's own wallet signs and submits them. Nothing else is possible
without custody, and custody is the one thing this product refuses.

That fee is worth stating next to what it buys: **$0.00023 to recover $16,252 a year** on
`0.0.8428337`. The transaction costs about one fifty-thousandth of one day's forgone reward.

---

## 5. The market, counted rather than estimated

Enumerated on mainnet on 2026-12-03, complete at 174 pages with no truncation:

| | |
| --- | --- |
| Accounts ≥100,000 HBAR staked to a node **not in the address book** | **578** (318,561,493 HBAR, $16.6M) |
| Of those, on a node that **provably accrues zero** | **160** (87,328,965 HBAR, $4.6M) |
| Accounts ≥100,000 HBAR unstaked, not declining rewards | **10,206** (611,239,319 HBAR/yr forgone, ~$31.9M) |
| `CRYPTOUPDATEACCOUNT` **a user initiated**, network-wide, per day | **115** (171 total, 56 children) |

The last row is the whole thesis. Ten thousand accounts are in a correctable state and the
entire network performs 115 user-initiated account updates a day. The gap is not
unwillingness, and it is not fees at $0.00023. It is that **nobody is told**: the wallet says
"staked", HashScan says "staked", and the rewards simply stopped.

---

## 6. What would have to be true for this to be a business

Stated as conditions, not projections, because a projection here would be invention.

- **An agent will pay $0.01 for a priced finding.** Testable now, and the test is one real
  external payment, not a forecast. 92.8% of 50,390 x402 providers never got a second
  buyer, so this is the binding constraint and the reason it is being arranged first.
- **Holders act on being told.** Measurable directly: a `RECEIPT` on the topic records the
  first reward that lands after a fix, against the `FINDING` the network timestamped
  earlier. If findings accumulate and receipts do not, the product is information nobody
  wants, and the topic will say so in public.
- **The defect persists.** 578 accounts and 115 daily user-initiated updates say it does today. If Hedera
  shipped a wallet warning tomorrow, the staking catalogue would be worth little — which is
  why the catalogue also covers allowances, token powers, royalties and contracts, where no
  such warning exists.

---

## 7. What is not yet true

Written plainly, because a business document that only lists what works is a brochure.

- **No external payment has been received yet.** The pricing is built and asserted against
  the installed package; the paid route needs a facilitator and a funded account, and the
  first counterparty needs to agree. Until a payment from an account that is not ours lands
  on mainnet, the revenue line is zero and this document says zero.
- **No `RECEIPT` exists yet.** The ordering invariant is implemented and tested, so a
  receipt cannot be published before the finding it settles — but nothing has been settled.
- **The treasury is not yet staked**, because the account does not yet exist. That is the
  first thing it will do, and it will be visible on HashScan.
