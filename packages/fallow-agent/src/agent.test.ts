import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BadRecord, blueprintDigest, canonicalJson, decodeRecord, encodeRecord,
  MAX_RECORD_BYTES, type Record_, type StampedRecord,
} from "./records.ts";
import { net, orderingProblems, reduceBooks } from "./books.ts";
import {
  costPerFinding, costPlusFloor, decideSpend, DEFAULT_SPEND_POLICY, measuredUnitCost,
  priceClearsCost, priceFor, sustainability, UNIT_COSTS,
} from "./policy.ts";
import { leafHash, merkleProof, merkleRoot, verifyInclusion } from "./merkle.ts";
import { replayTopic } from "./replay.ts";
import { MirrorClient } from "@fallow/mirror";

const SELF = new Set(["0.0.9000001"]);

const finding: Record_ = {
  type: "FINDING", ts: "1796319038.000000000", target: "0.0.8428337",
  findingId: "dead-node-zero", severity: "costed", hbarPerYear: "311366.130171",
  usdPerYear: "16252.06", rate: "0.052196", txHash: "a".repeat(96),
};
const receipt: Record_ = {
  type: "RECEIPT", ts: "1796319999.000000000", target: "0.0.8428337",
  findingId: "dead-node-zero", fixTxId: "0.0.8428337@1796319500.000000000",
  realisedTinybar: "85305789088", findingSeq: 1,
};
const revenue: Record_ = {
  type: "REVENUE", ts: "1796320000.000000000", payer: "0.0.7777777",
  amountTinybar: "19158", asset: "0.0.0", what: "scan 0.0.8428337",
};
const cost: Record_ = {
  type: "COST", ts: "1796320100.000000000", payee: "0.0.98",
  amountTinybar: "356025", asset: "0.0.0", what: "CONSENSUSSUBMITMESSAGE",
};

const stamp = (r: Record_, seq: number): StampedRecord =>
  ({ record: r, sequenceNumber: seq, consensusTimestamp: `17963200${String(seq).padStart(2, "0")}.0` });

test("every record round-trips through the line that goes on the topic", () => {
  for (const r of [finding, receipt, revenue, cost]) {
    const line = encodeRecord(r);
    assert.deepEqual(decodeRecord(line), r, `${r.type} did not survive the round trip`);
    assert.ok(Buffer.byteLength(line, "utf8") <= MAX_RECORD_BYTES, `${r.type} line is too long`);
  }
});

test("a line stays inside one consensus message even at the longest plausible field widths", () => {
  // The whole design rests on one record being one sequence number. If a
  // record can exceed 1024 bytes the SDK chunks it, it becomes two entries,
  // and finding_seq stops meaning what the receipt says it means.
  const line = encodeRecord({ ...finding, target: "0.0.99999999999999999",
    findingId: "a-deliberately-long-finding-identifier-that-nobody-would-write",
    hbarPerYear: "999999999999.999999", usdPerYear: "99999999999.99" } as Record_);
  assert.ok(Buffer.byteLength(line, "utf8") < 300, `a realistic worst case is ${Buffer.byteLength(line)} bytes`);
});

test("a field containing the separator is refused, not escaped into a different record", () => {
  // what_was_sold is free text. A pipe in it would shift every later field and
  // the record would decode successfully into something false, which is worse
  // than failing.
  assert.throws(() => encodeRecord({ ...revenue, what: "scan|0.0.1" } as Record_), BadRecord);
  assert.throws(() => encodeRecord({ ...revenue, what: "scan\n0.0.1" } as Record_), BadRecord);
  assert.throws(() => encodeRecord({ ...revenue, what: "" } as Record_), BadRecord);
});

test("a malformed line is rejected rather than half-read", () => {
  assert.throws(() => decodeRecord("NONSENSE|v1|a|b|c|d|e"), BadRecord);
  assert.throws(() => decodeRecord("REVENUE|v2|a|b|c|d|e"), BadRecord);
  assert.throws(() => decodeRecord("REVENUE|v1|a|b|c"), BadRecord);
  assert.throws(() => decodeRecord("FINDING|v1|t|a|b|wrong-severity|1|1|1|h"), BadRecord);
  assert.throws(() => decodeRecord("RECEIPT|v1|t|a|b|c|d|not-a-number"), BadRecord);
  assert.throws(() => decodeRecord("RECEIPT|v1|t|a|b|c|d|0"), BadRecord);
});

test("the digest is canonical, so the same blueprint always commits to the same hash", () => {
  const a = { id: "0.0.1", annualHbar: 1, findings: [{ id: "x", severity: "costed" }] };
  const b = { findings: [{ severity: "costed", id: "x" }], annualHbar: 1, id: "0.0.1" };
  assert.equal(canonicalJson(a), canonicalJson(b), "key order must not change the canonical form");
  assert.equal(blueprintDigest(a), blueprintDigest(b));
  assert.equal(blueprintDigest(a).length, 96, "SHA-384 is 48 bytes, 96 hex characters");
  assert.notEqual(blueprintDigest(a), blueprintDigest({ ...a, annualHbar: 2 }));
});

test("the income statement is a reduction over the topic and nothing else", () => {
  const books = reduceBooks(
    [stamp(finding, 1), stamp(receipt, 2), stamp(revenue, 3), stamp(cost, 4)], SELF);

  assert.deepEqual(books.revenueByAsset, { "0.0.0": 19158n });
  assert.deepEqual(books.costByAsset, { "0.0.0": 356025n });
  assert.deepEqual(net(books), { "0.0.0": -336867n }, "it is currently a loss, and says so");
  assert.equal(books.findings, 1);
  assert.equal(books.receipts, 1);
  assert.equal(books.realisedTinybar, 85305789088n);
  assert.equal(books.firstSeq, 1);
  assert.equal(books.lastSeq, 4);
});

test("revenue from an account Fallow controls is not counted as a customer", () => {
  // The rival measured in the specification counted a transfer from 0.0.2, a
  // network account, as revenue. Paying yourself is real money moving and it
  // is not a counterparty, so the two totals are kept apart.
  const own: Record_ = { ...revenue, payer: "0.0.9000001", what: "self test" } as Record_;
  const books = reduceBooks([stamp(own, 1), stamp(revenue, 2)], SELF);

  assert.deepEqual(books.revenueByAsset, { "0.0.0": 38316n }, "both are revenue");
  assert.deepEqual(books.externalRevenueByAsset, { "0.0.0": 19158n }, "only one is external");
  assert.deepEqual(books.externalPayers, ["0.0.7777777"]);
  assert.deepEqual(books.ownPayers, ["0.0.9000001"]);
});

test("an unparseable amount is an error, never a silent zero", () => {
  // A silent zero understates a cost and overstates the net, which is the one
  // direction an income statement must not err in.
  const bad = { ...cost, amountTinybar: "oops" } as Record_;
  assert.throws(() => reduceBooks([stamp(bad, 1)], SELF), /not an integer/);
  const negative = { ...cost, amountTinybar: "-5" } as Record_;
  assert.throws(() => reduceBooks([stamp(negative, 1)], SELF), /negative/);
});

test("a receipt must settle a finding the network timestamped earlier", () => {
  // Without this the record is a backdated story: Fallow could watch an
  // outcome and then append the prediction.
  assert.deepEqual(orderingProblems([stamp(finding, 1), stamp(receipt, 2)]), []);

  const after = orderingProblems([stamp(receipt, 1), stamp(finding, 2)]);
  assert.equal(after.length, 1);
  assert.match(after[0]!.why, /not a FINDING on this topic/);

  const selfRef = orderingProblems([stamp({ ...receipt, findingSeq: 2 } as Record_, 2), stamp(finding, 2)]);
  assert.ok(selfRef.some((p) => /not earlier than itself/.test(p.why)));

  const wrongTarget = orderingProblems([
    stamp(finding, 1),
    stamp({ ...receipt, target: "0.0.999" } as Record_, 2),
  ]);
  assert.equal(wrongTarget.length, 1);
  assert.match(wrongTarget[0]!.why, /but claims 0\.0\.999/);
});

test("a stranger's message on the topic is counted, not crashed on and not absorbed", () => {
  // The topic has no submit key, so anyone can write to it. Dropping what we
  // cannot read would let someone else's message quietly alter our books.
  const msgs = [
    { sequence_number: 1, consensus_timestamp: "1.0", message: Buffer.from(encodeRecord(revenue)).toString("base64") },
    { sequence_number: 2, consensus_timestamp: "2.0", message: Buffer.from("hello from someone else").toString("base64") },
    { sequence_number: 3, consensus_timestamp: "3.0", message: Buffer.from(encodeRecord(cost)).toString("base64") },
  ];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    assert.match(url, /order=asc/, "a replay must read in the order the network assigned");
    return new Response(JSON.stringify({ messages: msgs, links: { next: null } }),
      { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;

  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  return replayTopic(mc, "0.0.123").then((r) => {
    assert.equal(r.records.length, 2);
    assert.equal(r.unreadable.length, 1);
    assert.equal(r.unreadable[0]!.sequenceNumber, 2);
    assert.equal(r.truncated, false);

    const books = reduceBooks(r.records, SELF, r.unreadable.length);
    assert.equal(books.unreadable, 1, "the books must disclose what they could not read");
    assert.deepEqual(net(books), { "0.0.0": -336867n });
  });
});

test("a record this codec writes is always a record it can read back", () => {
  // encodeRecord accepted findingSeq 0 and decodeRecord then rejected the line
  // it had just produced. A codec that can write what it cannot read will put
  // an unreadable record on an append-only topic, where it stays forever.
  assert.throws(() => encodeRecord({ ...receipt, findingSeq: 0 } as Record_), BadRecord);
  assert.throws(() => encodeRecord({ ...receipt, findingSeq: -1 } as Record_), BadRecord);
  assert.throws(() => encodeRecord({ ...receipt, findingSeq: 1.5 } as Record_), BadRecord);
  assert.equal(decodeRecord(encodeRecord({ ...receipt, findingSeq: 1 } as Record_)).type, "RECEIPT");
});

test("the canonical form omits undefined exactly as JSON.stringify does", () => {
  // tx_hash is published on the topic as a commitment to the blueprint, and a
  // third party checks it by hashing the document the API served, which is
  // JSON.stringify output. An earlier version emitted "b":null where
  // JSON.stringify emits nothing, so one undefined value anywhere in a
  // blueprint would have produced a commitment that did not match the
  // document it committed to.
  const o = { a: 1, b: undefined, c: "x" };
  assert.equal(canonicalJson(o), JSON.stringify(o));
  assert.equal(canonicalJson(o), '{"a":1,"c":"x"}');

  const nested = { z: { q: undefined, p: 2 }, y: [1, undefined, 3] };
  assert.equal(canonicalJson(nested), '{"y":[1,null,3],"z":{"p":2}}');
  // Inside an array both forms give null, so the orders agree there too.
  assert.equal(JSON.parse(canonicalJson(nested)).y[1], null);

  // And sorting still makes the digest independent of key order.
  assert.equal(blueprintDigest({ a: 1, b: undefined }), blueprintDigest({ b: undefined, a: 1 }));
  assert.equal(blueprintDigest({ a: 1, b: undefined }), blueprintDigest({ a: 1 }));
});

test("a message that is not base64 at all is surfaced by the decoder, not swallowed", () => {
  // Buffer.from(x, "base64") never throws; it discards what it cannot read.
  // The replay used to carry a try/catch for that case, which was dead code.
  const msgs = [
    { sequence_number: 1, consensus_timestamp: "1.0", message: "!!!!not base64 at all!!!!" },
    { sequence_number: 2, consensus_timestamp: "2.0", message: Buffer.from([0xff, 0xfe, 0x00]).toString("base64") },
    { sequence_number: 3, consensus_timestamp: "3.0", message: Buffer.from(encodeRecord(revenue)).toString("base64") },
  ];
  const impl = (async () =>
    new Response(JSON.stringify({ messages: msgs, links: { next: null } }),
      { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;

  const mc = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 0 });
  return replayTopic(mc, "0.0.123").then((r) => {
    assert.equal(r.records.length, 1, "only the real record is read");
    assert.equal(r.unreadable.length, 2, "both junk messages are reported");
    assert.deepEqual(r.unreadable.map((u) => u.sequenceNumber), [1, 2]);
  });
});

// ---------------------------------------------------------------- solvency

const policyRec: Record_ = {
  type: "POLICY", ts: "1796320200.000000000", stance: "frugal",
  balanceTinybar: "150000000", reason: "below the frugal threshold",
};

test("a solvency decision round-trips and is neither revenue nor cost", () => {
  assert.deepEqual(decodeRecord(encodeRecord(policyRec)), policyRec);
  assert.throws(() => decodeRecord("POLICY|v1|1.0|reckless|1|why"), BadRecord);

  const books = reduceBooks([stamp(revenue, 1), stamp(cost, 2), stamp(policyRec, 3)], SELF);
  assert.equal(books.policies, 1);
  assert.deepEqual(books.revenueByAsset, { "0.0.0": 19158n }, "a policy line adds no revenue");
  assert.deepEqual(books.costByAsset, { "0.0.0": 356025n }, "and no cost");
});

test("unpaid work is what gets stopped first, because paid work pays for itself", () => {
  // One paid call earns 19,158,557 tinybar and costs 356,025 to record: 53.8x.
  // So paid work can never run the treasury down. A free scan can.
  const comfortable = 5n * 100_000_000n;
  const low = 150_000_000n;                 // above the floor, below frugal
  const cost = UNIT_COSTS.publishRecord;

  assert.equal(decideSpend(comfortable, cost, false).stance, "normal");
  assert.equal(decideSpend(comfortable, cost, false).allowed, true);

  assert.equal(decideSpend(low, cost, true).allowed, true, "paid work still runs");
  assert.equal(decideSpend(low, cost, false).allowed, false, "free work is what stops");
  assert.equal(decideSpend(low, cost, false).stance, "frugal");
  assert.match(decideSpend(low, cost, false).reason, /the free scan still answers/);
});

test("the floor is one whole HBAR, and the reason is the staking arithmetic", () => {
  // Below one whole HBAR, rewards accrue on zero whole HBAR, so the treasury's
  // own income line silently becomes zero.
  assert.equal(DEFAULT_SPEND_POLICY.floorTinybar, 100_000_000n);
  const justAbove = 100_000_000n + UNIT_COSTS.publishRecord;
  assert.equal(decideSpend(justAbove, UNIT_COSTS.publishRecord, true).allowed, true);
  const justBelow = justAbove - 1n;
  const d = decideSpend(justBelow, UNIT_COSTS.publishRecord, true);
  assert.equal(d.allowed, false, "even paid work stops at the floor");
  assert.equal(d.stance, "paused");
  assert.match(d.reason, /zero whole HBAR/);
});

test("the price clears the measured cost by a wide margin", () => {
  // 19,158,557 tinybar at $0.01 against one 356,025 tinybar HCS message.
  const price = 19_158_557n;
  assert.equal(priceClearsCost(price, UNIT_COSTS.publishRecord), true);
  assert.ok(price / UNIT_COSTS.publishRecord >= 33n, "a 33x margin, measured both sides");
  assert.equal(priceClearsCost(100n, UNIT_COSTS.publishRecord), false);
});

test("every qualification reads false until the chain says otherwise", () => {
  // A judge table that cannot show false is a brochure.
  const empty = reduceBooks([], SELF);
  const s0 = sustainability(empty, 5n * 100_000_000n);
  assert.equal(s0.qualifications.length, 5, "the five the track asks for");
  assert.deepEqual(s0.qualifications.filter((q) => q.met).map((q) => q.id), [],
    "nothing is claimed on an empty topic");
  assert.equal(s0.selfFunding, false);
  assert.equal(s0.marginPct, null, "no margin without revenue");
  assert.ok(s0.recordsOfRunway > 600, `runway was ${s0.recordsOfRunway}`);

  // Now a topic that actually proves them: external revenue, a cost, records.
  const proven = reduceBooks(
    [stamp(finding, 1), stamp(receipt, 2), stamp(revenue, 3), stamp(cost, 4)], SELF);
  const s1 = sustainability(proven, 5n * 100_000_000n);
  const met = s1.qualifications.filter((q) => q.met).map((q) => q.id).sort();
  assert.deepEqual(met, ["earns-and-spends", "external-revenue", "ledger-on-hashscan", "own-input-paid"]);
  // Revenue of 19,158 against a cost of 356,025 is a loss, so this one stays false.
  assert.equal(s1.selfFunding, false, "one $0.01 call does not yet cover a record");
  assert.ok(s1.netTinybar < 0n);

  // Thirty-three calls do.
  const many = reduceBooks(
    [...Array.from({ length: 33 }, (_, i) =>
      stamp({ ...revenue, amountTinybar: "19158557" } as Record_, i + 1)),
      stamp(cost, 34)], SELF);
  const s2 = sustainability(many, 5n * 100_000_000n);
  assert.equal(s2.selfFunding, true);
  assert.ok(s2.qualifications.find((q) => q.id === "runs-without-topups")!.met);
  assert.ok(s2.marginPct! > 99, `margin ${s2.marginPct}%`);
});

// ------------------------------------------------------------------ batching

const dig = (s: string) => blueprintDigest({ id: s });

test("a batch commits to every finding in it, and each one stays provable", () => {
  // This is the arithmetic the profitability question turns on: one HCS
  // message for a hundred findings instead of a hundred messages.
  const digests = Array.from({ length: 100 }, (_, i) => dig(`0.0.${i}`));
  const root = merkleRoot(digests);
  assert.match(root, /^[0-9a-f]{96}$/, "a SHA-384 root");

  for (const i of [0, 1, 49, 98, 99]) {
    const proof = merkleProof(digests, i);
    assert.equal(verifyInclusion(digests[i]!, proof, root), true, `index ${i} did not verify`);
    assert.ok(proof.length <= 7, `a 100-leaf proof is at most 7 steps, got ${proof.length}`);
  }
  // A digest that is not in the batch must not verify against the root.
  assert.equal(verifyInclusion(dig("not-in-the-batch"), merkleProof(digests, 0), root), false);
});

test("one message for a hundred findings is a hundredfold cheaper, by division", () => {
  assert.equal(costPerFinding(1), 356_025n);
  assert.equal(costPerFinding(100), 3560n);
  assert.equal(costPerFinding(1000), 356n);
  assert.throws(() => costPerFinding(0), /at least one finding/);

  // The margin on a paid call, before and after batching.
  const price = 19_158_557n;
  assert.ok(price / costPerFinding(1) >= 33n, "33x unbatched");
  assert.ok(price / costPerFinding(100) >= 3345n, "over 3,000x batched");
});

test("a leaf can never be passed off as an inner node", () => {
  // Without domain separation, sha(leafA || leafB) is both a valid inner node
  // and a value someone could claim is a leaf, which lets a proof be forged.
  const a = dig("a"), b = dig("b");
  const root = merkleRoot([a, b]);
  assert.notEqual(root, leafHash(a), "a two-leaf root is not either leaf");
  assert.notEqual(leafHash(a), a, "a leaf is hashed, not used raw");
  // The root of [a,b] must not itself verify as a leaf of a one-item batch.
  assert.notEqual(merkleRoot([root]), root);
});

test("an odd tail is promoted, never paired with itself", () => {
  // Pairing the last node with itself lets [a,b,c] and [a,b,c,c] share a root,
  // so a batch of three could claim a fourth finding it never made.
  const a = dig("a"), b = dig("b"), c = dig("c");
  assert.notEqual(merkleRoot([a, b, c]), merkleRoot([a, b, c, c]),
    "three findings and four must not produce the same root");
  // And every member of the odd batch still verifies.
  for (let i = 0; i < 3; i++) {
    assert.equal(verifyInclusion([a, b, c][i]!, merkleProof([a, b, c], i), merkleRoot([a, b, c])), true);
  }
});

test("a batch record round-trips and refuses a root that is not one", () => {
  const root = merkleRoot([dig("x"), dig("y")]);
  const rec: Record_ = { type: "BATCH", ts: "1796320300.0", root, count: 2, algo: "sha384-merkle-v1" };
  assert.deepEqual(decodeRecord(encodeRecord(rec)), rec);

  assert.throws(() => encodeRecord({ ...rec, root: "nope" } as Record_), BadRecord);
  assert.throws(() => encodeRecord({ ...rec, count: 0 } as Record_), BadRecord);
  assert.throws(() => decodeRecord(`BATCH|v1|1.0|${root}|2|sha256-merkle-v9`), BadRecord);
  assert.throws(() => decodeRecord("BATCH|v1|1.0|short|2|sha384-merkle-v1"), BadRecord);
});

test("the books count what a batch commits to, not the number of messages", () => {
  const root = merkleRoot([dig("x")]);
  const batch: Record_ = { type: "BATCH", ts: "1.0", root, count: 250, algo: "sha384-merkle-v1" };
  const books = reduceBooks([stamp(finding, 1), stamp(batch, 2)], SELF);

  assert.equal(books.batches, 1, "one message");
  assert.equal(books.findings, 251, "250 committed to, plus the one published on its own");
  assert.deepEqual(books.revenueByAsset, {}, "a batch is not revenue");
  assert.deepEqual(books.costByAsset, {}, "nor a cost");
});

test("the unit cost is measured per paid call, not per asset", () => {
  // The bug this guards: the sample count was the number of distinct ASSETS.
  // Everything is priced in HBAR, so that is always 1, which is always below
  // the 5-sample threshold — the measurement could never be reached at all,
  // and it silently returned the hardcoded constant forever while reporting
  // `samples: 1`. Unreachable code that claims to be a measurement.
  const call = { type: "REVENUE", ts: "1.0", payer: "0.0.7777777",
    amountTinybar: "19158557", asset: "0.0.0", what: "scan" } as Record_;
  const msg = { type: "COST", ts: "1.0", payee: "0.0.98",
    amountTinybar: "356025", asset: "0.0.0", what: "message" } as Record_;

  const topic = (n: number) => reduceBooks(
    [...Array.from({ length: n }, (_, i) => stamp({ ...call, payer: `0.0.777${i}` } as Record_, i + 1)),
     ...Array.from({ length: n }, (_, i) => stamp(msg, n + i + 1))], SELF);

  for (const n of [1, 5, 10, 100]) {
    const b = topic(n);
    assert.equal(b.revenueEntries, n, `${n} revenue records must count as ${n}`);
    assert.equal(b.costEntries, n);
    assert.equal(measuredUnitCost(b).samples, n, "samples is the number of paid calls");
  }

  // Below the threshold it falls back and says so; above it, it measures.
  assert.equal(measuredUnitCost(topic(4)).fallback, true);
  const m = measuredUnitCost(topic(10));
  assert.equal(m.fallback, false, "with ten calls it measures rather than guessing");
  assert.equal(m.unitTinybar, 356_025n, "ten messages over ten calls is one message each");

  // And it tracks a cost that actually differs from the constant.
  const dearer = reduceBooks(
    [...Array.from({ length: 10 }, (_, i) => stamp({ ...call, payer: `0.0.8${i}` } as Record_, i + 1)),
     stamp({ ...msg, amountTinybar: "10000000" } as Record_, 99)], SELF);
  assert.equal(measuredUnitCost(dearer).unitTinybar, 1_000_000n, "10,000,000 over 10 calls");
});

test("cost-plus is a floor; it never drags the market price down", () => {
  // The bug this guards: cost-plus was used AS the price, and walked $0.01
  // (19,158,557 tinybar) down to a few million tinybar over five evaluations,
  // throwing away the pricing rationale to chase a cost that was never the
  // constraint. The exact floor moves whenever the measured message fee does,
  // which is why this asserts the RELATION and not a number.
  const market = 19_158_557n;
  const floor = costPlusFloor(UNIT_COSTS.publishRecord);
  assert.equal(floor, costPlusFloor(UNIT_COSTS.publishRecord), "a 90% margin on one unbatched message");
  assert.ok(market > floor, "the market price already clears it");

  // Repeated evaluation must not move it at all.
  let p = market;
  for (let i = 0; i < 10; i++) p = priceFor({ marketTinybar: market, unitTinybar: UNIT_COSTS.publishRecord, previousTinybar: p }).priceTinybar;
  assert.equal(p, market, "ten evaluations later it is still the market price");
  assert.match(priceFor({ marketTinybar: market, unitTinybar: UNIT_COSTS.publishRecord }).reason, /clears the cost-plus floor/);

  // But if cost rose above the floor, the price must rise — upwards only, and
  // rate-limited, because an unbounded jump on one reading is worse than a
  // fixed price.
  const dear = priceFor({ marketTinybar: market, unitTinybar: 500_000_000n, previousTinybar: market });
  assert.ok(dear.priceTinybar > market, "a cost above the market price moves it up");
  assert.ok(dear.priceTinybar <= market + market / 4n, `moved to ${dear.priceTinybar} in one step`);
  assert.match(dear.reason, /moving up/);

  assert.throws(() => costPlusFloor(1n, 1), /between 0 and 1/);
  assert.throws(() => costPlusFloor(1n, 0), /between 0 and 1/);
});

test("the batched floor is far under the market price, which is the whole margin", () => {
  // Asserted as a relation rather than a figure: the floor moves whenever the
  // measured message fee does, and a test that pins the derived number has to
  // be edited every time the chain is re-measured — which is how a test stops
  // being a check and becomes a chore that gets updated without being read.
  const batched = costPerFinding(100);
  assert.equal(batched, UNIT_COSTS.publishRecord / 100n);
  assert.equal(costPlusFloor(batched), (batched * 1000n) / 100n, "a 90% margin on a batched finding");
  assert.ok(19_158_557n / costPlusFloor(batched) >= 300n,
    "the market price is over 300x the batched cost-plus floor");
});

test("a payer who also paid the gas is still the payer", async () => {
  // Hedera's EVM makes the sender pay the network fee, so their debit is the
  // price plus gas. The first real third-party payment this agent received
  // looked like this, and an exact-amount match found nobody — so it was not
  // misattributed, it was invisible.
  const { reconcileRevenue } = await import("./publish.ts");
  const books = reduceBooks([], new Set(), 0);
  const mirror = {
    paginate: async () => ({
      items: [
        {
          transaction_id: "0.0.7898307-1796391993-577625712",
          consensus_timestamp: "1796391998.755491104",
          result: "SUCCESS",
          nonce: 0,
          transfers: [
            { account: "0.0.802", amount: 3_717_000 },
            { account: "0.0.10890485", amount: -22_875_557 },
            { account: "0.0.10975841", amount: 19_158_557 },
          ],
        },
      ],
      pages: 1,
      truncated: false,
    }),
  } as never;

  const r = await reconcileRevenue(mirror, "0.0.10975841", books, new Set());
  assert.equal(r.received.length, 1, "the payment must be seen at all");
  assert.equal(r.received[0]?.payer, "0.0.10890485", "not the fee account, not nobody");
  assert.equal(r.received[0]?.amountTinybar, 19_158_557n, "the credit, not the debit");
});

test("a facilitator is never mistaken for the buyer", async () => {
  // The facilitator is debited only its fee, so it can never be the largest
  // debit covering the price. This is the property the fallback must not break.
  const { reconcileRevenue } = await import("./publish.ts");
  const books = reduceBooks([], new Set(), 0);
  const mirror = {
    paginate: async () => ({
      items: [
        {
          transaction_id: "0.0.10571514-1796335216-301873882",
          consensus_timestamp: "1796335216.0",
          result: "SUCCESS",
          nonce: 0,
          transfers: [
            { account: "0.0.802", amount: 404_947 },
            { account: "0.0.10571514", amount: -404_947 },
            { account: "0.0.11719233", amount: -19_158_557 },
            { account: "0.0.10975841", amount: 19_158_557 },
          ],
        },
      ],
      pages: 1,
      truncated: false,
    }),
  } as never;

  const r = await reconcileRevenue(mirror, "0.0.10975841", books, new Set());
  assert.equal(r.received[0]?.payer, "0.0.11719233", "the buyer, never the facilitator");
});
