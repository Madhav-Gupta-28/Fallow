# Fallow

**Find the HBAR that is earning you nothing, and put it back to work.**

Paste any Hedera ID — an account, a token, an NFT collection, a contract. Fallow works out
which it is, then tells you what that ID is losing, in dollars per year, and hands you the
transaction that fixes it.

It never takes custody and never holds your key.

---

## The problem, in one example

Account [`0.0.8428337`](https://hashscan.io/mainnet/account/0.0.8428337) holds
**17,177,968 HBAR** — about $828,000.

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

Measured against Hedera mainnet on 2026-12-03. Every figure is reproducible with the
verification harness in [`verify/`](verify/).

| | |
| --- | --- |
| Accounts ≥100,000 HBAR staked to a node **not in the address book** | **578** — 318,561,493 HBAR |
| Of those, on a node that **provably accrues zero** | **160** — 87,328,965 HBAR |
| Accounts ≥100,000 HBAR unstaked and not declining rewards | **10,206** — forgoing ~$29.4M/yr |
| Account-update transactions **network-wide, per day** | **151** |

Ten thousand accounts in a correctable state, and 151 account updates a day across the
whole network. Nobody is fixing this, because nobody is being told.

## What was done when

Stated plainly so nobody has to guess.

The **research, the measurements and the specification were done before the event**, and
they are dated throughout: every figure in [`ARCHITECTURE.md`](ARCHITECTURE.md) carries the
date it was read from mainnet, and every test fixture carries a `captured_at` timestamp.
That work is planning — reading HIPs, enumerating accounts, pricing transactions, and
killing ten candidate products by measurement before picking this one.

The **implementation is committed here from kickoff onwards**. If anything about that split
matters for judging, ask and I will answer it directly.

## Status

The architecture is complete and verified; the code is being built against it.

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — the full specification. Every number in it was
  read from mainnet, with the request printed beside it.
- [`verify/`](verify/) — re-checks the specification against the live network, claim by
  claim, and prints PASS/FAIL. Its first run found seven problems in a document that had
  already been written carefully.

## Running it

Requires Node 23 or newer. There is no build step and the tests need no network.

```bash
pnpm install
pnpm test          # offline, over recorded mainnet snapshots
pnpm verify        # re-checks the spec against live mainnet (needs python3)
```

## Licence

MIT
