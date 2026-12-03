#!/usr/bin/env python3
"""Capture the control group: whales staked to nodes paying the full rate.

This sample is what licenses every dollar figure in the product. If the reward
rate the network publishes and the rewards that actually land disagree, the
staking findings are a model rather than a measurement, and must be demoted
from costed to flagged. The test over this fixture is the guard.

For each account we record only what the test needs: balance, pending reward,
the timestamp of the most recent payout, and the node's published rate.
"""
import json, os, time, urllib.request, urllib.error

BASE = "https://mainnet-public.mirrornode.hedera.com/api/v1"
HERE = os.path.dirname(os.path.abspath(__file__))
WANT = 40

def get(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "fallow-fixture-capture"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            if e.code == 400: raise SystemExit("400 on %s" % path)
            if attempt == 3: raise
        except Exception:
            if attempt == 3: raise
        time.sleep(0.8 * (attempt + 1))

nodes, path, pages = [], "/network/nodes?limit=25", 0
while path:
    b = get(path); pages += 1
    nodes += b["nodes"]
    nxt = (b.get("links") or {}).get("next")
    path = nxt.replace("/api/v1", "") if nxt else None
cap = max(n["reward_rate_start"] for n in nodes)
full = {n["node_id"] for n in nodes if n["reward_rate_start"] == cap}
print("cap %d tinybar/hbar/day, %d of %d nodes at full rate" % (cap, len(full), len(nodes)))

rows, path, pg = [], "/accounts?account.balance=gte:100000000000000&limit=100&order=asc", 0
while path and pg < 20 and len(rows) < WANT:
    b = get(path); pg += 1
    for a in b.get("accounts", []):
        if len(rows) >= WANT: break
        n = a.get("staked_node_id")
        if n not in full or a.get("decline_reward"): continue
        bal = int(a["balance"]["balance"])
        pend = int(a.get("pending_reward") or 0)
        if bal <= 0 or pend <= 0: continue
        rw = get("/accounts/%s/rewards?limit=1&order=desc" % a["account"]) or {}
        rl = rw.get("rewards") or []
        if not rl: continue
        rows.append({"account": a["account"], "balance_tinybar": str(bal),
                     "pending_reward_tinybar": str(pend),
                     "last_reward_timestamp": rl[0]["timestamp"],
                     "staked_node_id": n, "published_rate": cap})
    nxt = (b.get("links") or {}).get("next")
    path = nxt.replace("/api/v1", "") if nxt else None

out = {"captured_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
       "source": BASE, "reward_cap": cap, "full_rate_node_count": len(full),
       "note": "accounts on full-rate nodes, for checking published rate against realised payouts",
       "accounts": rows}
with open(os.path.join(HERE, "control-group.json"), "w") as f:
    json.dump(out, f, indent=1, sort_keys=True)
print("captured %d control accounts" % len(rows))
