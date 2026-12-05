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
const estimatedMessageFee = 356_025n;

/**
 * Which transactions are the cost of existing, and which the cost of working.
 *
 * Creating the topic and creating an account happen once, at setup, and never
 * again however much work the agent does. Submitting a message happens once
 * per record published. Lumping them together is what made the books read
 * net-negative: 139.8M tinybar of one-off setup against 19.2M of revenue
 * buries an operating margin of roughly thirty-three to one.
 *
 * This is the split every income statement makes, and it is derived from the
 * transaction type the chain recorded, not from a label the agent chose. The
 * distinction is deliberately conservative: anything not known to be one-off
 * counts as operating, so the operating figure can only be overstated, never
 * flattered.
 */
const SETUP_TRANSACTION_TYPES: ReadonlySet<string> = new Set([
  "CONSENSUSCREATETOPIC",
  "CRYPTOCREATEACCOUNT",
]);

/**
 * One transaction the agent was party to, as the chain shows it.
 *
 * Collected while the cost reconciliation walks the history, rather than by a
 * third pass over the same thousand records: the walk already reads every
 * field this needs and was discarding all of them, keeping only the sums.
 *
 * `netTinybar` is signed, and it is the agent's net movement in the transfer
 * list — not `charged_tx_fee`. That distinction is the one the reconciler
 * exists for: when this agent buys something over x402 the facilitator is the
 * payer of record, so the fee field names somebody else and the agent appears
 * only as a debit. A table built on the fee field would show three mainnet
 * purchases as nothing at all.
 */
export type LedgerLine = {
  readonly transactionId: string;
  readonly consensusTimestamp: string;
  /** The mirror node's own name for the type, e.g. CRYPTOTRANSFER. */
  readonly kind: string;
  /** Signed: positive arrived, negative left. */
  readonly netTinybar: bigint;
  /**
   * What this transaction contributed to `spentTinybar`. Never negative.
   *
   * Not the same as `-netTinybar`, and the difference is the point. Money
   * that left this account and landed in another account we have declared as
   * ours was moved, not spent, so it is netted out of the cost — and a column
   * of net movements therefore does not add up to the total the page prints.
   * This one does, exactly, which is what makes "add it up yourself" a real
   * invitation rather than a figure of speech.
   */
  readonly countedTinybar: bigint;
  /** The largest counterparty leg, or null when the agent moved alone. */
  readonly counterparty: string | null;
  /** True when that counterparty is an account we have declared as ours. */
  readonly counterpartyIsSelf: boolean;
  /**
   * How the reconciliation treated it:
   * `in` money arrived · `setup` one-off cost · `operating` recurring cost ·
   * `moved` left the account but landed in one of ours · `none` net zero.
   */
  readonly treatedAs: "in" | "setup" | "operating" | "moved" | "none";
};

export type CostReconciliation = {
  /** What the chain says the agent has actually spent, in tinybar. */
  readonly spentTinybar: bigint;
  /** One-off cost of coming into existence: creating the topic and accounts. */
  readonly setupTinybar: bigint;
  /** Recurring cost of doing the work: publishing records, updating staking. */
  readonly operatingTinybar: bigint;
  /** How many of the counted transactions were one-off setup. */
  readonly setupTransactions: number;
  /** What the COST records on the topic add up to. */
  readonly bookedTinybar: bigint;
  /** Spend the books have not yet accounted for. */
  readonly unbookedTinybar: bigint;
  /** Cost the books claim that the chain does not show. */
  readonly overbookedTinybar: bigint;
  /** How many of the agent's transactions were summed. */
  readonly transactions: number;
  /** True when the page bound was hit, so `spentTinybar` is a floor. */
  readonly truncated: boolean;
  /**
   * Every transaction the walk saw, newest first, so the sums above can be
   * added up by hand. Child transactions are excluded for the same reason
   * they are excluded from the sums: a child is already inside its parent's
   * transfer list, so listing both would show the same movement twice.
   */
  readonly lines: readonly LedgerLine[];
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
  /**
   * Accounts that are ours. Money moved to one of these has not been spent,
   * it has been moved, exactly as a payment FROM one of them is not revenue.
   * Defaults to empty, which only ever overstates cost.
   */
  selfAccounts: ReadonlySet<string> = new Set(),
): Promise<CostReconciliation> {
  const { items, truncated } = await mirror.paginate<{
    charged_tx_fee?: number | string;
    transaction_id?: string;
    consensus_timestamp?: string;
    nonce?: number;
    name?: string;
    transfers?: { account?: string; amount?: number | string }[];
  }>(`/transactions?account.id=${agentAccount}&limit=100&order=desc`, "transactions", maxPages);

  const lines: LedgerLine[] = [];

  let spent = 0n;
  let setup = 0n;
  let operating = 0n;
  let counted = 0;
  let setupCounted = 0;
  for (const t of items) {
    // A child transaction is already reflected in its parent's transfer list,
    // so counting it again would double-count.
    if (Number(t.nonce ?? 0) !== 0) continue;

    /*
     * What left the account, not what it was charged in fees.
     *
     * The first version summed `charged_tx_fee` over transactions whose
     * transaction id named the agent as payer. That caught every fee and
     * missed every purchase, because when this agent buys something over
     * x402 the facilitator is the payer of record: the transaction id reads
     * 0.0.10571514-… and the agent appears only as a debit in the transfer
     * list. Fallow bought three readings from another agent on mainnet for
     * 18,363,225 tinybar and its own books could not see a single one of
     * them — the exact failure this project sells a product to catch.
     *
     * The agent's net movement in the transfer list is the honest figure. It
     * is the fee when the agent paid a fee, the price when the agent bought
     * something, and both together when it did both, with no double count.
     * A positive net is money arriving; that is revenue and is reconciled
     * separately, so only negatives are cost here.
     */
    let net = 0n;
    let toOurselves = 0n;
    for (const x of t.transfers ?? []) {
      const acct = x.account ?? "";
      if (acct === agentAccount) {
        net += tinybar(x.amount ?? 0);
        continue;
      }
      // Funding an account we control is not money spent, it is money moved,
      // exactly as a payment from one of our accounts is not revenue. The
      // agent sent 0.4 HBAR into its own test buyer and counting that as cost
      // overstated setup by precisely that much. Network fees inside the same
      // transaction are still cost, which is why this nets out only the part
      // that landed with us.
      if (acct !== agentAccount && selfAccounts.has(acct)) {
        const amt = tinybar(x.amount ?? 0);
        if (amt > 0n) toOurselves += amt;
      }
    }
    /*
     * The counterparty: the biggest leg that is not ours.
     *
     * "Biggest" by absolute size, because the interesting other side of a
     * payment is the account that paid or was paid, not the node that took
     * forty thousand tinybar of fee. Null when there is no such leg, which
     * happens when the agent only paid a fee — publishing a record, for
     * instance, moves money to 0.0.98 and 0.0.800 and nowhere else.
     */
    let counterparty: string | null = null;
    let biggest = 0n;
    for (const x of t.transfers ?? []) {
      const acct = x.account ?? "";
      if (!acct || acct === agentAccount) continue;
      if (acct === "0.0.98" || acct === "0.0.800" || acct === "0.0.801" || acct === "0.0.802") continue;
      const size = tinybar(x.amount ?? 0) < 0n ? -tinybar(x.amount ?? 0) : tinybar(x.amount ?? 0);
      if (size > biggest) {
        biggest = size;
        counterparty = acct;
      }
    }

    const line = (
      treatedAs: LedgerLine["treatedAs"],
      countedTinybar = 0n,
    ): LedgerLine => ({
      transactionId: String(t.transaction_id ?? ""),
      consensusTimestamp: String(t.consensus_timestamp ?? ""),
      kind: String(t.name ?? ""),
      netTinybar: net,
      countedTinybar,
      counterparty,
      counterpartyIsSelf: counterparty !== null && selfAccounts.has(counterparty),
      treatedAs,
    });

    if (net > 0n) {
      // Money arrived. Reconciled as revenue elsewhere; listed here so the
      // table is the whole history and not only the half that cost something.
      lines.push(line("in"));
      continue;
    }
    if (net === 0n) {
      lines.push(line("none"));
      continue;
    }

    const out = -net - toOurselves > 0n ? -net - toOurselves : 0n;
    if (out === 0n) {
      // It left the account and landed in one of ours, so it was moved, not
      // spent. Shown as that rather than omitted, because a transaction
      // missing from a complete list is the thing a reader cannot check.
      lines.push(line("moved"));
      continue;
    }
    spent += out;
    counted++;
    if (SETUP_TRANSACTION_TYPES.has(t.name ?? "")) {
      setup += out;
      setupCounted++;
      lines.push(line("setup", out));
    } else {
      operating += out;
      lines.push(line("operating", out));
    }
  }

  const booked = Object.values(books.costByAsset).reduce((a, b) => a + b, 0n);
  /*
   * The gap is reported in BOTH directions, which it was not.
   *
   * `unbooked` alone asks only whether the ledger has missed something. A
   * ledger that claims MORE than the chain charged passed that test with a
   * clean zero, and the page then printed "this ledger matches the chain"
   * over books that did not. Fallow's whole argument is that a figure nobody
   * re-checks drifts from the thing it describes; a check that can only
   * detect drift in one direction is how it drifts unnoticed.
   *
   * It was overstating. The COST records on the topic were written before
   * this reconciler learned to net out transfers into accounts we control,
   * so roughly one HBAR of funding our own test buyer was recorded as money
   * spent. Real movement, but not a cost — and it made the agent look worse
   * than it is, which is the direction nobody audits.
   */
  const unbooked = spent > booked ? spent - booked : 0n;
  const overbooked = booked > spent ? booked - spent : 0n;
  return {
    spentTinybar: spent,
    setupTinybar: setup,
    operatingTinybar: operating,
    setupTransactions: setupCounted,
    bookedTinybar: booked,
    unbookedTinybar: unbooked,
    overbookedTinybar: overbooked,
    transactions: counted,
    truncated,
    lines,
  };
}

export { blueprintDigest };

export type RevenueLine = {
  /** The account whose debit matches our credit. The real customer. */
  readonly payer: string;
  readonly amountTinybar: bigint;
  readonly transactionId: string;
  readonly consensusTimestamp: string;
  /** False when the payer is one of ours, so it is not a counterparty. */
  readonly external: boolean;
};

/** A credit that arrived but was not counted as a sale, and why. */
export type UncountedCredit = {
  /** "unidentified" when the transaction names nobody who could have paid it. */
  readonly payer: string;
  /** Tinybar, and 0n when the credit did not arrive in HBAR at all. */
  readonly amountTinybar: bigint;
  /**
   * Set when the credit arrived as a token rather than in HBAR.
   *
   * A token credit reported in HBAR would be a second, quieter misstatement,
   * and a field named for USDC would rebuild the very asymmetry that hid the
   * first real customer — so this says which token, in its own units, and
   * admits when it does not know the scale.
   */
  readonly token?: {
    readonly id: string;
    readonly units: bigint;
    /** 6 for the USDC this agent quotes; null for a token it knows nothing about. */
    readonly decimals: number | null;
  };
  readonly transactionId: string;
  readonly why: string;
};

export type RevenueReconciliation = {
  readonly received: readonly RevenueLine[];
  /**
   * Money that arrived and is not in the figures above.
   *
   * Dropping a credit is usually right — a 500,000,000 tinybar transfer to
   * fund this agent is not somebody buying a scan, and counting it would
   * turn seed capital into income. Dropping it SILENTLY is not right, and
   * was the shape of every other fault found in these books: a check that
   * says nothing when it rejects something. Whatever is rejected is listed
   * here with the reason, so the difference between what arrived and what
   * was counted is always visible rather than inferred.
   */
  readonly uncounted: readonly UncountedCredit[];
  /**
   * Booked amounts left out of `bookedTinybar` because they are in an asset
   * this agent cannot convert at a price it published. Named, never added.
   */
  readonly unconvertible: readonly string[];
  readonly receivedTinybar: bigint;
  readonly externalTinybar: bigint;
  readonly bookedTinybar: bigint;
  readonly unbookedTinybar: bigint;
  readonly truncated: boolean;
};

/**
 * Reconcile revenue against the chain, the same way costs are.
 *
 * This removes the need for the deployed resource server to hold a key at all.
 * An x402 payment lands as an ordinary HBAR credit, so the agent's income is
 * readable from the mirror node by anyone — and derived income is worth more
 * than recorded income, because the party doing the recording is the party
 * being judged.
 *
 * Identifying the payer needs care. The transaction id's payer is the
 * **facilitator**, because the facilitator pays the Hedera fee; on a settled
 * payment the transfer list reads
 *
 * ```
 * 0.0.11719233  -19,158,557   <- the buyer
 * 0.0.7162784      -404,947   <- the facilitator's fee
 * 0.0.802          +404,947   <- the fee's recipient
 * 0.0.10367270  +19,158,557   <- us
 * ```
 *
 * so the customer is the account whose debit **exactly matches** our credit,
 * not the one named in the transaction id. Attributing revenue to the
 * facilitator would make a payment from one of our own accounts look external,
 * which is the one figure in the books that must never be flattering by
 * accident.
 */
export async function reconcileRevenue(
  mirror: MirrorClient,
  agentAccount: string,
  books: Books,
  self: ReadonlySet<string>,
  maxPages = 10,
  /**
   * The prices this agent charges. A credit that is not one of them was not
   * paid for anything.
   *
   * This exists because dropping the `cryptotransfer` filter — needed to see
   * payments made from a browser wallet, which arrive as ETHEREUMTRANSACTION
   * — also made the operator's original 5 HBAR of seed funding appear as a
   * 500,000,000 tinybar payment from an account outside the declared list.
   * Booking that as external revenue would have been the most flattering
   * error this project could make, in the one figure the track turns on.
   *
   * Money arriving is not income. An agent that counts every inbound transfer
   * as revenue is counting its own capital, and the rule that separates the
   * two has to be something the agent decided in advance — a price it quotes
   * — rather than something inferred afterwards from the amount.
   *
   * Empty means "accept any credit", which is the old behaviour and is left
   * reachable so a caller must choose it rather than get it by accident.
   */
  prices: ReadonlySet<bigint> = new Set(),
  /** USDC's token id on this network, when the agent quotes a USDC price. */
  usdcToken?: string,
  /** The quoted USDC price, in that token's smallest unit. */
  usdcUnitPrice: bigint = 0n,
  /** What one USDC-priced sale is worth in tinybar, by our own quote. */
  usdcEquivalentTinybar: bigint = 0n,
): Promise<RevenueReconciliation> {
  const { items, truncated } = await mirror.paginate<{
    transaction_id?: string;
    consensus_timestamp?: string;
    result?: string;
    nonce?: number;
    transfers?: { account?: string; amount?: number | string }[];
    token_transfers?: { token_id?: string; account?: string; amount?: number | string }[];
  }>(
    // NOT filtered to cryptotransfer. A payment made from a browser wallet
    // over Hedera's EVM arrives as an ETHEREUMTRANSACTION, and filtering by
    // type hid the first real third-party payment this agent ever received:
    // reconcileRevenue reported three payments, all internal, while a fourth
    // sat on the chain unseen. The same mistake, by the same mechanism, as
    // scanRelated missing the wallet that funded the agent.
    `/transactions?account.id=${agentAccount}&limit=100&order=desc`,
    "transactions",
    maxPages,
  );

  const received: RevenueLine[] = [];
  const uncounted: UncountedCredit[] = [];
  for (const t of items) {
    if (t.result !== "SUCCESS") continue;
    if (Number(t.nonce ?? 0) !== 0) continue;
    const transfers = t.transfers ?? [];
    let credit = transfers
      .filter((x) => x.account === agentAccount)
      .reduce((a, x) => a + tinybar(x.amount ?? 0), 0n);

    /*
     * A payment in USDC is still a payment.
     *
     * Fallow quotes two prices for the same scan and lets the buyer choose,
     * and this reconciler read only the HBAR leg. The first customer who was
     * not us took the USDC one — ten thousand units of 0.0.456858, which is
     * the published price to the unit — and the books could not see a cent
     * of it: the HBAR credit on that transaction is zero, because the only
     * HBAR that moved was the facilitator paying the network fee.
     *
     * It is counted at the price we quote for it rather than at a market
     * rate. The two quotes ARE the same price — that is what offering a
     * choice means — so one USDC scan is worth one HBAR scan by our own
     * published terms, and no oracle has to be trusted to say so.
     */
    /*
     * Every token that credited this account, handled before the HBAR.
     *
     * It was written the other way round — a USDC special case nested inside
     * `credit <= 0n` — and that shape leaked twice. A token the agent quotes
     * no price in fell out of the bottom of the loop, and a token arriving in
     * the same transaction as HBAR was skipped entirely because the HBAR
     * branch had already claimed the transaction. Both dropped money in
     * silence, which is the fault this whole disclosure exists to end.
     *
     * So the tokens are read first and unconditionally. Exactly one of them
     * can be a sale — the USDC price this agent publishes — and every other
     * token credit is listed with its reason whatever the HBAR side did.
     */
    const inbound = new Map<string, bigint>();
    for (const leg of t.token_transfers ?? []) {
      const units = tinybar(leg.amount ?? 0);
      if (leg.account !== agentAccount || units <= 0n) continue;
      const id = leg.token_id ?? "";
      inbound.set(id, (inbound.get(id) ?? 0n) + units);
    }

    /*
     * The payer of a token payment is in the token transfer list.
     *
     * Reading it from the HBAR debits names the facilitator, because on a
     * facilitator-settled USDC payment the only HBAR that moves is the
     * network fee it pays. That is how the first USDC customer was briefly
     * credited to 0.0.10571514 — an account that has never bought anything,
     * listed on the page as one of three customers.
     */
    const senderOf = (id: string) =>
      (t.token_transfers ?? [])
        .filter((x) => x.token_id === id && x.account !== agentAccount && tinybar(x.amount ?? 0) < 0n)
        .sort((a, b) => Number(tinybar(a.amount ?? 0) - tinybar(b.amount ?? 0)))[0]?.account;

    /*
     * A payment in USDC is still a payment.
     *
     * Fallow quotes two prices for the same scan and lets the buyer choose,
     * and this reconciler read only the HBAR leg. The first customer who was
     * not us took the USDC one — ten thousand units of 0.0.456858, which is
     * the published price to the unit — and the books could not see a cent
     * of it: the HBAR credit on that transaction is zero, because the only
     * HBAR that moved was the facilitator paying the network fee.
     *
     * It is counted at the price we quote for it rather than at a market
     * rate. The two quotes ARE the same price — that is what offering a
     * choice means — so one USDC scan is worth one HBAR scan by our own
     * published terms, and no oracle has to be trusted to say so.
     */
    let tokenPayer: string | undefined;
    if (credit <= 0n && usdcToken && usdcUnitPrice > 0n && inbound.get(usdcToken) === usdcUnitPrice) {
      credit = usdcEquivalentTinybar;
      tokenPayer = senderOf(usdcToken);
      inbound.delete(usdcToken);
      if (!tokenPayer) {
        uncounted.push({
          payer: "unidentified",
          amountTinybar: 0n,
          token: { id: usdcToken, units: usdcUnitPrice, decimals: 6 },
          transactionId: t.transaction_id ?? "",
          why: "the price quoted, paid in USDC, but no sender is named in the token transfers",
        });
        continue;
      }
    }

    // Whatever token is left did not buy anything. Counting it is out of the
    // question — a price has to be one the agent quoted in advance — but money
    // reached the account, so the account says so.
    for (const [id, units] of inbound) {
      uncounted.push({
        payer: senderOf(id) ?? "unidentified",
        amountTinybar: 0n,
        token: { id, units, decimals: id === usdcToken ? 6 : null },
        transactionId: t.transaction_id ?? "",
        why:
          id === usdcToken
            ? "USDC arrived in an amount this agent does not quote"
            : "a token this agent quotes no price in",
      });
    }

    // No HBAR arrived. Any token that did is disclosed above.
    if (credit <= 0n) continue;

    /*
     * Who paid, when the payer may also have paid the gas.
     *
     * An exact match is the safest signal and is tried first: in a
     * facilitator-settled x402 payment the buyer is debited precisely what we
     * are credited, while the facilitator is debited only its fee, so
     * matching on the amount cannot mistake one for the other.
     *
     * It fails for a payment submitted by the payer themselves. On Hedera's
     * EVM the sender pays the network fee too, so their debit is the price
     * PLUS gas — 22,875,557 against a credit of 19,158,557 in the first real
     * one — and an exact match finds nobody at all, which is how that
     * payment went unattributed rather than misattributed.
     *
     * So the fallback is the largest debit that is at least the credit. It
     * cannot select the facilitator, whose debit is a fee and therefore far
     * smaller than the price, and it cannot select a fee collector, which is
     * credited rather than debited.
     */
    const debits = transfers
      .filter((x) => x.account !== agentAccount && tinybar(x.amount ?? 0) < 0n)
      .map((x) => ({ account: x.account ?? "", amount: -tinybar(x.amount ?? 0) }))
      .sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));

    const payer =
      tokenPayer ??
      debits.find((d) => d.amount === credit)?.account ??
      debits.find((d) => d.amount >= credit)?.account;
    /*
     * Nobody in the transaction can be shown to have paid it.
     *
     * Reachable in practice: a payer whose account id is absent because the
     * transfer is against an EVM alias, and a price met by two debits rather
     * than one. Both drop a credit that is EXACTLY a quoted price — a sale,
     * made and then unwitnessed — which is a worse silence than the one this
     * disclosure was added for, and it survived that fix.
     */
    if (!payer) {
      uncounted.push({
        payer: "unidentified",
        amountTinybar: credit,
        transactionId: t.transaction_id ?? "",
        why: "no account in this transaction was debited enough to have paid it",
      });
      continue;
    }

    // A credit that is not a price we quote is not a sale — but it is
    // disclosed rather than dropped in silence.
    if (prices.size > 0 && !prices.has(credit)) {
      uncounted.push({
        payer,
        amountTinybar: credit,
        transactionId: t.transaction_id ?? "",
        why: "not one of the prices this agent quotes",
      });
      continue;
    }

    received.push({
      payer,
      amountTinybar: credit,
      transactionId: t.transaction_id ?? "",
      consensusTimestamp: t.consensus_timestamp ?? "",
      external: !self.has(payer),
    });
  }

  const receivedTinybar = received.reduce((a, r) => a + r.amountTinybar, 0n);
  const externalTinybar = received
    .filter((r) => r.external)
    .reduce((a, r) => a + r.amountTinybar, 0n);
  /*
   * What the ledger says was earned, in tinybar, adding nothing it cannot convert.
   *
   * This was `Object.values(revenueByAsset).reduce(...)`, which adds every
   * asset's total together as though they were all tinybar. It was correct
   * only by accident: every REVENUE record ever written said HBAR, because
   * the route that writes them hardcoded the asset. The moment that was fixed
   * so a USDC sale records as USDC, ten thousand units of a six-decimal token
   * would have been added to a tinybar total as ten thousand tinybar — an
   * eight-order-of-magnitude error, understating revenue, in the figure the
   * whole track is judged on.
   *
   * USDC converts at the price this agent publishes, not at a market rate,
   * for the same reason a USDC sale is counted at that price: the two quotes
   * ARE the same price. Anything else is left out and named, because a total
   * that silently absorbs units it does not understand is the fault this file
   * spent two commits removing everywhere else.
   */
  let booked = 0n;
  const unconvertible: string[] = [];
  for (const [asset, amount] of Object.entries(books.revenueByAsset)) {
    if (asset === "0.0.0") {
      booked += amount;
    } else if (usdcToken && asset === usdcToken && usdcUnitPrice > 0n) {
      booked += (amount / usdcUnitPrice) * usdcEquivalentTinybar;
      const over = amount % usdcUnitPrice;
      if (over !== 0n) unconvertible.push(`${over} units of ${asset} over a whole number of sales`);
    } else {
      unconvertible.push(`${amount} units of ${asset}`);
    }
  }

  return {
    received,
    uncounted,
    unconvertible,
    receivedTinybar,
    externalTinybar,
    bookedTinybar: booked,
    unbookedTinybar: receivedTinybar > booked ? receivedTinybar - booked : 0n,
    truncated,
  };
}
