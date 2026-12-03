import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AccountId, AccountUpdateTransaction, ContractUpdateTransaction, PrivateKey,
  Timestamp, Transaction, TransactionId, TransferTransaction,
} from "@hiero-ledger/sdk";
import { encodeContractRemedy, encodeRemedy } from "./index.ts";

// A fixed transaction id, so encoding is deterministic and the bytes of a
// given remedy are the same on every run.
const FIXED = TransactionId.withValidStart(
  AccountId.fromString("0.0.8428337"), new Timestamp(1796300000, 0),
);
const opts = { findingId: "dead-node-zero", transactionId: FIXED };

/** Every account field an AccountUpdateTransaction is able to set. */
const ALL_ACCOUNT_FIELDS = [
  "key", "receiverSignatureRequired", "proxyAccountId", "autoRenewPeriod",
  "expirationTime", "accountMemo", "maxAutomaticTokenAssociations", "aliasKey",
  "stakedAccountId", "stakedNodeId", "declineStakingRewards",
] as const;

test("a staking fix decodes to an account update that sets exactly one field", () => {
  const u = encodeRemedy({ op: "set-staked-node", target: "0.0.8428337", nodeId: 49 }, opts);
  const tx = Transaction.fromBytes(u.bytes);

  assert.ok(tx instanceof AccountUpdateTransaction, "must decode as an account update");
  assert.equal(tx.accountId?.toString(), "0.0.8428337", "and it updates the holder's own account");

  // The invariant: of every field this transaction type could change, exactly
  // one is set. A wallet shows the holder a single changed value, which is
  // what makes it reasonable to ask a stranger to sign it.
  const set = ALL_ACCOUNT_FIELDS.filter(
    (f) => (tx as unknown as Record<string, unknown>)[f] !== null,
  );
  assert.deepEqual(set, ["stakedNodeId"], `expected only stakedNodeId, got ${set.join(", ")}`);
  assert.equal(tx.stakedNodeId?.toNumber?.() ?? Number(tx.stakedNodeId), 49);
  assert.deepEqual(u.fieldsTouched, ["staked_node_id"]);
});

test("the bytes carry no signature, and signing them is visibly different", () => {
  // getSignatures() nests node id, then transaction id, then public key, so
  // counting its top level reports three entries on a transaction nobody
  // signed. Byte length is the honest discriminator.
  const u = encodeRemedy({ op: "set-staked-node", target: "0.0.8428337", nodeId: 49 }, opts);

  const roundTripped = Transaction.fromBytes(u.bytes).toBytes().length;
  const signed = Transaction.fromBytes(u.bytes)
    .sign(PrivateKey.fromStringECDSA(
      "0x1234567890123456789012345678901234567890123456789012345678901234",
    ));

  return Promise.resolve(signed).then((s) => {
    assert.ok(
      s.toBytes().length > roundTripped + 100,
      `signing must add real bytes: ${roundTripped} -> ${s.toBytes().length}`,
    );
  });
});

test("every remedy a costed finding can produce encodes without a key", () => {
  const specs = [
    { op: "set-staked-node", target: "0.0.8428337", nodeId: 49 },
    { op: "clear-staking", target: "0.0.8428337" },
    { op: "accept-rewards", target: "0.0.8428337" },
    { op: "touch-balance", target: "0.0.8428337", tinybar: 1 },
    { op: "revoke-crypto-allowance", target: "0.0.8428337", spender: "0.0.1234" },
    { op: "revoke-token-allowance", target: "0.0.8428337", spender: "0.0.1234", tokenId: "0.0.456858" },
    { op: "revoke-nft-allowance", target: "0.0.8428337", spender: "0.0.1234", tokenId: "0.0.10972921" },
  ] as const;

  for (const spec of specs) {
    const u = encodeRemedy(spec, opts);
    assert.ok(u.bytes.length > 0, `${spec.op}: produced no bytes`);
    assert.ok(u.summary.length > 10, `${spec.op}: needs a human summary`);
    assert.equal(u.memo, "fallow:fix:dead-node-zero");
    assert.doesNotThrow(() => Transaction.fromBytes(u.bytes), `${spec.op}: bytes must decode`);
  }
});

test("clearing a staking election uses the documented sentinel", () => {
  const u = encodeRemedy({ op: "clear-staking", target: "0.0.8428337" }, opts);
  const tx = Transaction.fromBytes(u.bytes) as AccountUpdateTransaction;
  const n = tx.stakedNodeId?.toNumber?.() ?? Number(tx.stakedNodeId);
  assert.equal(n, -1, "-1 removes the election; it is not a node id");
});

test("accepting rewards really does set decline_reward to false on the wire", () => {
  // The SDK's own getter cannot be trusted here. Decoding a transaction that
  // sets decline_reward to false reports `declineStakingRewards === null`,
  // identical to a transaction that never set the field. Believing the getter
  // would mean concluding this remedy is a no-op and that a holder pays a fee
  // for nothing. The bytes say otherwise, so the bytes are the assertion.
  const base = () =>
    new AccountUpdateTransaction()
      .setAccountId(AccountId.fromString("0.0.8428337"))
      .setTransactionId(FIXED)
      .setNodeAccountIds([AccountId.fromString("0.0.3")]);

  const nothingSet = base().freeze().toBytes();
  const setFalse = base().setDeclineStakingReward(false).freeze().toBytes();
  const setTrue = base().setDeclineStakingReward(true).freeze().toBytes();

  assert.notDeepEqual(setFalse, nothingSet, "false must reach the wire, or the fix does nothing");
  assert.notDeepEqual(setFalse, setTrue, "false must not be encoded as true");
  assert.ok(setFalse.length > nothingSet.length, "the field is present, not omitted as a default");

  // And the getter's misreport, asserted so that a future reader who "fixes"
  // this test learns why it is written this way.
  assert.equal(Transaction.fromBytes(setTrue).declineStakingRewards, true);
  assert.equal(
    Transaction.fromBytes(setFalse).declineStakingRewards, null,
    "the SDK getter reports null for an encoded false; this is the SDK, not us",
  );

  // The remedy itself encodes the same thing.
  const u = encodeRemedy({ op: "accept-rewards", target: "0.0.8428337" }, opts);
  assert.deepEqual(u.fieldsTouched, ["decline_reward"]);
  const tx = Transaction.fromBytes(u.bytes) as AccountUpdateTransaction;
  const otherFields = ALL_ACCOUNT_FIELDS
    .filter((f) => f !== "declineStakingRewards")
    .filter((f) => (tx as unknown as Record<string, unknown>)[f] !== null);
  assert.deepEqual(otherFields, [], "and it touches no other account field");
});

test("collecting lapsing rewards moves no value at all", () => {
  // Rewards pay out when the balance changes, so the cheapest collection is a
  // self-transfer. It must net to zero: one tinybar out, one tinybar back.
  const u = encodeRemedy({ op: "touch-balance", target: "0.0.8428337", tinybar: 1 }, opts);
  const tx = Transaction.fromBytes(u.bytes);
  assert.ok(tx instanceof TransferTransaction);

  let net = 0n;
  for (const [, amount] of tx.hbarTransfers) net += BigInt(amount.toTinybars().toString());
  assert.equal(net, 0n, "a collection transaction must not move money");
  assert.equal(tx.hbarTransfers.size, 1, "and only the holder's own account is involved");
});

test("a contract gets the contract update, not the account update", () => {
  const u = encodeContractRemedy("0.0.3964804", 49, opts);
  const tx = Transaction.fromBytes(u.bytes);
  assert.ok(tx instanceof ContractUpdateTransaction, "contracts need ContractUpdate");
  assert.equal(tx.contractId?.toString(), "0.0.3964804");
  assert.deepEqual(u.fieldsTouched, ["staked_node_id"]);
});

test("encoding the same remedy twice produces identical bytes", () => {
  const a = encodeRemedy({ op: "set-staked-node", target: "0.0.8428337", nodeId: 49 }, opts);
  const b = encodeRemedy({ op: "set-staked-node", target: "0.0.8428337", nodeId: 49 }, opts);
  assert.deepEqual(a.bytes, b.bytes, "a fixed transaction id makes encoding reproducible");

  const c = encodeRemedy({ op: "set-staked-node", target: "0.0.8428337", nodeId: 5 }, opts);
  assert.notDeepEqual(a.bytes, c.bytes, "a different node must produce different bytes");
});

test("the memo names the finding, so a holder can tell what they are signing for", () => {
  const u = encodeRemedy(
    { op: "set-staked-node", target: "0.0.8428337", nodeId: 49 },
    { findingId: "unstaked", transactionId: FIXED },
  );
  assert.equal(u.memo, "fallow:fix:unstaked");
  assert.equal(Transaction.fromBytes(u.bytes).transactionMemo, "fallow:fix:unstaked");
});

test("a malformed target is rejected rather than encoded", () => {
  for (const bad of ["", "nonsense", "0.0", "0x1234"]) {
    assert.throws(
      () => encodeRemedy({ op: "set-staked-node", target: bad, nodeId: 49 }, opts),
      `should refuse to encode for target ${JSON.stringify(bad)}`,
    );
  }
});
