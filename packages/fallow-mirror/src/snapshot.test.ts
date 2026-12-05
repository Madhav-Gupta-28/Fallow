import { test } from "node:test";
import assert from "node:assert/strict";
import { MirrorClient } from "./client.ts";
import { networkFromChain, snapshotFromChain, DEFAULT_TOKEN_DETAIL_LIMIT } from "./snapshot.ts";
import { scan, type Finding } from "@fallow/core";

/**
 * The exact body /accounts/{id}/tokens returns on mainnet.
 *
 * Copied field for field from
 * GET /accounts/0.0.1268012/tokens?limit=3 on 2026-12-03. There is no symbol,
 * no custom_fees, no freeze_key and no wipe_key here. That absence is the
 * whole reason the enrichment step exists.
 */
const REAL_ASSOCIATION = {
  automatic_association: false,
  balance: 1261885105509,
  created_timestamp: "1740115318.503320000",
  decimals: 6,
  token_id: "0.0.456858",
  freeze_status: "UNFROZEN",
  kyc_status: "NOT_APPLICABLE",
};

/** The shape /tokens/{id} returns, which does carry the properties. */
const TOKEN_DETAIL = {
  token_id: "0.0.456858",
  symbol: "USDC",
  name: "USD Coin",
  type: "FUNGIBLE_COMMON",
  freeze_key: { _type: "ED25519", key: "aa" },
  wipe_key: null,
  custom_fees: { created_timestamp: "0", fixed_fees: [{ amount: 1 }], fractional_fees: [] },
};

/**
 * 26 nodes over 2 pages, so rewardCap does not reject the list as truncated.
 *
 * `max_stake` is in TINYBAR on the mirror node — 45000000000000000 is the
 * uniform 450,000,000 HBAR cap. An earlier version of this fixture wrote
 * 450000000, which is the HBAR figure in a tinybar field and makes node
 * headroom come out negative. It did not fail any test, because this scenario
 * never reaches bestNode; it was wrong data waiting to mask a units bug.
 */
function nodes(count = 26) {
  return Array.from({ length: count }, (_, i) => ({
    node_id: i,
    reward_rate_start: 4966,
    max_stake: "45000000000000000",
    stake_rewarded: "10000000000000000",
  }));
}

const ACCOUNT = {
  account: "0.0.1268012",
  balance: { balance: 1000_00000000, timestamp: "1796313657.000000000" },
  staked_node_id: 0,
  decline_reward: false,
  pending_reward: 0,
};

type Reply = { status: number; body?: unknown };

function stub(routes: Record<string, Reply>, onCall?: (path: string) => void) {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const path = String(input).replace("https://x/api/v1", "");
    calls.push(path);
    onCall?.(path);
    const r = routes[path] ?? { status: 404 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

function accountRoutes(extra: Record<string, Reply> = {}): Record<string, Reply> {
  const id = ACCOUNT.account;
  return {
    "/network/nodes?limit=25": { status: 200, body: { nodes: nodes(25), links: { next: "/api/v1/network/nodes?limit=25&node.id=gt:24" } } },
    "/network/nodes?limit=25&node.id=gt:24": { status: 200, body: { nodes: nodes(26).slice(25), links: { next: null } } },
    "/network/exchangerate": {
      status: 200,
      body: { current_rate: { cent_equivalent: 153134, hbar_equivalent: 30000 }, timestamp: "1796313657.620599104" },
    },
    // The exact path matters: the account read asks for `transactions=false`,
    // because /accounts/{id} otherwise embeds 25 transactions with their full
    // transfer lists and nothing here reads them. Measured on mainnet, that
    // is 7.29s against 0.45s for a well-known account.
    [`/accounts/${id}?transactions=false`]: { status: 200, body: ACCOUNT },
    [`/accounts/${id}/rewards?limit=5&order=desc`]: { status: 200, body: { rewards: [] } },
    [`/accounts/${id}/tokens?limit=25`]: { status: 200, body: { tokens: [REAL_ASSOCIATION], links: { next: null } } },
    [`/accounts/${id}/allowances/crypto?limit=25`]: { status: 200, body: { allowances: [] } },
    [`/accounts/${id}/allowances/tokens?limit=25`]: { status: 200, body: { allowances: [] } },
    [`/accounts/${id}/allowances/nfts?limit=25`]: { status: 200, body: { allowances: [] } },
    "/tokens/0.0.456858": { status: 200, body: TOKEN_DETAIL },
    ...extra,
  };
}

const det = { kind: "account" as const, id: ACCOUNT.account, probes: 4 };
const ids = (f: readonly Finding[]) => f.map((x) => x.id).sort();

test("the exchange rate is read as a ratio, not assumed to be over 30000", async () => {
  const { impl } = stub(accountRoutes());
  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  const net = await networkFromChain(mc);

  // 153134 cents / 30000 hbar / 100 = $0.05104466... per HBAR.
  assert.equal(net.usdPerHbar, 153134 / 30000 / 100);
  assert.equal(net.nodes.length, 26, "both pages followed");
  assert.equal(net.nodePages, 2, "the list paginates at 25 and there are more than 25 nodes");
});

test("a token's properties are read from /tokens/{id}, because the association does not carry them", async () => {
  // The regression this guards: /accounts/{id}/tokens returns the association
  // only. Feeding that straight into the catalogue makes holds-taxed-token and
  // holds-freezable-token unreachable, so the scan silently reports nothing
  // about a token that charges a fee on every transfer.
  assert.ok(!("custom_fees" in REAL_ASSOCIATION), "the association has no custom_fees");
  assert.ok(!("freeze_key" in REAL_ASSOCIATION), "the association has no freeze_key");

  const { impl } = stub(accountRoutes());
  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  const { snapshot, meta } = await snapshotFromChain(mc, det);

  assert.equal(meta.tokensFound, 1);
  assert.equal(meta.tokensChecked, 1);

  const found = ids(scan(snapshot));
  assert.deepEqual(found, ["holds-freezable-token", "holds-taxed-token"]);

  // And the same account WITHOUT the detail read finds neither, which is what
  // the code did before the enrichment existed.
  const bare = await snapshotFromChain(
    new MirrorClient({ base: "https://x/api/v1", fetchImpl: stub(accountRoutes()).impl, retries: 0 }),
    det,
    { enrichTokens: 0 },
  );
  assert.deepEqual(ids(scan(bare.snapshot)), []);
});

test("the detail reads are capped and the shortfall is reported, not hidden", async () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ...REAL_ASSOCIATION, token_id: `0.0.${1000 + i}` }));
  const routes = accountRoutes({
    [`/accounts/${ACCOUNT.account}/tokens?limit=25`]: {
      status: 200,
      body: { tokens: many, links: { next: "/api/v1/accounts/x/tokens?limit=25&token.id=gt:0.0.1029" } },
    },
  });
  for (const t of many) routes[`/tokens/${t.token_id}`] = { status: 200, body: { ...TOKEN_DETAIL, token_id: t.token_id } };

  const { impl } = stub(routes);
  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  const { meta } = await snapshotFromChain(mc, det);

  assert.equal(meta.tokensFound, 30);
  assert.equal(meta.tokensChecked, DEFAULT_TOKEN_DETAIL_LIMIT, "capped, so one holder cannot turn a scan into a crawl");
  assert.ok(meta.tokensChecked < meta.tokensFound, "the page must be able to say it checked only some");
  assert.equal(meta.tokenListTruncated, true, "a further page of associations exists and we say so");
});

test("the request budget for one cold account scan is what the architecture claims", async () => {
  const { impl, calls } = stub(accountRoutes());
  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  const { meta } = await snapshotFromChain(mc, det);

  // 2 node pages + 1 exchange rate + 6 account reads + 1 token detail.
  assert.equal(meta.requests, 10);
  assert.equal(calls.length, 10);

  // Warm: the network snapshot is passed in, so the 3 network reads go away.
  const warm = stub(accountRoutes());
  const mc2 = new MirrorClient({ base: "https://x/api/v1", fetchImpl: warm.impl, retries: 0 });
  const net = await networkFromChain(new MirrorClient({ base: "https://x/api/v1", fetchImpl: stub(accountRoutes()).impl, retries: 0 }));
  const { meta: m2 } = await snapshotFromChain(mc2, det, { network: net });
  assert.equal(m2.requests, 7, "6 account reads plus 1 token detail");
});

test("a kind with no finding set yet still produces a snapshot rather than an error", async () => {
  const { impl } = stub(accountRoutes());
  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  const { snapshot, meta } = await snapshotFromChain(mc, { kind: "topic", id: "0.0.368908", probes: 3 });

  assert.equal(snapshot.kind, "topic");
  assert.equal(snapshot.account, undefined);
  assert.equal(meta.tokensFound, 0);
  assert.deepEqual(scan(snapshot), []);
});

test("node headroom is positive, which is what a units error would destroy", async () => {
  // max_stake and stake_rewarded are both tinybar. Mixing the units makes
  // every node look oversubscribed, bestNode silently takes its "no room
  // anywhere" fallback, and a holder with 39 HBAR is told that every node is
  // short of room. Checked here against the same shape the mirror node sends.
  const { impl } = stub(accountRoutes());
  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  const net = await networkFromChain(mc);

  const { bestNode, DEFAULT_POLICY } = await import("@fallow/core");
  const choice = bestNode(net, 1000n * 100_000_000n, DEFAULT_POLICY);

  assert.ok(choice.headroomHbar > 0, `headroom came out ${choice.headroomHbar}`);
  assert.equal(choice.headroomHbar, 350_000_000, "450,000,000 cap less 100,000,000 staked");
  assert.match(choice.reason, /has room for/, "the roomy branch, not the fallback");
});
