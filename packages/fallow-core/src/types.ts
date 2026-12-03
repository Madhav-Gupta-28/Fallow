/** What a Hedera ID turned out to be. Mirrors @fallow/mirror's Kind. */
export type Kind = "account" | "token" | "nft" | "contract" | "topic";

/**
 * One field, read from one endpoint, with the value it had.
 *
 * Every finding must carry at least one of these. A finding a reader cannot
 * re-check by hand is an opinion, and this product does not ship opinions.
 */
export type Evidence = {
  readonly endpoint: string;
  readonly field: string;
  readonly value: string | number | boolean | null;
};

export type Severity = "costed" | "flagged" | "info";

/**
 * Where a remedy sends a holder's stake, and nothing else.
 *
 * This is declarative data, not encoded bytes. The encoder needs the Hedera
 * SDK, and this package deliberately depends on neither SDK lineage, so the
 * finding logic can never reach a signer. @fallow/tx turns a spec into bytes.
 */
export type RemedySpec =
  | { readonly op: "set-staked-node"; readonly target: string; readonly nodeId: number }
  | { readonly op: "clear-staking"; readonly target: string }
  | { readonly op: "accept-rewards"; readonly target: string }
  | { readonly op: "touch-balance"; readonly target: string; readonly tinybar: 1 }
  | { readonly op: "revoke-crypto-allowance"; readonly target: string; readonly spender: string }
  | { readonly op: "revoke-token-allowance"; readonly target: string; readonly spender: string; readonly tokenId: string }
  | { readonly op: "revoke-nft-allowance"; readonly target: string; readonly spender: string; readonly tokenId: string };

type FindingBase = {
  readonly id: string;
  readonly kind: Kind;
  readonly title: string;
  readonly detail: string;
  readonly evidence: readonly Evidence[];
  readonly readAt: string;
};

/**
 * A finding whose arithmetic is defensible, so it carries a number.
 *
 * `hbarPerYear` is the assertion and `usdPerYear` is a presentation of it at
 * `rateUsed`. Writing the architecture document mixed two HBAR prices and
 * published a figure 5.6% wrong while the HBAR figure was identical in both,
 * which is why the two are separate fields and the rate travels with them.
 */
export type CostedFinding = FindingBase & {
  readonly severity: "costed";
  readonly hbarPerYear: number;
  readonly usdPerYear: number;
  readonly rateUsed: number;
  /** True when the loss happens once rather than every year. */
  readonly oneOff: boolean;
  readonly remedy: RemedySpec;
};

/**
 * A finding that is real but whose cost cannot be defended.
 *
 * It ships anyway, saying "this is wrong and we cannot yet tell you by how
 * much". `whyNotCosted` is required: a flagged finding that cannot explain
 * itself does not compile.
 */
export type FlaggedFinding = FindingBase & {
  readonly severity: "flagged";
  readonly whyNotCosted: string;
  readonly remedy: RemedySpec | null;
};

export type InfoFinding = FindingBase & {
  readonly severity: "info";
  readonly remedy: RemedySpec | null;
};

export type Finding = CostedFinding | FlaggedFinding | InfoFinding;

export const isCosted = (f: Finding): f is CostedFinding => f.severity === "costed";
export const isFlagged = (f: Finding): f is FlaggedFinding => f.severity === "flagged";

// ---------------------------------------------------------------- chain shapes

export type NodeRecord = {
  readonly node_id: number;
  /**
   * The account a transaction is submitted TO for this node.
   *
   * Not the same as `node_id` and not derivable from it: node 0 is account
   * 0.0.3, node 1 is 0.0.4, and node 2 — which no longer exists — was 0.0.5,
   * which is why a hardcoded list of node accounts rots. Read, never assumed.
   */
  readonly node_account_id?: string;
  readonly reward_rate_start: number;
  readonly max_stake: number | string;
  readonly stake_rewarded: number | string;
  readonly decline_reward?: boolean;
  readonly description?: string;
};

export type AccountRecord = {
  readonly account: string;
  readonly balance: { readonly balance: number | string; readonly timestamp?: string };
  readonly staked_node_id: number | null;
  readonly staked_account_id?: string | null;
  readonly decline_reward: boolean;
  readonly pending_reward: number | string;
};

export type RewardRecord = { readonly timestamp: string; readonly amount: number | string };

/** A percentage fee: numerator/denominator of each transfer. */
export type FractionalFee = {
  readonly amount?: { readonly numerator?: number; readonly denominator?: number };
  readonly collector_account_id?: string | null;
  readonly minimum?: number;
  readonly maximum?: number;
};

/** A flat fee, charged in `denominating_token_id`, or in HBAR when that is null. */
export type FixedFee = {
  readonly amount?: number;
  readonly denominating_token_id?: string | null;
  readonly collector_account_id?: string | null;
};

/** An NFT royalty. `fallback_fee` is what a zero-value transfer pays. */
export type RoyaltyFee = {
  readonly amount?: { readonly numerator?: number; readonly denominator?: number };
  readonly collector_account_id?: string | null;
  readonly fallback_fee?: { readonly amount?: number } | null;
};

export type ContractRecord = {
  readonly contract_id?: string;
  readonly admin_key?: unknown;
  readonly evm_address?: string | null;
  readonly deleted?: boolean;
};

export type TopicRecord = {
  readonly topic_id?: string;
  readonly admin_key?: unknown;
  readonly submit_key?: unknown;
  readonly custom_fees?: {
    readonly fixed_fees?: readonly FixedFee[];
  } | null;
};

export type TokenKeys = {
  readonly token_id?: string;
  readonly symbol?: string | null;
  readonly name?: string | null;
  readonly type?: string;
  readonly freeze_key?: unknown;
  readonly wipe_key?: unknown;
  readonly pause_key?: unknown;
  readonly fee_schedule_key?: unknown;
  readonly admin_key?: unknown;
  readonly supply_key?: unknown;
  readonly supply_type?: string;
  readonly total_supply?: string | number;
  readonly custom_fees?: {
    readonly fractional_fees?: readonly FractionalFee[];
    readonly fixed_fees?: readonly FixedFee[];
    readonly royalty_fees?: readonly RoyaltyFee[];
  };
};

/**
 * Everything read from the chain for one scan, plus when it was read.
 *
 * `readAt` is why this package needs no clock: elapsed time is computed from
 * the snapshot, so the same snapshot always produces the same findings.
 */
export type Snapshot = {
  readonly id: string;
  readonly kind: Kind;
  readonly readAt: string;
  readonly network: NetworkSnapshot;
  readonly account?: AccountRecord;
  readonly rewards?: readonly RewardRecord[];
  readonly heldTokens?: readonly TokenKeys[];
  readonly cryptoAllowances?: readonly { readonly spender: string; readonly amount: number | string }[];
  readonly tokenAllowances?: readonly { readonly spender: string; readonly token_id: string; readonly amount: number | string }[];
  readonly nftAllowances?: readonly { readonly spender: string; readonly token_id: string; readonly approved_for_all?: boolean }[];
  /** The scanned entity itself, when the id is a token, an NFT collection, a contract or a topic. */
  readonly token?: TokenKeys;
  readonly contract?: ContractRecord;
  readonly topic?: TopicRecord;
};

export type NetworkSnapshot = {
  readonly nodes: readonly NodeRecord[];
  /** Pages followed. The list paginates at 25 and there are 31 nodes on mainnet. */
  readonly nodePages: number;
  /**
   * Whether a `links.next` remained unfollowed when the page bound was hit.
   *
   * This is the FACT about truncation, and `paginate` already computes it.
   * `rewardCap` used to infer truncation from the node count and page count
   * instead — a proxy that is wrong on any network with fewer than 26 nodes.
   * Testnet has 7 nodes on one page, which is the complete list, and the proxy
   * made it unscannable. See section 16 item 41.
   */
  readonly nodesTruncated: boolean;
  readonly usdPerHbar: number;
  readonly rateTimestamp: string;
};

/** Raised when the node list is short enough that the reward cap is unsafe. */
export class TruncatedNodeList extends Error {
  constructor(count: number, pages: number) {
    super(
      `node list has ${count} nodes over ${pages} page(s); it paginates at 25, ` +
        `so this is truncated and the reward cap derived from it would be wrong`,
    );
    this.name = "TruncatedNodeList";
  }
}

export type Policy = {
  /**
   * Nodes measured to accrue exactly zero. Membership alone is not enough:
   * a finding is only costed if the node is ALSO absent from the live list,
   * so a node returning to the address book stops being costed by itself.
   */
  readonly provablyZeroNodes: ReadonlySet<number>;
  /** Pending rewards lapse at 365 periods; warn before that. */
  readonly pendingLapseAfterDays: number;
  /** Refuse to present USD when the rate is older than this. */
  readonly maxRateAgeSeconds: number;
  /** A holder is never sent to a node their own stake could saturate. */
  readonly headroomMultiple: number;
};

export const DEFAULT_POLICY: Policy = {
  provablyZeroNodes: new Set([2, 8, 23]),
  pendingLapseAfterDays: 300,
  maxRateAgeSeconds: 7200,
  headroomMultiple: 10,
};
