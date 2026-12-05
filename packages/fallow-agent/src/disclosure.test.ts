import { test } from "node:test";
import assert from "node:assert/strict";
import { reduceBooks } from "./books.ts";
import { reconcileRevenue } from "./publish.ts";

/*
 * Money that arrives and is not counted has to be visible.
 *
 * Every fault ever found in these books had one shape: a check that rejected
 * something and said nothing. The first fix disclosed one rejection — a credit
 * that is not a price we quote — and these tests were written to find out
 * whether that was the only one. It was not. Four more paths dropped a credit
 * in silence, two of them dropping a payment of EXACTLY the quoted price,
 * which is a sale made and then unwitnessed.
 *
 * So the invariant is not "the rejection we thought of is disclosed". It is:
 * a credit this account received is either counted as a sale or listed with a
 * reason, and never neither. One case per way out of that loop.
 */

const AGENT = "0.0.10975841";
const USDC = "0.0.456858";
const PRICE = 19_158_557n;
const PRICES = new Set([PRICE]);
const USDC_UNIT_PRICE = 10_000n;

const mirrorOf = (items: unknown[]) =>
  ({ paginate: async () => ({ items, pages: 1, truncated: false }) }) as never;

const emptyBooks = () => reduceBooks([], new Set(), 0);

const reconcile = (items: unknown[]) =>
  reconcileRevenue(
    mirrorOf(items), AGENT, emptyBooks(), new Set(), 10, PRICES,
    USDC, USDC_UNIT_PRICE, PRICE,
  );

/** Counted or disclosed — the thing that must hold for every credit. */
const accountedFor = (r: { received: readonly unknown[]; uncounted: readonly unknown[] }) =>
  r.received.length + r.uncounted.length;

test("a sale at the quoted price is counted, not merely disclosed", async () => {
  // The control. Without it, disclosing everything would pass every test
  // below while destroying the revenue figure the whole track turns on.
  const r = await reconcile([{
    transaction_id: "0.0.10890485-1796391993-577625712",
    consensus_timestamp: "1796391998.755491104", result: "SUCCESS", nonce: 0,
    transfers: [
      { account: "0.0.802", amount: 3_717_000 },
      { account: "0.0.10890485", amount: -22_875_557 },
      { account: AGENT, amount: 19_158_557 },
    ],
  }]);
  assert.equal(r.received.length, 1, "a real sale must still be a sale");
  assert.equal(r.uncounted.length, 0, "and must not also be reported as uncounted");
  assert.equal(r.receivedTinybar, PRICE);
});

test("an HBAR overpayment is disclosed, not dropped", async () => {
  const r = await reconcile([{
    transaction_id: "tx-over", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [
      { account: "0.0.802", amount: 100_000 },
      { account: "0.0.55555", amount: -25_000_000 },
      { account: AGENT, amount: 24_900_000 },
    ],
  }]);
  assert.equal(r.received.length, 0, "it bought nothing at a price we quote");
  assert.equal(r.uncounted.length, 1);
  assert.equal(r.uncounted[0]?.payer, "0.0.55555");
  assert.equal(r.receivedTinybar, 0n, "and it does not inflate revenue");
});

test("an HBAR underpayment is disclosed, not dropped", async () => {
  const r = await reconcile([{
    transaction_id: "tx-under", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [
      { account: "0.0.802", amount: 100_000 },
      { account: "0.0.55555", amount: -5_100_000 },
      { account: AGENT, amount: 5_000_000 },
    ],
  }]);
  assert.equal(r.uncounted.length, 1);
  assert.equal(r.receivedTinybar, 0n);
});

test("USDC in an amount we do not quote is disclosed", async () => {
  // The HBAR side of this was disclosed and the USDC side was not. On a
  // facilitator-settled token payment the HBAR credit is zero, so an
  // overpayment in USDC left no trace at all — not in revenue, not in the
  // disclosure, nowhere.
  const r = await reconcile([{
    transaction_id: "tx-usdc-wrong", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [
      { account: "0.0.802", amount: 404_947 },
      { account: "0.0.10571514", amount: -404_947 },
    ],
    token_transfers: [
      { token_id: USDC, account: "0.0.66666", amount: -25_000 },
      { token_id: USDC, account: AGENT, amount: 25_000 },
    ],
  }]);
  assert.equal(r.uncounted.length, 1);
  assert.equal(r.uncounted[0]?.payer, "0.0.66666", "read from the token transfers, not the HBAR ones");
  assert.equal(r.uncounted[0]?.token?.units, 25_000n, "shown in the asset it arrived in");
  assert.equal(r.uncounted[0]?.token?.id, USDC);
  assert.equal(r.uncounted[0]?.amountTinybar, 0n, "no HBAR moved, so no HBAR is claimed");
});

test("a USDC sale whose sender is not named is disclosed, not vanished", async () => {
  const r = await reconcile([{
    transaction_id: "tx-usdc-nosender", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [{ account: "0.0.10571514", amount: -404_947 }],
    token_transfers: [{ token_id: USDC, account: AGENT, amount: 10_000 }],
  }]);
  assert.equal(accountedFor(r), 1, "the quoted price arrived; it cannot simply disappear");
  assert.equal(r.uncounted[0]?.payer, "unidentified", "say so rather than guess");
});

test("the exact price met by two debits rather than one is disclosed", async () => {
  // No single debit covers the credit, so the payer fallback finds nobody.
  const r = await reconcile([{
    transaction_id: "tx-split", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [
      { account: "0.0.77777", amount: -9_579_279 },
      { account: "0.0.77778", amount: -9_579_278 },
      { account: AGENT, amount: 19_158_557 },
    ],
  }]);
  assert.equal(accountedFor(r), 1);
  assert.equal(r.uncounted[0]?.amountTinybar, PRICE);
});

test("a payer with no account id, as an EVM alias has, is disclosed", async () => {
  // Hedera's mirror node omits `account` on a transfer against an alias that
  // has no account id yet. `x.account ?? ""` then made the payer falsy and the
  // whole sale left the books without a word.
  const r = await reconcile([{
    transaction_id: "tx-alias", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [
      { account: "0.0.802", amount: 100_000 },
      { amount: -19_258_557 },
      { account: AGENT, amount: 19_158_557 },
    ],
  }]);
  assert.equal(accountedFor(r), 1);
  assert.equal(r.uncounted[0]?.payer, "unidentified");
});

test("a credit in a token this agent quotes no price in is disclosed", async () => {
  // The commit written to end silent drops did not end them: the token path
  // was special-cased to USDC, so every other token fell out of the bottom of
  // the loop in silence — the same shape as the bug it was fixing.
  const r = await reconcile([{
    transaction_id: "tx-other-token", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [{ account: "0.0.10571514", amount: -404_947 }],
    token_transfers: [
      { token_id: "0.0.731861", account: "0.0.99999", amount: -50_000_000 },
      { token_id: "0.0.731861", account: AGENT, amount: 50_000_000 },
    ],
  }]);
  assert.equal(accountedFor(r), 1, "money arrived; the books cannot be mute about it");
  assert.equal(r.received.length, 0, "and it is certainly not revenue");
  assert.equal(r.uncounted[0]?.payer, "0.0.99999");
  assert.equal(r.uncounted[0]?.token?.id, "0.0.731861");
  assert.equal(r.uncounted[0]?.token?.decimals, null, "it does not pretend to know the scale");
  assert.equal(r.uncounted[0]?.amountTinybar, 0n, "no HBAR moved, so no HBAR is claimed");
});

test("a token arriving alongside the HBAR price is still disclosed", async () => {
  // The old shape nested the token logic inside `credit <= 0n`, so a
  // transaction that paid the price in HBAR and also sent a token had the
  // token skipped: the HBAR branch had already claimed the transaction. The
  // sale must be counted AND the token must be listed — not one or the other.
  const r = await reconcile([{
    transaction_id: "tx-both", consensus_timestamp: "1.0", result: "SUCCESS", nonce: 0,
    transfers: [
      { account: "0.0.802", amount: 100_000 },
      { account: "0.0.10890485", amount: -19_258_557 },
      { account: AGENT, amount: 19_158_557 },
    ],
    token_transfers: [
      { token_id: "0.0.731861", account: "0.0.10890485", amount: -7_000_000 },
      { token_id: "0.0.731861", account: AGENT, amount: 7_000_000 },
    ],
  }]);
  assert.equal(r.received.length, 1, "the HBAR sale is a sale");
  assert.equal(r.receivedTinybar, PRICE, "and is counted once, at the price");
  assert.equal(r.uncounted.length, 1, "the token alongside it is not swallowed");
  assert.equal(r.uncounted[0]?.token?.id, "0.0.731861");
});

test("booked revenue converts USDC at our own price and names what it cannot", async () => {
  // `Object.values(revenueByAsset).reduce(...)` added every asset together as
  // though all of it were tinybar. It was right only because every REVENUE
  // record said HBAR — and the commit that made a USDC sale record as USDC
  // would have turned 10,000 units of a six-decimal token into 10,000
  // tinybar: eight orders of magnitude out, understating revenue, in the one
  // figure this track is judged on.
  const rec = (asset: string, amount: string, seq: number) => ({
    sequenceNumber: seq,
    consensusTimestamp: `179639200${seq}.0`,
    record: {
      type: "REVENUE" as const,
      ts: `179639200${seq}`,
      payer: "0.0.10890485",
      amountTinybar: amount,
      asset,
      what: "paid scan",
    },
  });
  const books = reduceBooks(
    [rec("0.0.0", String(PRICE), 1), rec(USDC, "20000", 2), rec("0.0.731861", "5000", 3)],
    new Set(),
    0,
  );
  const out = await reconcileRevenue(
    mirrorOf([]), AGENT, books, new Set(), 10, PRICES, USDC, USDC_UNIT_PRICE, PRICE,
  );
  // One HBAR sale, plus two USDC sales' worth at the price we publish.
  assert.equal(out.bookedTinybar, PRICE + PRICE * 2n, "USDC converts at our own quote");
  assert.deepEqual(out.unconvertible, ["5000 units of 0.0.731861"], "and the rest is named, not added");
});
