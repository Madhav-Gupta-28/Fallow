import assert from "node:assert/strict";
import test from "node:test";
import { MirrorClient } from "@fallow/mirror";
import { reconcileCosts } from "./publish.ts";
import { reduceBooks } from "./books.ts";

/**
 * The invariant /books now prints under the words "add it up yourself".
 *
 * The appendix table was shipped with one amount column — each transaction's
 * net movement — and summing it gave 400,910,033 tinybar against a reported
 * spend of 190,910,033. Both figures were right: the 2.1 HBAR difference is
 * money that left the agent's account and landed in another account it has
 * declared as its own, which is moved rather than spent. Inviting the reader
 * to add up a column that cannot reach the total was the fault.
 *
 * So `countedTinybar` exists, and it has to sum to `spentTinybar` exactly.
 * This is the test for that, because an invitation to check arithmetic is a
 * promise, and a promise about arithmetic should be checked by arithmetic.
 */

const AGENT = "0.0.10975841";
const OURS = "0.0.10975892";

function stub(routes: Record<string, unknown>) {
  return async (url: string | URL) => {
    const path = String(url).replace(/^https:\/\/x\/api\/v1/, "");
    const body = routes[path];
    if (body === undefined) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

/** Legs as the mirror node returns them: `amount` a number, agent included. */
const tx = (
  id: string,
  ts: string,
  name: string,
  legs: { account: string; amount: number }[],
) => ({ transaction_id: id, consensus_timestamp: ts, name, nonce: 0, transfers: legs });

const HISTORY = [
  // A fee-only publish: operating cost, no counterparty but the network.
  tx("0.0.10975841-1-1", "1796480471.000000000", "CONSENSUSSUBMITMESSAGE", [
    { account: AGENT, amount: -456_377 },
    { account: "0.0.98", amount: 456_377 },
  ]),
  // A sale: money arrived. Cost reconciliation must not count it.
  tx("0.0.10890485-2-2", "1796470562.000000000", "CRYPTOTRANSFER", [
    { account: "0.0.10890485", amount: -19_158_557 - 3_990_000 },
    { account: AGENT, amount: 19_158_557 },
    { account: "0.0.98", amount: 3_990_000 },
  ]),
  // Funding our OWN buyer: 2.1 HBAR moved, plus a real fee. Only the fee is cost.
  tx("0.0.10975841-3-3", "1796400000.000000000", "CRYPTOTRANSFER", [
    { account: AGENT, amount: -210_000_000 - 50_000 },
    { account: OURS, amount: 210_000_000 },
    { account: "0.0.98", amount: 50_000 },
  ]),
  // Creating the topic: one-off setup.
  tx("0.0.10975841-4-4", "1796300000.000000000", "CONSENSUSCREATETOPIC", [
    { account: AGENT, amount: -1_000_000 },
    { account: "0.0.98", amount: 1_000_000 },
  ]),
];

async function reconcile() {
  const mc = new MirrorClient({
    base: "https://x/api/v1",
    fetchImpl: stub({
      [`/transactions?account.id=${AGENT}&limit=100&order=desc`]: {
        transactions: HISTORY,
        links: { next: null },
      },
    }),
    retries: 0,
  });
  return reconcileCosts(mc, AGENT, reduceBooks([]), 2, new Set([AGENT, OURS]));
}

test("control: the counted column sums to exactly the spend the page reports", async () => {
  const r = await reconcile();
  const summed = r.lines.reduce((a, l) => a + l.countedTinybar, 0n);
  assert.equal(
    summed,
    r.spentTinybar,
    "the appendix invites the reader to add this up, so it has to reach the total",
  );
  assert.equal(summed, r.setupTinybar + r.operatingTinybar, "and to split into the two kinds");
});

test("a column of net movements does NOT reach the total, which is why there are two", async () => {
  const r = await reconcile();
  const netOut = r.lines.reduce((a, l) => (l.netTinybar < 0n ? a - l.netTinybar : a), 0n);
  assert.equal(netOut, 211_506_377n, "net out, including the 2.1 HBAR moved to our own account");
  assert.equal(r.spentTinybar, 1_506_377n, "spend, with that transfer netted out");
  assert.equal(netOut - r.spentTinybar, 210_000_000n, "the difference is exactly what was moved");
});

test("every transaction is listed, including the ones that cost nothing", async () => {
  const r = await reconcile();
  assert.equal(r.lines.length, HISTORY.length, "a row missing is a row nobody can check");
  assert.deepEqual(
    r.lines.map((l) => l.treatedAs),
    ["operating", "in", "operating", "setup"],
    "in the order the chain returned them",
  );
});

test("money that arrived is never counted as cost", async () => {
  const r = await reconcile();
  const arrived = r.lines.find((l) => l.treatedAs === "in");
  assert.ok(arrived);
  assert.equal(arrived.netTinybar, 19_158_557n, "positive: it came in");
  assert.equal(arrived.countedTinybar, 0n, "and contributes nothing to spend");
  assert.equal(arrived.counterparty, "0.0.10890485", "the payer, not the fee account");
  assert.equal(arrived.counterpartyIsSelf, false);
});

test("funding our own account is a fee's worth of cost, not 2.1 HBAR of it", async () => {
  const r = await reconcile();
  const moved = r.lines.find((l) => l.transactionId === "0.0.10975841-3-3");
  assert.ok(moved);
  assert.equal(moved.netTinybar, -210_050_000n, "that much did leave");
  assert.equal(moved.countedTinybar, 50_000n, "and only the fee was spent");
  assert.equal(moved.counterparty, OURS);
  assert.equal(moved.counterpartyIsSelf, true, "so the page can say why it differs");
});

test("the counterparty is the other party, not the network fee account", async () => {
  const r = await reconcile();
  const feeOnly = r.lines.find((l) => l.kind === "CONSENSUSSUBMITMESSAGE");
  assert.equal(feeOnly?.counterparty, null, "0.0.98 is the network, not a counterparty");
  assert.equal(feeOnly?.countedTinybar, 456_377n);
});

test("setup is told apart from operating, since one is paid once ever", async () => {
  const r = await reconcile();
  assert.equal(r.setupTinybar, 1_000_000n);
  assert.equal(r.operatingTinybar, 506_377n);
  assert.equal(r.setupTransactions, 1);
  assert.equal(r.transactions, 3, "the sale is not one of the transactions that cost anything");
});
