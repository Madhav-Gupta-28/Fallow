import { test } from "node:test";
import assert from "node:assert/strict";
import { networkFixture, snapshotFromFixture } from "./snapshot.ts";
import { buildBlueprint, scan } from "./blueprint.ts";
import { isCosted, isFlagged, type Finding } from "./types.ts";

const ids = (f: readonly Finding[]) => f.map((x) => x.id).sort();
const byId = (f: readonly Finding[], id: string) => f.find((x) => x.id === id);

test("a contract's findings are labelled contract, not account", () => {
  // The bug this guards: scanAccount hardcoded kind "account", so every
  // finding on a contract claimed to be an account finding. A caller choosing
  // an encoder from that field would build an AccountUpdateTransaction for a
  // contract, which is not the transaction that sets staking on one.
  const snap = snapshotFromFixture("contract-saucerswap-pool");
  assert.equal(snap.kind, "contract");

  const found = scan(snap);
  assert.ok(found.length > 0, "the pool must produce findings at all");
  for (const f of found) {
    assert.equal(f.kind, "contract", `${f.id} is labelled ${f.kind}`);
  }
});

test("a contract is scanned for the staking defect AND for what only a contract has", () => {
  const found = scan(snapshotFromFixture("contract-saucerswap-pool"));
  const got = ids(found);

  assert.ok(got.includes("contract-is-also-account"),
    "the point of the finding class: a contract has its own balance and staking election");
  // The pool holds HBAR and is unstaked, so it inherits the account finding.
  assert.ok(got.includes("unstaked"), got.join(","));

  const also = byId(found, "contract-is-also-account")!;
  assert.equal(also.severity, "info");
  assert.ok(also.evidence.some((e) => e.endpoint === "/accounts/0.0.3964804"),
    "it must cite the account endpoint, which is the whole claim");
});

test("USDC's real powers are reported from the real record, with no number attached", () => {
  const snap = snapshotFromFixture("token-fungible-usdc");
  assert.equal(snap.kind, "token");
  const found = scan(snap);

  // Measured from the fixture and re-confirmed live on 2026-12-03: USDC is
  // freeze_key set, admin_key set, supply_key set, supply_type INFINITE,
  // max_supply 0, no wipe key, no pause key, no custom fees. So all three of
  // these are true of the real token, and none of them is a loss.
  assert.deepEqual(ids(found), ["can-freeze", "supply-unbounded", "token-reconfigurable"]);
  assert.match(byId(found, "supply-unbounded")!.detail, /INFINITE|without limit/);
  const f = byId(found, "can-freeze")!;
  assert.ok(isFlagged(f), "a retained power is flagged, never costed");
  assert.match(f.title, /USDC/, "the finding names the token a reader recognises");
  assert.ok(f.whyNotCosted.length > 0);
  assert.deepEqual(f.evidence, [
    { endpoint: "/tokens/0.0.456858", field: "freeze_key", value: "set" },
  ]);

  // And nothing here is costed, so the headline is honestly zero.
  const bp = buildBlueprint(snap);
  assert.equal(bp.counts.costed, 0);
  assert.equal(bp.annualHbar, 0);
  assert.equal(bp.annualUsd, 0);
});

test("the KIDDOs royalty is reported as its real fraction, and so is its missing fallback", () => {
  const snap = snapshotFromFixture("nft-collection-kiddos");
  assert.equal(snap.kind, "nft");
  const found = scan(snap);
  const got = ids(found);

  // 5/100, collector 0.0.10972875, fallback_fee null, fee_schedule_key set,
  // admin_key set, no wipe/freeze/pause. All four verified live in verify/.
  assert.deepEqual(got, [
    "collection-reconfigurable", "royalty", "royalty-is-raisable", "royalty-no-fallback",
  ]);

  const r = byId(found, "royalty")!;
  assert.match(r.title, /5%/, "the rate is reported, not the existence of a rate");
  // The evidence carries the exact fraction and the collector on one line per
  // royalty, plus the summed total, so a reader can re-derive the percentage
  // rather than take 5% on trust.
  assert.ok(r.evidence.some((e) => String(e.value).includes("5/100")), JSON.stringify(r.evidence));
  assert.ok(r.evidence.some((e) => String(e.value).includes("1/20")
    || String(e.value).includes("5% (")), "the summed total is shown");
  assert.ok(r.evidence.some((e) => String(e.value).includes("0.0.10972875")), "it names the collector");
  assert.equal(found.filter((f) => f.id === "royalty").length, 1, "one royalty finding, not one per fee");

  // The finding that points the other way: a gift transfer pays nothing.
  assert.equal(byId(found, "royalty-no-fallback")!.severity, "info");
  assert.ok(isFlagged(byId(found, "royalty-is-raisable")!));
});

test("a live topic reports that it is mutable and nothing it cannot prove", () => {
  const snap = snapshotFromFixture("topic-live");
  assert.equal(snap.kind, "topic");
  const found = scan(snap);

  for (const f of found) {
    assert.equal(f.severity, "info", `${f.id} claims more than a topic record can show`);
    assert.ok(f.evidence.length > 0, `${f.id} has no evidence`);
  }
  // Whether this particular topic has an admin key is the chain's business, not
  // ours to assert — but if it reports one, it must cite the field.
  const admin = byId(found, "topic-admin-key");
  if (admin) {
    assert.deepEqual(admin.evidence, [
      { endpoint: "/topics/0.0.368908", field: "admin_key", value: "set" },
    ]);
  }
});

test("no finding outside the account catalogue is ever costed", () => {
  // Pricing a retained power would mean guessing at an issuer's intent, and
  // this product does not ship guesses. The headline for a token, an NFT
  // collection or a topic is therefore always zero, and that is the answer.
  for (const name of ["token-fungible-usdc", "nft-collection-kiddos", "topic-live"]) {
    const bp = buildBlueprint(snapshotFromFixture(name));
    assert.equal(bp.counts.costed, 0, `${name} produced a costed finding`);
    assert.ok(bp.findings.every((f) => !isCosted(f)), name);
    assert.equal(bp.oneOffHbar, 0, name);
  }
});

test("every finding on every fixture carries evidence and serialises to JSON", () => {
  // The bigint leak that made blueprints unserialisable reached the API before
  // a test caught it. This one covers the new finding sets too.
  for (const name of [
    "token-fungible-usdc", "nft-collection-kiddos", "contract-saucerswap-pool", "topic-live",
  ]) {
    const bp = buildBlueprint(snapshotFromFixture(name));
    assert.doesNotThrow(() => JSON.stringify(bp), `${name} is not serialisable`);
    for (const f of bp.findings) {
      assert.ok(f.evidence.length > 0, `${name}/${f.id} has no evidence`);
      assert.ok(f.title.length > 0 && f.detail.length > 0, `${name}/${f.id} is incomplete`);
      if (isFlagged(f)) assert.ok(f.whyNotCosted.length > 0, `${name}/${f.id} cannot explain itself`);
    }
  }
});

test("several percentage fees are reported as one finding with the exact total", () => {
  // Token 0.0.4929186 (MOUTH) on mainnet charges six fractional fees:
  // 4/100, 125/10000, 25/10000, 25/10000, 25/10000, 1/100000 = 6.001%.
  // The first version of this returned SIX findings, every one of them
  // carrying the id `transfer-tax-pct`, and never stated the total — so the
  // page showed six cards and the number a holder needs appeared nowhere.
  const net = networkFixture();
  const snap = {
    id: "0.0.4929186", kind: "token" as const, readAt: "1796319038", network: net,
    token: {
      token_id: "0.0.4929186", symbol: "MOUTH", type: "FUNGIBLE_COMMON",
      custom_fees: {
        fractional_fees: [
          { amount: { numerator: 4, denominator: 100 }, collector_account_id: "0.0.4929179" },
          { amount: { numerator: 125, denominator: 10000 }, collector_account_id: "0.0.4929181" },
          { amount: { numerator: 25, denominator: 10000 }, collector_account_id: "0.0.4929182" },
          { amount: { numerator: 25, denominator: 10000 }, collector_account_id: "0.0.4929184" },
          { amount: { numerator: 25, denominator: 10000 }, collector_account_id: "0.0.4929185" },
          { amount: { numerator: 1, denominator: 100000 }, collector_account_id: "0.0.4910691" },
        ],
        fixed_fees: [],
      },
    },
  };

  const found = scan(snap);
  const tax = found.filter((f) => f.id === "transfer-tax-pct");
  assert.equal(tax.length, 1, "one finding, not one per fee");
  assert.match(tax[0]!.title, /6\.001%/, tax[0]!.title);
  assert.ok(tax[0]!.evidence.some((e) => String(e.value).includes("6001/100000")),
    "the exact fraction is in the evidence, so the total can be re-derived");
  assert.equal(tax[0]!.evidence.filter((e) => e.field.startsWith("fractional_fees[")).length, 6,
    "every component is still shown");

  // And no finding id repeats within one scan of this token.
  const counts = new Map<string, number>();
  for (const f of found) counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
  assert.deepEqual([...counts.values()].filter((n) => n > 1), [], "no duplicated finding id");
});

test("a flat fee is totalled per asset rather than listed one card at a time", () => {
  const net = networkFixture();
  const snap = {
    id: "0.0.1393903", kind: "token" as const, readAt: "1796319038", network: net,
    token: {
      token_id: "0.0.1393903", symbol: "DUDE", type: "FUNGIBLE_COMMON",
      custom_fees: {
        fractional_fees: [],
        fixed_fees: [
          { amount: 100, denominating_token_id: null, collector_account_id: "0.0.1" },
          { amount: 250, denominating_token_id: null, collector_account_id: "0.0.2" },
        ],
      },
    },
  };
  const found = scan(snap).filter((f) => f.id === "transfer-tax-flat");
  assert.equal(found.length, 1);
  assert.ok(found[0]!.evidence.some((e) => String(e.value).includes("350")),
    "100 + 250 of the same asset is 350");
});

test("an immutable contract is told its idle HBAR cannot be recovered at all", () => {
  // ContractUpdate must be signed with the contract's admin key. With no admin
  // key the staking election can never change, so offering set-staked-node
  // hands over bytes that no key can sign. The loss is still reported; it stops
  // being counted in a headline that means "what you could recover".
  const net = networkFixture();
  const base = {
    id: "0.0.99999", kind: "contract" as const, readAt: "1796319038", network: net,
    account: {
      account: "0.0.99999",
      balance: { balance: 500_000 * 100_000_000, timestamp: "1796319000.0" },
      staked_node_id: null, decline_reward: false, pending_reward: 0,
    },
  };

  const mutable = scan({ ...base, contract: { admin_key: { key: "aa" } } });
  const stakingM = mutable.find((f) => f.id === "unstaked")!;
  assert.equal(stakingM.severity, "costed", "with an admin key it is fixable, so it is costed");
  assert.equal(stakingM.remedy?.op, "set-staked-node");

  const immutable = scan({ ...base, contract: { contract_id: "0.0.99999" } });
  const stakingI = immutable.find((f) => f.id === "unstaked")!;
  assert.equal(stakingI.severity, "flagged", "with no admin key nobody can fix it");
  assert.equal(stakingI.remedy, null, "no transaction is offered, because none would work");
  assert.ok(isFlagged(stakingI) && /cannot be recovered/.test(stakingI.whyNotCosted));
  assert.match(stakingI.title, /no one can change it/);

  // And the headline does not promise a recovery that is impossible.
  const bp = buildBlueprint({ ...base, contract: { contract_id: "0.0.99999" } });
  assert.equal(bp.counts.costed, 0);
  assert.equal(bp.annualHbar, 0, "an unrecoverable loss is not counted as recoverable");
  const bpM = buildBlueprint({ ...base, contract: { admin_key: { key: "aa" } } });
  assert.ok(bpM.annualHbar > 0, "the fixable one still carries its figure");
});
