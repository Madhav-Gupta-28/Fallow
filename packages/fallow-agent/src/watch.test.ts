import { test } from "node:test";
import assert from "node:assert/strict";
import { activeWatches, diff, observationLeaf, runPass, type Observation } from "./watch.ts";
import type { StampedRecord } from "./records.ts";

const watch = (target: string, expires: string, seq: number, payer = "0.0.1"): StampedRecord => ({
  record: { type: "WATCH", ts: "1796000000", target, payer, expires, txId: "0.0.1-1-1" },
  sequenceNumber: seq,
  consensusTimestamp: `${1796000000 + seq}.0`,
  runningHash: "",
  payer,
});

const obs = (target: string, node: string, rate: string, costed = 0): Observation =>
  ({ target, node, rate, cap: "4961", costed, annualTinybar: "0" });

test("an expired watch is not owed a check, and a live one is", () => {
  const now = 1796400000;
  const live = activeWatches(
    [watch("0.0.1", String(now - 1), 1), watch("0.0.2", String(now + 86400), 2)],
    now,
  );
  assert.deepEqual([...live.keys()], ["0.0.2"]);
});

test("paying again extends a watch and can never shorten it", () => {
  // Subscriptions are additive. If a later record could shorten one, anyone
  // able to write to the topic could switch off a stranger's monitoring.
  const now = 1796400000;
  const far = String(now + 30 * 86400);
  const near = String(now + 86400);
  const live = activeWatches([watch("0.0.9", far, 1), watch("0.0.9", near, 2)], now);
  assert.equal(live.get("0.0.9")?.expires, far, "the furthest expiry wins regardless of order");

  const other = activeWatches([watch("0.0.9", near, 1), watch("0.0.9", far, 2)], now);
  assert.equal(other.get("0.0.9")?.expires, far);
});

test("the first observation is reported, so a subscription visibly starts", () => {
  const a = diff(null, obs("0.0.5", "43", "4961"));
  assert.equal(a?.kind, "first");
});

test("a node slipping below the cap is the alert this product exists for", () => {
  // Measured on mainnet: node 20 pays 2400 against a cap of 4961 with
  // 930,650,512 HBAR on it. Nothing visible changes for the holder — the
  // wallet still says staked and a reward still arrives, about half size.
  const a = diff(obs("0.0.5", "20", "4961"), obs("0.0.5", "20", "2400"));
  assert.equal(a?.kind, "rate-fell-below-cap");
  assert.match(a!.detail, /51\.6% below/);
});

test("nothing changing produces no alert at all", () => {
  // A subscriber told the same true thing every day stops reading, and then
  // misses the one message that mattered.
  assert.equal(diff(obs("0.0.5", "43", "4961"), obs("0.0.5", "43", "4961")), null);
});

test("a recovery is reported too, so the record is not only bad news", () => {
  const a = diff(obs("0.0.5", "20", "2400"), obs("0.0.5", "20", "4961"));
  assert.equal(a?.kind, "rate-returned-to-cap");
});

test("moving node, and unstaking, are both told", () => {
  assert.equal(diff(obs("0.0.5", "20", "2400"), obs("0.0.5", "43", "4961"))?.kind, "stake-changed");
  assert.equal(diff(obs("0.0.5", "43", "4961"), obs("0.0.5", "none", "0"))?.kind, "stake-changed");
});

test("the root commits to what was seen, not to the order scans finished in", () => {
  const a = runPass([obs("0.0.2", "43", "4961"), obs("0.0.1", "43", "4961")], new Map());
  const b = runPass([obs("0.0.1", "43", "4961"), obs("0.0.2", "43", "4961")], new Map());
  assert.equal(a.root, b.root, "the same observations must give the same root");
  assert.deepEqual(a.observations.map((o) => o.target), ["0.0.1", "0.0.2"]);
});

test("a changed observation changes the root", () => {
  // Otherwise 'you were checked' would be unfalsifiable.
  const a = runPass([obs("0.0.1", "43", "4961")], new Map());
  const b = runPass([obs("0.0.1", "20", "2400")], new Map());
  assert.notEqual(a.root, b.root);
});

test("an empty pass has no root rather than a root over nothing", () => {
  const p = runPass([], new Map());
  assert.equal(p.root, null);
  assert.deepEqual(p.alerts, []);
});

test("a leaf is reproducible by anyone holding the observation", () => {
  const o = obs("0.0.7", "43", "4961", 2);
  assert.equal(observationLeaf(o), observationLeaf({ ...o }));
  assert.match(observationLeaf(o), /^[0-9a-f]{96}$/);
});
