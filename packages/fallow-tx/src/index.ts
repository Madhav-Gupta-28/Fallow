import {
  AccountAllowanceApproveTransaction, AccountId, AccountUpdateTransaction,
  ContractId, ContractUpdateTransaction, Hbar, TokenId, TransferTransaction,
  TransactionId, type Transaction,
} from "@hiero-ledger/sdk";
import type { Kind, RemedySpec } from "@fallow/core";

/**
 * Unsigned transaction bytes, plus what they do in words.
 *
 * Nothing in this package holds a key or signs anything. It turns a declarative
 * RemedySpec from @fallow/core into bytes, and the holder's own wallet signs
 * them. The separation is not a policy: staking fields are settable only by a
 * transaction signed with the account's own key, so Fallow could not take
 * custody if it wanted to.
 */
export type UnsignedTx = {
  readonly bytes: Uint8Array;
  readonly summary: string;
  /**
   * What this transaction changes, as field names.
   *
   * For the three staking remedies it is exactly one account field, and a test
   * asserts that. The allowance and balance remedies change no account field
   * at all — they write an allowance entry or move one tinybar — so the list
   * is empty for them, and the earlier claim that "the invariant is that there
   * is one" was simply untrue of four of the seven operations.
   */
  readonly fieldsTouched: readonly string[];
  readonly transactionId: string;
  readonly memo: string;
};

export type EncodeOptions = {
  /** Which finding this fixes, recorded in the transaction memo. */
  readonly findingId: string;
  /** Overridden in tests so encoding is deterministic. */
  readonly transactionId?: TransactionId;
  /**
   * The node accounts this frozen transaction may be submitted to.
   *
   * **Required, and there is no default on purpose.** This used to default to
   * `["0.0.3", "0.0.4", "0.0.5"]`, and `0.0.5` is not a live node account —
   * it belonged to node 2, the dead node this product exists to find. A wallet
   * that picked it would get INVALID_NODE_ACCOUNT, so one submission in three
   * would have failed for exactly the reason Fallow sells findings about.
   * Pass `submitNodeAccounts(network)` from `@fallow/core`, which reads them
   * from the live address book.
   */
  readonly nodeAccountIds: readonly string[];
};

function nodesOf(opts: EncodeOptions): AccountId[] {
  if (!opts.nodeAccountIds || opts.nodeAccountIds.length === 0) {
    throw new Error(
      "nodeAccountIds is required: pass submitNodeAccounts(network) rather than a constant, " +
      "because node accounts are retired and a stale one fails submission",
    );
  }
  return opts.nodeAccountIds.map((n) => AccountId.fromString(n));
}

/**
 * Encode a remedy as unsigned bytes.
 *
 * The transaction is frozen without a Client, so this function makes no network
 * call. Freezing needs a transaction id and the node accounts it may go to, and
 * both are supplied rather than fetched.
 */
/** A remedy as a transaction nobody has frozen, signed or addressed yet. */
export type BuiltRemedy = {
  readonly tx: Transaction;
  readonly fieldsTouched: readonly string[];
  readonly summary: string;
};

/**
 * Build the transaction a remedy needs, without committing to how it is sent.
 *
 * Split out of `encodeRemedy` because there are now two ways to deliver the
 * same fix and only one of them wants frozen bytes. A Hedera wallet takes the
 * bytes and signs them. A browser wallet cannot — the fix is a native
 * CRYPTOUPDATEACCOUNT and HIP-1522 is not on mainnet — so for that holder the
 * same transaction is wrapped in a ScheduleCreate instead, and they authorise
 * the schedule through the Schedule Service at 0x16b.
 *
 * Both paths read this function. A second switch would be a second definition
 * of what a fix is, and the two would eventually disagree about what somebody
 * signed.
 */
export function buildRemedy(spec: RemedySpec): BuiltRemedy {
  const payer = AccountId.fromString(spec.target);

  let tx: Transaction;
  let fields: string[];
  let summary: string;

  switch (spec.op) {
    case "set-staked-node": {
      // The holder's account, one field: staked_node_id.
      tx = new AccountUpdateTransaction()
        .setAccountId(payer)
        .setStakedNodeId(spec.nodeId);
      fields = ["staked_node_id"];
      summary = `Stake ${spec.target} to node ${spec.nodeId}`;
      break;
    }
    case "clear-staking": {
      // -1 is the documented sentinel that removes a staking election.
      tx = new AccountUpdateTransaction()
        .setAccountId(payer)
        .setStakedNodeId(-1);
      fields = ["staked_node_id"];
      summary = `Remove the staking election on ${spec.target}`;
      break;
    }
    case "accept-rewards": {
      tx = new AccountUpdateTransaction()
        .setAccountId(payer)
        .setDeclineStakingReward(false);
      fields = ["decline_reward"];
      summary = `Stop declining staking rewards on ${spec.target}`;
      break;
    }
    case "touch-balance": {
      // Rewards are paid out when the balance changes, so the smallest possible
      // self-transfer collects pending rewards before they lapse. It moves no
      // value: one tinybar out and one tinybar back to the same account.
      tx = new TransferTransaction()
        .addHbarTransfer(payer, Hbar.fromTinybars(-1))
        .addHbarTransfer(payer, Hbar.fromTinybars(1));
      fields = [];
      summary = `Collect pending rewards on ${spec.target} with a one tinybar self-transfer`;
      break;
    }
    case "revoke-crypto-allowance": {
      tx = new AccountAllowanceApproveTransaction()
        .approveHbarAllowance(payer, AccountId.fromString(spec.spender), Hbar.fromTinybars(0));
      fields = [];
      summary = `Revoke ${spec.spender}'s HBAR allowance on ${spec.target}`;
      break;
    }
    case "revoke-token-allowance": {
      tx = new AccountAllowanceApproveTransaction()
        .approveTokenAllowance(
          TokenId.fromString(spec.tokenId), payer, AccountId.fromString(spec.spender), 0,
        );
      fields = [];
      summary = `Revoke ${spec.spender}'s ${spec.tokenId} allowance on ${spec.target}`;
      break;
    }
    case "revoke-nft-allowance": {
      // `AccountAllowanceDeleteTransaction.deleteAllTokenNftAllowances` was
      // used here and it does NOT revoke approved-for-all. Decoded, it
      // produced a deletion of serial "0" of the token for the owner, with
      // **no spender named anywhere in the bytes** — serial numbers start at
      // 1, so it referred to an NFT that cannot exist, and it left the blanket
      // approval untouched. A holder told "this spender can transfer every
      // NFT you own" would have signed something that did nothing.
      //
      // Revoking approved-for-all is an APPROVE transaction that sets the
      // all-serials flag false for that spender, which is what
      // `deleteTokenNftAllowanceAllSerials` builds.
      tx = new AccountAllowanceApproveTransaction()
        .deleteTokenNftAllowanceAllSerials(
          TokenId.fromString(spec.tokenId), payer, AccountId.fromString(spec.spender),
        );
      fields = [];
      summary = `Revoke ${spec.spender}'s approval for all ${spec.tokenId} on ${spec.target}`;
      break;
    }
  }

  return { tx, fieldsTouched: fields, summary };
}

export function encodeRemedy(spec: RemedySpec, opts: EncodeOptions): UnsignedTx {
  const payer = AccountId.fromString(spec.target);
  const memo = `fallow:fix:${opts.findingId}`;
  const nodes = nodesOf(opts);
  const txId = opts.transactionId ?? TransactionId.generate(payer);

  const { tx, fieldsTouched, summary } = buildRemedy(spec);

  const frozen = tx
    .setTransactionId(txId)
    .setNodeAccountIds([...nodes])
    .setTransactionMemo(memo)
    .freeze();

  return {
    bytes: frozen.toBytes(),
    summary,
    fieldsTouched,
    transactionId: txId.toString(),
    memo,
  };
}

/**
 * Encode the contract variant of a staking fix.
 *
 * A contract holding HBAR has the same defect and ContractUpdate is the other
 * transaction that can set these fields. Kept separate because the entity type
 * differs, not the logic.
 */
export function encodeContractRemedy(
  contractId: string, nodeId: number, opts: EncodeOptions & { readonly payer?: string },
): UnsignedTx {
  const id = ContractId.fromString(contractId);
  const memo = `fallow:fix:${opts.findingId}`;
  // A ContractUpdate must be signed by the contract's ADMIN key, so the fee
  // payer is the admin's account and not the contract. The previous version
  // derived the payer from the transaction id when one was given and otherwise
  // used the contract itself, via a non-null assertion that could throw; the
  // payer is now stated, defaulting to the contract only because that is the
  // one id we always have.
  const payerId = AccountId.fromString(opts.payer ?? contractId);
  const txId = opts.transactionId ?? TransactionId.generate(payerId);
  const frozen = new ContractUpdateTransaction()
    .setContractId(id)
    .setStakedNodeId(nodeId)
    .setTransactionId(txId)
    .setNodeAccountIds(nodesOf(opts))
    .setTransactionMemo(memo)
    .freeze();
  return {
    bytes: frozen.toBytes(),
    summary: `Stake contract ${contractId} to node ${nodeId}`,
    fieldsTouched: ["staked_node_id"],
    transactionId: txId.toString(),
    memo,
  };
}

/**
 * Encode a remedy for an entity of a known kind.
 *
 * The single entry point callers should use. Two separate encoders and no
 * dispatcher is how a contract ends up with an `AccountUpdate`: the choice
 * lives at the call site, where it is easy to forget, and the finding's `kind`
 * field was itself wrong until recently. Choosing here means one place can be
 * right.
 */
export function encodeFor(
  spec: RemedySpec, kind: Kind, opts: EncodeOptions & { readonly payer?: string },
): UnsignedTx {
  if (kind === "contract") {
    if (spec.op !== "set-staked-node") {
      throw new Error(
        `a contract remedy must be set-staked-node, got ${spec.op}; ` +
        "ContractUpdate cannot write allowances or move HBAR",
      );
    }
    return encodeContractRemedy(spec.target, spec.nodeId, opts);
  }
  if (kind !== "account") {
    throw new Error(`there is no remedy transaction for a ${kind}; its findings are disclosure only`);
  }
  return encodeRemedy(spec, opts);
}
