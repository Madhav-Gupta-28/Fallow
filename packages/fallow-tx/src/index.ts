import {
  AccountAllowanceApproveTransaction, AccountAllowanceDeleteTransaction, AccountId,
  AccountUpdateTransaction, ContractId, ContractUpdateTransaction, Hbar, NftId,
  TokenId, TransferTransaction, TransactionId, type Transaction,
} from "@hiero-ledger/sdk";
import type { RemedySpec } from "@fallow/core";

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
  /** The account fields this update sets. The invariant is that there is one. */
  readonly fieldsTouched: readonly string[];
  readonly transactionId: string;
  readonly memo: string;
};

/** The node account ids a frozen transaction may be submitted to. */
const DEFAULT_NODES = ["0.0.3", "0.0.4", "0.0.5"];

export type EncodeOptions = {
  /** Which finding this fixes, recorded in the transaction memo. */
  readonly findingId: string;
  /** Overridden in tests so encoding is deterministic. */
  readonly transactionId?: TransactionId;
  readonly nodeAccountIds?: readonly string[];
};

/**
 * Encode a remedy as unsigned bytes.
 *
 * The transaction is frozen without a Client, so this function makes no network
 * call. Freezing needs a transaction id and the node accounts it may go to, and
 * both are supplied rather than fetched.
 */
export function encodeRemedy(spec: RemedySpec, opts: EncodeOptions): UnsignedTx {
  const payer = AccountId.fromString(spec.target);
  const memo = `fallow:fix:${opts.findingId}`;
  const nodes = (opts.nodeAccountIds ?? DEFAULT_NODES).map((n) => AccountId.fromString(n));
  const txId = opts.transactionId ?? TransactionId.generate(payer);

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
      tx = new AccountAllowanceDeleteTransaction()
        .deleteAllTokenNftAllowances(new NftId(TokenId.fromString(spec.tokenId), 0), payer);
      fields = [];
      summary = `Revoke ${spec.spender}'s approval for all ${spec.tokenId} on ${spec.target}`;
      break;
    }
  }

  const frozen = tx
    .setTransactionId(txId)
    .setNodeAccountIds([...nodes])
    .setTransactionMemo(memo)
    .freeze();

  return {
    bytes: frozen.toBytes(),
    summary,
    fieldsTouched: fields,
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
  contractId: string, nodeId: number, opts: EncodeOptions,
): UnsignedTx {
  const id = ContractId.fromString(contractId);
  const payer = AccountId.fromString(opts.transactionId ? opts.transactionId.accountId!.toString() : contractId);
  const memo = `fallow:fix:${opts.findingId}`;
  const txId = opts.transactionId ?? TransactionId.generate(payer);
  const frozen = new ContractUpdateTransaction()
    .setContractId(id)
    .setStakedNodeId(nodeId)
    .setTransactionId(txId)
    .setNodeAccountIds((opts.nodeAccountIds ?? DEFAULT_NODES).map((n) => AccountId.fromString(n)))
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
