import assert from "node:assert/strict";
import test from "node:test";
import {
  memoOf, readInstruction, scheduleWatchTerms, standingExpiries, tinybarFromEnv,
  watchSaleFrom, writeInstruction, DEFAULT_SCAN_TINYBAR, DEFAULT_WATCH_TINYBAR,
  WATCH_TERM_SECONDS,
} from "./sales.ts";

/**
 * The rule that decides whether somebody bought a watch.
 *
 * It leads with the two controls, for the same reason the disclosure tests
 * do: a rule that answered "yes, a watch" to everything would satisfy every
 * other test here while giving away the product, and a rule that answered
 * "no" to everything would pass every negative test while taking money and
 * delivering nothing. Both failures have to be excluded first.
 *
 * The transactions are the shapes Hedera's mirror node actually returns —
 * `amount` as a number, `memo_base64` as base64 or null, the payer as the
 * largest negative leg — because the bug this guards against was a rule that
 * was right about a shape nobody sends.
 */

const AGENT = "0.0.10975841";
const WATCH = 19_158_558n;
const SCAN = 19_158_557n;

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

type Leg = { account: string; amount: number };

function tx(opts: {
  credit: bigint;
  payer?: string;
  memo?: string | null;
  result?: string;
  id?: string;
  at?: string;
  legs?: Leg[];
}) {
  const payer = opts.payer ?? "0.0.10890485";
  const legs: Leg[] =
    opts.legs ??
    [
      { account: "0.0.802", amount: 3_990_000 },
      { account: payer, amount: -(Number(opts.credit) + 3_990_000) },
      { account: AGENT, amount: Number(opts.credit) },
    ];
  return {
    transaction_id: opts.id ?? "0.0.7898307-1796470554-579430379",
    result: opts.result ?? "SUCCESS",
    consensus_timestamp: opts.at ?? "1796470562.466261410",
    memo_base64: opts.memo === undefined ? null : opts.memo === null ? null : b64(opts.memo),
    transfers: legs,
  };
}

test("control: a memo-less payment of exactly the watch price buys a watch on the payer", () => {
  const sale = watchSaleFrom(tx({ credit: WATCH }), AGENT, WATCH);
  assert.ok(sale, "an exact watch payment must buy a watch, or the product is never delivered");
  assert.equal(sale.target, "0.0.10890485", "the payer is the account watched");
  assert.equal(sale.payer, "0.0.10890485");
  assert.equal(sale.boundBy, "amount");
  assert.equal(sale.tinybar, WATCH);
  assert.equal(sale.paidAt, 1796470562);
});

test("control: a reading is not a watch, however it is paid", () => {
  assert.equal(watchSaleFrom(tx({ credit: SCAN }), AGENT, WATCH), null, "the scan price");
  assert.equal(
    watchSaleFrom(tx({ credit: WATCH, memo: "fallow:scan:0.0.8428337" }), AGENT, WATCH),
    null,
    "a memo naming a scan, even at the watch price — the buyer said what they bought",
  );
});

test("a memo names the target, which need not be the payer", () => {
  const sale = watchSaleFrom(tx({ credit: WATCH, memo: "fallow:watch:0.0.8428337" }), AGENT, WATCH);
  assert.ok(sale);
  assert.equal(sale.target, "0.0.8428337");
  assert.equal(sale.payer, "0.0.10890485");
  assert.equal(sale.boundBy, "memo");
});

test("a memo is believed at the watch price or above, since it is explicit", () => {
  const over = watchSaleFrom(
    tx({ credit: WATCH * 3n, memo: "fallow:watch:0.0.8428337" }),
    AGENT,
    WATCH,
  );
  assert.ok(over, "an explicit instruction is not voided by paying too much");
  assert.equal(
    watchSaleFrom(tx({ credit: SCAN, memo: "fallow:watch:0.0.8428337" }), AGENT, WATCH),
    null,
    "but it does not entitle anyone to pay less than the price",
  );
});

test("an overpayment without a memo is not a watch, because it is ambiguous", () => {
  assert.equal(
    watchSaleFrom(tx({ credit: WATCH + 1n }), AGENT, WATCH),
    null,
    "with no memo the amount is the only instruction, so it must be the exact amount",
  );
  assert.equal(watchSaleFrom(tx({ credit: 500_000_000n }), AGENT, WATCH), null, "a seed transfer");
});

test("a memo that nearly matches does not match", () => {
  for (const memo of [
    "please fallow:watch:0.0.8428337",
    "fallow:watch:0.0.8428337:extra",
    "fallow:watch:0.0.8428337\nfallow:watch:0.0.2",
    "FALLOW:WATCH:0.0.8428337",
    "fallow:watch:not-an-id",
    "fallow:watch:",
  ]) {
    const sale = watchSaleFrom(tx({ credit: WATCH, memo }), AGENT, WATCH);
    // Either it is read as the exact-amount case (target = payer) or it is
    // nothing. What it must never be is a watch on an id scraped out of a
    // memo that does not have the agreed shape.
    if (sale) {
      assert.equal(sale.boundBy, "amount", `${JSON.stringify(memo)} must not bind by memo`);
      assert.equal(sale.target, "0.0.10890485");
    }
  }
  // Surrounding whitespace alone is trimmed, and that one does bind.
  const trimmed = watchSaleFrom(tx({ credit: WATCH, memo: "  fallow:watch:0.0.2  " }), AGENT, WATCH);
  assert.equal(trimmed?.boundBy, "memo");
  assert.equal(trimmed?.target, "0.0.2");
});

test("a transaction that did not succeed bought nothing", () => {
  assert.equal(
    watchSaleFrom(tx({ credit: WATCH, result: "INSUFFICIENT_PAYER_BALANCE" }), AGENT, WATCH),
    null,
  );
});

test("a payment that credited the agent nothing bought nothing", () => {
  assert.equal(
    watchSaleFrom(
      tx({ credit: 0n, legs: [{ account: "0.0.10890485", amount: -3_990_000 }, { account: "0.0.802", amount: 3_990_000 }] }),
      AGENT,
      WATCH,
    ),
    null,
  );
});

test("the agent paying itself is not a sale", () => {
  // Hedera nets each account once, so this is the only leg the agent gets.
  const self = watchSaleFrom(
    tx({ credit: -3_990_000n, legs: [{ account: AGENT, amount: -3_990_000 }, { account: "0.0.802", amount: 3_990_000 }] }),
    AGENT,
    WATCH,
  );
  assert.equal(self, null);
});

test("a credit nobody is shown to have paid is not honoured", () => {
  // No negative leg other than the agent's own: there is no account to watch.
  const orphan = watchSaleFrom(
    tx({ credit: WATCH, legs: [{ account: AGENT, amount: Number(WATCH) }] }),
    AGENT,
    WATCH,
  );
  assert.equal(orphan, null, "with no payer there is no target and no attribution");
});

test("the payer is the largest debit, not merely a negative one", () => {
  const sale = watchSaleFrom(
    tx({
      credit: WATCH,
      legs: [
        { account: "0.0.98", amount: 1_000_000 },
        { account: "0.0.800", amount: -40_000 },
        { account: "0.0.10890485", amount: -(Number(WATCH) + 1_000_000) },
        { account: AGENT, amount: Number(WATCH) },
      ],
    }),
    AGENT,
    WATCH,
  );
  assert.equal(sale?.payer, "0.0.10890485", "a fee leg is negative and is not the payer");
});

test("a term is thirty days, stated in seconds so a reader cannot pick a different start", () => {
  assert.equal(WATCH_TERM_SECONDS, 2_592_000);
});

test("a blank price in the environment is not a price of zero", () => {
  // The near-miss this guards: adding FALLOW_WATCH_TINYBAR to the deployment
  // saved it empty twice. `process.env.X ?? fallback` passes an empty string
  // through, and BigInt("") is 0n — a free product and a comparison that
  // always passes, with nothing anywhere reporting a fault.
  const name = "FALLOW_TEST_TINYBAR";
  const cases: [string | undefined, bigint][] = [
    [undefined, WATCH],
    ["", WATCH],
    ["   ", WATCH],
    ["0", WATCH],
    ["-5", WATCH],
    ["19158558", 19_158_558n],
    ["  19158558  ", 19_158_558n],
    ["1.5", WATCH],
    ["1e8", WATCH],
    ["19_158_558", WATCH],
    ["0x123", WATCH],
    ["nineteen million", WATCH],
  ];
  for (const [value, expected] of cases) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    assert.equal(
      tinybarFromEnv(name, WATCH),
      expected,
      `${JSON.stringify(value)} should read as ${expected}`,
    );
  }
  delete process.env[name];
});

test("the two default prices differ, or the amount cannot say which product it is", () => {
  assert.notEqual(
    DEFAULT_SCAN_TINYBAR,
    DEFAULT_WATCH_TINYBAR,
    "identical prices are what made an EVM watch payment indistinguishable from a reading",
  );
  assert.ok(DEFAULT_WATCH_TINYBAR > DEFAULT_SCAN_TINYBAR, "the watch is the dearer of the two");
});

test("the memo written is the memo read, for every product and id shape", () => {
  // These used to be two strings in two files: the transaction was built in
  // the web app and parsed in the agent. An id of the wrong shape produced a
  // memo the anchored parser could not match, so the payment went through and
  // bought nothing, with nothing anywhere reporting a fault.
  for (const product of ["scan", "watch"] as const) {
    for (const target of ["0.0.2", "0.0.8428337", "0.0.10890485", "1.2.3", "0.0.9999999999"]) {
      const memo = writeInstruction(product, target);
      assert.deepEqual(readInstruction(memo), { product, target }, memo);
      assert.ok(Buffer.byteLength(memo, "utf8") <= 100, `${memo} fits a Hedera memo`);
    }
  }
});

test("a memo that cannot be read cannot be written", () => {
  for (const bad of ["", " ", "0.0", "0.0.x", "not-an-id", "0.0.8428337 ", "0x1234",
                     "0.0.-1", "0.0.8428337:extra", "00000000000.0.1"]) {
    assert.throws(() => writeInstruction("watch", bad), /not a Hedera id/, JSON.stringify(bad));
  }
});

test("reading a memo forgives surrounding space and nothing else", () => {
  assert.deepEqual(readInstruction("  fallow:watch:0.0.2  "), { product: "watch", target: "0.0.2" });
  for (const bad of [null, undefined, "", "fallow:watch", "fallow:watch:",
                     "please fallow:watch:0.0.2", "fallow:watch:0.0.2:x",
                     "FALLOW:WATCH:0.0.2", "fallow:lease:0.0.2",
                     "fallow:watch:0.0.2\nfallow:watch:0.0.3"]) {
    assert.equal(readInstruction(bad), null, JSON.stringify(bad));
  }
});

test("a memo read off a mirror-node transaction is decoded, not guessed", () => {
  assert.equal(memoOf({ memo_base64: b64("fallow:watch:0.0.2") }), "fallow:watch:0.0.2");
  assert.equal(memoOf({ memo_base64: b64("  padded  ") }), "padded");
  assert.equal(memoOf({ memo_base64: null }), "");
  assert.equal(memoOf({}), "");
});

const stamped = (r: object) => ({
  sequenceNumber: 1,
  consensusTimestamp: "1796470562.466261410",
  runningHash: "",
  record: r,
}) as never;

const watchRec = (target: string, expires: number) =>
  stamped({ type: "WATCH", ts: "1", target, payer: target, expires: String(expires), txId: "t" });

const sale = (target: string, paidAt: number, txId: string) => ({
  target, payer: target, txId, paidAt, tinybar: WATCH, boundBy: "amount" as const,
});

test("control: a first purchase runs thirty days from the payment", () => {
  const [s] = scheduleWatchTerms([], [sale("0.0.2", 1_000_000, "a")]);
  assert.equal(s?.expires, 1_000_000 + WATCH_TERM_SECONDS);
});

test("a second purchase adds thirty days, it does not reset them", () => {
  // The bug: expires was always paidAt + 30 days and activeWatches keeps the
  // latest, so buying again the next day bought ONE extra day.
  const day = 86_400;
  const standing = watchRec("0.0.2", 1_000_000 + WATCH_TERM_SECONDS);
  const [s] = scheduleWatchTerms([standing], [sale("0.0.2", 1_000_000 + day, "b")]);
  assert.equal(
    s?.expires,
    1_000_000 + WATCH_TERM_SECONDS * 2,
    "two payments must buy sixty days, not thirty-one",
  );
});

test("two unacknowledged purchases in one pass stack on each other", () => {
  const day = 86_400;
  const out = scheduleWatchTerms([], [
    sale("0.0.2", 2_000_000, "b"),
    sale("0.0.2", 1_000_000, "a"),
  ]);
  // Oldest first, whatever order they arrived in.
  assert.deepEqual(out.map((x) => x.txId), ["a", "b"]);
  assert.equal(out[0]?.expires, 1_000_000 + WATCH_TERM_SECONDS);
  assert.equal(out[1]?.expires, 1_000_000 + WATCH_TERM_SECONDS * 2, "not 2,000,000 + 30 days");
  assert.ok(out[1]!.expires > out[0]!.expires + day);
});

test("an expired watch does not hold a new term back", () => {
  const longAgo = watchRec("0.0.2", 500_000);
  const [s] = scheduleWatchTerms([longAgo], [sale("0.0.2", 1_000_000, "a")]);
  assert.equal(
    s?.expires,
    1_000_000 + WATCH_TERM_SECONDS,
    "a lapsed term is behind the payment, so the payment is the start",
  );
});

test("different accounts do not stack on one another", () => {
  const out = scheduleWatchTerms([watchRec("0.0.2", 9_000_000)], [
    sale("0.0.3", 1_000_000, "a"),
  ]);
  assert.equal(out[0]?.expires, 1_000_000 + WATCH_TERM_SECONDS);
});

test("standingExpiries keeps the latest expiry per target and ignores the rest", () => {
  const m = standingExpiries([
    watchRec("0.0.2", 100),
    watchRec("0.0.2", 900),
    watchRec("0.0.2", 500),
    watchRec("0.0.3", 300),
    stamped({ type: "WATCH", ts: "1", target: "0.0.4", payer: "p", expires: "nonsense", txId: "t" }),
    stamped({ type: "BATCH", ts: "1", root: "r", count: 1, algo: "sha384-merkle-v1" }),
  ]);
  assert.equal(m.get("0.0.2"), 900);
  assert.equal(m.get("0.0.3"), 300);
  assert.equal(m.get("0.0.4"), undefined, "an unparseable expiry is not a standing term");
  assert.equal(m.size, 2);
});
