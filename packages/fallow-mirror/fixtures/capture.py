#!/usr/bin/env python3
"""Capture real mainnet responses as test fixtures.

Each fixture is a map from mirror-node path to response body, with null for a
404. A 404 is recorded deliberately: it is how the detector learns what an id
is NOT, so a fixture that omits them cannot test the detector at all.

Re-run to refresh. The captured_at field records when, because every figure in
this project is a reading and not a fact about the world.
"""
import json, os, sys, time, urllib.request, urllib.error

BASE = "https://mainnet-public.mirrornode.hedera.com/api/v1"
HERE = os.path.dirname(os.path.abspath(__file__))

# id -> (filename, human label). One of every kind the detector must separate.
TARGETS = [
    ("0.0.8428337",  "account-dead-node-2",      "17.1M HBAR staked to node 2, which does not exist"),
    ("0.0.640701",   "account-unstaked-whale",   "the largest unstaked account on the network"),
    ("0.0.420",      "account-diluted-node-20",  "staked to node 20, which pays 48.4% of the cap"),
    ("0.0.11527",    "account-dead-node-24",     "staked to node 24: absent, but NOT provably zero"),
    ("0.0.456858",   "token-fungible-usdc",      "USDC: a fungible token that can freeze and wipe"),
    ("0.0.10972921", "nft-collection-kiddos",    "an NFT collection with a raisable 5% royalty"),
    ("0.0.3964804",  "contract-saucerswap-pool", "a contract, which also answers /accounts"),
    ("0.0.368908",   "topic-live",               "a live HCS topic"),
    ("0.0.10975220", "not-scannable-schedule",   "a real schedule id: a valid id that is none of the four kinds"),
    ("0.0.102",      "not-scannable-file",       "the address-book file id: also none of the four kinds"),
]

# The four probes the detector makes, in its own order, plus the per-kind reads.
PROBE_PATHS = ["/contracts/{id}", "/tokens/{id}", "/topics/{id}", "/accounts/{id}"]
EXTRA = {
    "account": ["/accounts/{id}/rewards?limit=5&order=desc",
                "/accounts/{id}/tokens?limit=25",
                "/accounts/{id}/allowances/crypto?limit=25",
                "/accounts/{id}/allowances/tokens?limit=25",
                "/accounts/{id}/allowances/nfts?limit=25"],
    "contract": ["/accounts/{id}"],
}

def get(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "fallow-fixture-capture"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code == 400:
                raise SystemExit("400 on %s -- malformed, not transient" % path)
            if attempt == 3:
                raise
        except Exception:
            if attempt == 3:
                raise
        time.sleep(0.8 * (attempt + 1))

def kind_of(bodies, i):
    if bodies.get("/contracts/%s" % i) is not None: return "contract"
    t = bodies.get("/tokens/%s" % i)
    if t is not None: return "nft" if t.get("type") == "NON_FUNGIBLE_UNIQUE" else "token"
    if bodies.get("/topics/%s" % i) is not None: return "topic"
    if bodies.get("/accounts/%s" % i) is not None: return "account"
    return "not-scannable"

def main():
    for i, name, label in TARGETS:
        bodies = {}
        for p in PROBE_PATHS:
            bodies[p.format(id=i)] = get(p.format(id=i))
        k = kind_of(bodies, i)
        for p in EXTRA.get(k, []):
            bodies[p.format(id=i)] = get(p.format(id=i))
        out = {"id": i, "label": label, "expected_kind": k,
               "captured_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
               "source": BASE, "responses": bodies}
        with open(os.path.join(HERE, name + ".json"), "w") as f:
            json.dump(out, f, indent=1, sort_keys=True)
        print("  %-26s %-13s %s" % (name, k, i))

    # The network-level reads every staking finding depends on, both pages of
    # the node list included. /network/nodes paginates at 25 and there are 31
    # nodes; a 25-node list silently corrupts the reward cap and every figure
    # derived from it, which has happened twice in this project.
    nodes, path, pages = [], "/network/nodes?limit=25", 0
    while path:
        body = get(path); pages += 1
        nodes += body["nodes"]
        nxt = (body.get("links") or {}).get("next")
        path = nxt.replace("/api/v1", "") if nxt else None
    rate = get("/network/exchangerate")
    with open(os.path.join(HERE, "network.json"), "w") as f:
        json.dump({"captured_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                   "source": BASE, "node_pages": pages, "nodes": nodes,
                   "exchangerate": rate}, f, indent=1, sort_keys=True)
    print("  %-26s %-13s %d nodes over %d pages" % ("network", "network", len(nodes), pages))

    # A deliberately truncated node list, so a test can prove the code refuses
    # it instead of quietly computing a wrong cap from 25 nodes.
    with open(os.path.join(HERE, "network-truncated.json"), "w") as f:
        json.dump({"captured_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                   "note": "first page only, on purpose: 25 of 31 nodes",
                   "nodes": nodes[:25], "node_pages": 1}, f, indent=1, sort_keys=True)
    print("  %-26s %-13s 25 of %d nodes, on purpose" % ("network-truncated", "network", len(nodes)))

if __name__ == "__main__":
    main()
