# Buy a scan for $0.01

Fallow sells one thing: what a Hedera id is losing, in dollars a year, with the mirror-node
field behind every figure and the unsigned transaction that fixes it.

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

**Want to try it without real money?** Add `HEDERA_NETWORK=testnet` — but note that Fallow's
mainnet endpoint only accepts mainnet payments, so for testnet you also need
`FALLOW_URL` pointing at a testnet deployment. Ask and I will stand one up.

## What it costs you

| | |
| --- | --- |
| The scan | **$0.01** — 19,158,557 tinybar of HBAR, or 10,000 units of USDC |
| The Hedera fee | **nothing.** The Blocky402 facilitator is the fee payer |
| Token association | **none needed** if you pay in HBAR |

Two ways to pay are quoted and you pick. HBAR is listed first because it needs no token
association and cannot carry a transfer fee. **USDC is there because the x402 client's default
spend controls only permit a network's default asset, which on Hedera is USDC** — so an agent
running stock configuration can pay without changing a line. `pay.mjs` turns those controls off
to take the HBAR quote; set `PAY_WITH=usdc` to use stock settings instead.

## What Fallow never gets

Your key. The payment is signed on your machine, and the facilitator settles it. Fallow sees a
settled payment and a payer account id, and nothing else.

## What you get back

```json
{
  "blueprint": {
    "id": "0.0.8428337",
    "annualHbar": 311366.130171,
    "annualUsd": 15372.42,
    "findings": [
      { "id": "dead-node-zero", "severity": "costed",
        "title": "Staked to node 2, which no longer exists",
        "evidence": [
          { "endpoint": "/accounts/0.0.8428337", "field": "staked_node_id", "value": 2 },
          { "endpoint": "/network/nodes", "field": "node 2 present", "value": false }
        ],
        "remedy": { "op": "set-staked-node", "target": "0.0.8428337", "nodeId": 43 } }
    ]
  },
  "payment": { "payer": "0.0.yourAccount", "transaction": "...", "settled": true }
}
```

Every finding carries the endpoint, field and value it was decided from, so you can check any
figure against the chain without trusting this service. `remedy` is a declarative spec; Fallow
can encode it as **unsigned** transaction bytes that you sign in your own wallet. It never
holds a key of yours and never submits anything on your behalf.

## Your payment shows up in Fallow's own books

<https://fallow-hedera.vercel.app/books>

Fallow publishes its own revenue and costs to a Hedera Consensus Service topic
([`0.0.10975851`](https://hashscan.io/mainnet/topic/0.0.10975851)) and the books are a
reduction over that topic — computable from the mirror node with Fallow switched off. Revenue
from an account Fallow controls is flagged as its own and excluded from the external figure, so
a payment from you is distinguishable from Fallow paying itself.

## If something fails

| Message | What it means |
| --- | --- |
| `All payment requirements were rejected by spendControls` | Your client refuses non-default assets. Either `client.setSpendControls(false)` or pay the USDC quote |
| `invalid_exact_hedera_payload_amount_mismatch` | Payer and payee are the same account. A self-payment nets to zero, so it cannot settle |
| `PAYER_ACCOUNT_NOT_FOUND` | Your client is pointed at the wrong network for the account |
| 402 on the second request | The payment did not settle. The response body carries the facilitator's reason |

Problems or questions: open an issue, or say so in the ETHGlobal Discord and I will fix it
rather than leave you to work around it.
