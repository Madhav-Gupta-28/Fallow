import type { MirrorClient } from "@fallow/mirror";
import { tinybar } from "@fallow/core";
import { blueprintDigest, encodeRecord, type Record_ } from "./records.ts";
import { merkleRoot } from "./merkle.ts";
import {
  decideSpend, DEFAULT_SPEND_POLICY, type SpendDecision, type SpendPolicy,
} from "./policy.ts";
import type { AgentSigner, MessagePublished } from "./signer.ts";
import type { Books } from "./books.ts";

/**
 * Writing to the topic, with the spend policy in front of it.
 *
 * Two problems are solved here that are easy to get wrong.
 *
 * **Booking a cost costs a message.** A `COST` record is itself a
 * `CONSENSUSSUBMITMESSAGE` with its own fee, so booking every fee as it is
 * incurred never terminates. Costs are therefore booked in aggregate, and the
 * amount to book is not accumulated in memory — it is **derived from the
 * chain**: the agent's real spend is the sum of `charged_tx_fee` on every
 * transaction it paid for, and the books should converge on that. Anything
 * unbooked is a disclosed gap rather than a silent one, and the figure
 * survives a serverless process that keeps no state between requests.
 *
 * **The free scan is what can bankrupt it.** Every publish goes through
 * `decideSpend`, so an unpaid scan stops being recorded before a paid one
 * does, and below the floor nothing is written at all.
 */

export type PublishOutcome =
  | { readonly published: false; readonly decision: SpendDecision }
  | { readonly published: true; readonly decision: SpendDecision; readonly result: MessagePublished };

export type PublisherOptions = {
  readonly signer: AgentSigner;
  readonly topicId: string;
  readonly mirror: MirrorClient;
  readonly policy?: SpendPolicy;
};

export class Publisher {
  readonly #signer: AgentSigner;
  readonly #topicId: string;
  readonly #mirror: MirrorClient;
  readonly #policy: SpendPolicy;

  constructor(opts: PublisherOptions) {
    this.#signer = opts.signer;
    this.#topicId = opts.topicId;
    this.#mirror = opts.mirror;
    this.#policy = opts.policy ?? DEFAULT_SPEND_POLICY;
  }

  get topicId(): string {
    return this.#topicId;
  }

  /** The agent's balance, from the mirror node. The signer does not read. */
  async balanceTinybar(): Promise<bigint> {
    const id = this.#signer.accountId.toString();
    const a = await this.#mirror.get<{ balance?: { balance: number | string } }>(
      `/accounts/${id}?limit=1`,
    );
    const raw = a?.balance?.balance;
    if (raw === undefined || raw === null) throw new Error(`no balance for ${id}`);
    return tinybar(raw);
  }

  /**
   * Publish one record if the policy allows it.
   *
   * `paid` says whether somebody paid for the work this record describes. It
   * is the only input that distinguishes a scan worth recording when money is
   * short from one that is not.
   */
  async publish(record: Record_, opts: { readonly paid: boolean }): Promise<PublishOutcome> {
    const line = encodeRecord(record);
    const balance = await this.balanceTinybar();
    const decision = decideSpend(balance, estimatedMessageFee, opts.paid, this.#policy);
    if (!decision.allowed) return { published: false, decision };
    const result = await this.#signer.submitMessage(this.#topicId, line);
    return { published: true, decision, result };
  }

  /**
   * Commit to many findings with one message.
   *
   * The digests are the SHA-384 of each canonical blueprint, which is the same
   * value a `FINDING` carries as `tx_hash`, so a batch and a single finding
   * commit to the identical thing.
   */
  async publishBatch(
    digests: readonly string[],
    opts: { readonly paid: boolean },
  ): Promise<PublishOutcome & { readonly root?: string }> {
    if (digests.length === 0) throw new Error("a batch must contain at least one finding");
    const root = merkleRoot(digests);
    const record: Record_ = {
      type: "BATCH",
      ts: String(Math.floor(Date.now() / 1000)),
      root,
      count: digests.length,
      algo: "sha384-merkle-v1",
    };
    const out = await this.publish(record, opts);
    return out.published ? { ...out, root } : { ...out, root };
  }

  /**
   * Publish a solvency decision, so the agent's restraint is auditable.
   *
   * Published only when the stance changes, because a POLICY record per scan
   * would cost more than the restraint saves.
   */
  async publishStance(decision: SpendDecision): Promise<PublishOutcome> {
    return this.publish(
      {
        type: "POLICY",
        ts: String(Math.floor(Date.now() / 1000)),
        stance: decision.stance,
        balanceTinybar: decision.balanceTinybar.toString(),
        reason: decision.reason.slice(0, 700),
      },
      // A stance change is always worth one message: it is the evidence for
      // the qualification, and it happens at most a handful of times.
      { paid: true },
    );
  }
}

/**
 * What to assume a message will cost, before it is sent.
 *
 * The policy has to decide before the fee is known, so this is the measured
 * mainnet median. The real fee is read from the record afterwards and is what
 * the books use, so this estimate only ever gates the decision — it never
 * becomes a number Fallow reports.
 */
const estimatedMessageFee = 572_667n;

export type CostReconciliation = {
  /** What the chain says the agent has actually spent, in tinybar. */
  readonly spentTinybar: bigint;
  /** What the COST records on the topic add up to. */
  readonly bookedTinybar: bigint;
  /** Spend the books have not yet accounted for. */
  readonly unbookedTinybar: bigint;
  /** How many of the agent's transactions were summed. */
  readonly transactions: number;
  /** True when the page bound was hit, so `spentTinybar` is a floor. */
  readonly truncated: boolean;
};

/**
 * Reconcile the books against the agent's real on-chain spend.
 *
 * This is the check neither of the two rival agents can offer, because both
 * book costs from their own bookkeeping: the number in their ledger is the
 * number they wrote down. Here the denominator comes from the chain — every
 * transaction the agent paid for, with the fee the network charged — so the
 * books can be shown to match it, or the gap can be named.
 *
 * `spentTinybar` is a floor when `truncated` is true, because an unbounded
 * follow of a transaction history is how a reconciliation becomes a crawl.
 */
export async function reconcileCosts(
  mirror: MirrorClient,
  agentAccount: string,
  books: Books,
  maxPages = 10,
): Promise<CostReconciliation> {
  const { items, truncated } = await mirror.paginate<{
    charged_tx_fee?: number | string;
    transaction_id?: string;
    nonce?: number;
  }>(`/transactions?account.id=${agentAccount}&limit=100&order=desc`, "transactions", maxPages);

  let spent = 0n;
  let counted = 0;
  for (const t of items) {
    // Only transactions the agent PAID for. A transfer it merely received
    // appears here too, and its fee was somebody else's. The payer is the
    // prefix of the transaction id.
    const payer = (t.transaction_id ?? "").split("-")[0];
    if (payer !== agentAccount) continue;
    // A child transaction's fee was paid by its parent, which this already
    // counts, so counting it again would double-count.
    if (Number(t.nonce ?? 0) !== 0) continue;
    if (t.charged_tx_fee === undefined || t.charged_tx_fee === null) continue;
    spent += tinybar(t.charged_tx_fee);
    counted++;
  }

  const booked = Object.values(books.costByAsset).reduce((a, b) => a + b, 0n);
  const unbooked = spent > booked ? spent - booked : 0n;
  return {
    spentTinybar: spent,
    bookedTinybar: booked,
    unbookedTinybar: unbooked,
    transactions: counted,
    truncated,
  };
}

export { blueprintDigest };
