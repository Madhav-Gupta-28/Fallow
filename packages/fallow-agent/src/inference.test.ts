import { test } from "node:test";
import assert from "node:assert/strict";
import { inventedNumbers, permittedNumbers } from "./inference.ts";

// Fallow's figures are arithmetic over mirror-node fields and that is the
// only reason to believe them. Buying prose from a language model puts that
// at risk in exactly one way: the model states a number the chain never
// produced. These tests are the guard against it.

const EVIDENCE = [
  "staked_node_id = 2",
  "balance = 17177968.45 HBAR",
  "annual loss 311052.632255 HBAR",
  "usdPerYear 15290.2",
  "pending_reward 1374230720",
];

test("every figure in the evidence is permitted, however it is written", () => {
  const ok = permittedNumbers(EVIDENCE);
  // The same number reaches the prose with separators the evidence did not
  // have, so the comparison has to be on value, not on spelling.
  for (const written of ["17177968.45", "17,177,968.45", "311052.632255", "15290.2", "1374230720"]) {
    assert.deepEqual(
      inventedNumbers(`the account holds ${written} of it`, ok),
      [],
      `${written} appears in the evidence and must be allowed`,
    );
  }
  // Trailing zeros are the same number too.
  assert.deepEqual(inventedNumbers("15290.20 dollars", ok), []);
});

test("a figure the chain never produced is caught", () => {
  const ok = permittedNumbers(EVIDENCE);
  const bad = inventedNumbers(
    "This account is losing 311052.632255 HBAR a year and holds 999999 HBAR besides.",
    ok,
  );
  assert.deepEqual(bad, ["999999"], "the invented balance must be the one that is flagged");
});

test("small counts are not treated as claims about money", () => {
  // "two of your three findings" is prose, not a figure. Flagging it would
  // make the guard fire constantly and train whoever reads it to ignore it,
  // which is how a safety check stops being one.
  const ok = permittedNumbers(EVIDENCE);
  assert.deepEqual(inventedNumbers("3 findings, the first of which is worst", ok), []);
});

test("the guard reads the evidence, not the prose it is checking", () => {
  // A model that invents a figure and repeats it must not be able to argue
  // itself into legitimacy by consistency.
  const ok = permittedNumbers(["staked_node_id = 2"]);
  const bad = inventedNumbers("you are losing 50000 HBAR, yes 50000 HBAR", ok);
  assert.deepEqual(bad, ["50000"], "repeated once in the report, not once per mention");
});

test("an empty evidence set permits no figure at all", () => {
  assert.deepEqual(inventedNumbers("you are losing 12345 HBAR", permittedNumbers([])), ["12345"]);
});
