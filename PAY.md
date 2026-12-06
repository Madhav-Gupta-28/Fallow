# Buy a survey for a cent

Fallow sells one thing: what a Hedera id is losing, in dollars a year, with the mirror-node field
behind every figure and the unsigned transaction that fixes it.

**Try it free first** — <https://fallow-hedera.vercel.app/scan/0.0.8428337>. The paid endpoint
returns the same thing as JSON, for an agent rather than a person.

## In 60 seconds

```bash
mkdir fallow-pay && cd fallow-pay && npm init -y
npm i @x402/core@2.33.0 @x402/hedera@2.33.0 @hiero-ledger/sdk@2.90.1
curl -O https://fallow-hedera.vercel.app/pay.mjs

HEDERA_ACCOUNT=0.0.yourAccount \
HEDERA_KEY=0xyourPrivateKey \
node pay.mjs 0.0.8428337
```

`pay.mjs` reads five variables: `HEDERA_ACCOUNT`, `HEDERA_KEY`, `HEDERA_NETWORK` (default
`mainnet`), `FALLOW_URL`, and `PAY_WITH`.

**Without real money?** Set `HEDERA_NETWORK=testnet` — but Fallow's mainnet endpoint only accepts
mainnet payments, so you also need `FALLOW_URL` pointing at a testnet deployment. Ask and I will
stand one up.

## What it costs you

| | |
| --- | --- |
| The survey | **19,158,557 tinybar** of HBAR, **or** 10,000 units of USDC — you pick |
| In dollars | **$0.0098** at $0.051318/HBAR, the rate on 6 December 2026 |
| The Hedera fee | **nothing.** The Blocky402 facilitator is the fee payer |
| Token association | **none needed** if you pay in HBAR |

The tinybar amount is pinned rather than converted per request, so it is the same on every quote;
it was $0.01 at $0.052196/HBAR, the rate when it was set, and the dollar value drifts from there.

HBAR is listed first because it needs no association and cannot carry a transfer fee. **USDC is
there because the x402 client's default spend controls only permit a network's default asset,
which on Hedera is USDC** — so an agent on stock configuration can pay without changing a line.
`pay.mjs` turns those controls off to take the HBAR quote; set `PAY_WITH=usdc` for stock settings.

## Two things an integrator should know

**Settlement happens before the work.** The route settles your payment and only then runs the
survey, so a replayed payment buys nothing and there is no dedup table to get out of sync. If the
facilitator reports a payment as already settled, the survey is returned rather than an error —
you are not charged twice for re-sending the same signed payment.

**Send an `Idempotency-Key` if you retry.** A key that has already been served for that id returns
the stored answer with `"charged": false` and no payment is requested at all. The key must be
unique — at least 16 characters, and not a constant like `test` — or the request is refused, since
a guessable key would hand your paid answer to whoever guessed it. The store is regional and
short-lived, so a retry routed elsewhere may be asked to pay again; a retry carrying the **same
signed payment** is safe regardless.

## What Fallow never gets

Your key. The payment is signed on your machine and the facilitator settles it. Fallow sees a
settled payment and a payer account id, and nothing else.

## What you get back

Trimmed for width; read on 6 December 2026, so the rate and the figures derived from it will have
moved by the time you run it.

```json
{
  "asked": "0.0.8428337",
  "blueprint": {
    "id": "0.0.8428337",
    "kind": "account",
    "annualHbar": 311679.628087,
    "annualUsd": 15994.87,
    "rateUsed": 0.051318333333333334,
    "findings": [
      { "id": "dead-node-zero", "severity": "costed",
        "title": "Staked to node 2, which no longer exists",
        "hbarPerYear": 311679.628087,
        "evidence": [
          { "endpoint": "/accounts/0.0.8428337", "field": "staked_node_id", "value": 2 },
          { "endpoint": "/network/nodes",        "field": "node 2 present", "value": false },
          { "endpoint": "/accounts/0.0.8428337", "field": "pending_reward", "value": 1374230720 }
        ],
        "remedy": { "op": "set-staked-node", "target": "0.0.8428337", "nodeId": 43 } }
    ]
  },
  "read": { "totalRequests": 13 },
  "payment": { "payer": "0.0.yourAccount", "amountTinybar": "19158557", "asset": "0.0.0",
               "settled": true, "charged": true }
}
```

Every finding carries the endpoint, field and value it was decided from, so you can check any
figure against the chain without trusting this service. `rateUsed` is the rate the dollar figure
was converted at, printed so the two can never drift apart silently. `remedy` is a declarative
spec; `GET /api/fix/{id}` encodes it as **unsigned** transaction bytes that you sign in your own
wallet. Fallow never holds a key of yours and never submits anything on your behalf.

## Your payment shows up in Fallow's own books

<https://fallow-hedera.vercel.app/books>

Fallow publishes revenue and cost to a Hedera Consensus Service topic
([`0.0.10975851`](https://hashscan.io/mainnet/topic/0.0.10975851)), and the books are a reduction
over that topic — computable from the mirror node with Fallow switched off. Revenue from an
account Fallow controls is flagged as its own and excluded from the external figure, so a payment
from you is distinguishable from Fallow paying itself.

## If something fails

| Message | What it means |
| --- | --- |
| `All payment requirements were rejected by spendControls` | Your client refuses non-default assets. Either `client.setSpendControls(false)` or pay the USDC quote |
| `weak-idempotency-key` | Your `Idempotency-Key` is under 16 characters or guessable. A UUID is the usual choice |
| `invalid_exact_hedera_payload_amount_mismatch` | Payer and payee are the same account. A self-payment nets to zero, so it cannot settle |
| `PAYER_ACCOUNT_NOT_FOUND` | Your client is pointed at the wrong network for the account |
| 402 on the second request | The payment did not settle. The response body carries the facilitator's reason |

Problems or questions: open an issue, or say so in the ETHGlobal Discord and I will fix it rather
than leave you to work around it.
