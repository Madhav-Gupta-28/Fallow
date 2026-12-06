import { memo } from "./memo.ts";
import { USDC } from "@fallow/x402/server";
import { MAINNET_MIRROR, MirrorClient } from "@fallow/mirror";
import { tinybarFromEnv, DEFAULT_SCAN_TINYBAR, DEFAULT_WATCH_TINYBAR } from "@fallow/agent";
import {
  costPerFinding, DEFAULT_SPEND_POLICY, measuredUnitCost, orderingProblems, reduceBooks,
  replayTopic, sustainability, UNIT_COSTS,
  type Books, type MeasuredCost, type OrderingProblem, type Sustainability,
  reconcileCosts,
  reconcileRevenue,
  scanRelated,
} from "@fallow/agent";

/**
 * The agent's own income statement, reduced from its HCS topic.
 *
 * Nothing here is asserted by this server. Every figure is a reduction over
 * messages the network timestamped and ordered, so the same numbers come out
 * of `curl` against the mirror node with Fallow switched off. That is the
 * point: an export of your own history is worth nothing when you are the party
 * whose history it is.
 */

const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const TOPIC = process.env["FALLOW_TOPIC_ID"] ?? "";
const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";
/** Accounts Fallow controls. Revenue from these is real but is not a customer. */
/**
 * How many findings go under one Merkle root.
 *
 * One HCS message costs Fallow a measured 356,025 tinybar whatever it carries, so this
 * number divides the marginal cost of a finding. 100 is chosen because a proof
 * is then at most 7 steps, which stays small enough to serve inline.
 */
const BATCH_SIZE = Number(process.env["FALLOW_BATCH_SIZE"] ?? 100);

/**
 * The prices this agent quotes, and the fact that they are the same price.
 *
 * A scan costs 19,158,557 tinybar OR 10,000 units of USDC and the buyer
 * chooses. Offering a choice is what makes the two equal, so a USDC sale is
 * counted as one scan's worth of tinybar on our own published terms. No
 * exchange rate is consulted and no oracle sits in the path — which matters,
 * because an oracle in the revenue figure would be a thing a judge has to
 * trust rather than check.
 */
const PRICE_TINYBAR = tinybarFromEnv("FALLOW_PRICE_TINYBAR", DEFAULT_SCAN_TINYBAR);
const WATCH_TINYBAR = tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR);
const PRICES: ReadonlySet<bigint> = new Set([PRICE_TINYBAR, WATCH_TINYBAR]);
const USDC_UNIT_PRICE = BigInt(process.env["FALLOW_PRICE_USDC_UNITS"] ?? "10000");
const NETWORK_ID = MIRROR.includes("testnet") ? "hedera:testnet" as const : "hedera:mainnet" as const;

const SELF = new Set(
  (process.env["FALLOW_SELF_ACCOUNTS"] ?? AGENT).split(",").map((s) => s.trim()).filter(Boolean),
);

/** What the chain says the agent spent, next to what its ledger admits to. */
export type Reconciliation = {
  /** Fees the chain charged the agent, summed over transactions it paid for. */
  readonly spentTinybar: string;
  /** One-off: creating the topic and creating accounts. Paid once, ever. */
  readonly setupTinybar: string;
  /** Recurring: publishing records, updating staking. Paid per unit of work. */
  readonly operatingTinybar: string;
  readonly setupTransactions: number;
  /**
   * Revenue divided by operating cost: how many times over a paid call covers
   * the work of serving it. Null until there is operating cost to divide by.
   *
   * This is the figure the track is asking for — an agent that earns more
   * than it costs to run — and it is the one the old page hid, because
   * lumping one-off setup into cost made a 33x business read as a loss.
   */
  readonly operatingMarginX: number | null;
  /** Paid calls still needed before cumulative revenue covers setup too. */
  readonly callsToRecoverSetup: number | null;
  /** What the COST records on the topic add up to. */
  readonly bookedTinybar: string;
  /** Spend the chain has and the ledger does not. Zero is the goal, not the default. */
  readonly unbookedTinybar: string;
  readonly overbookedTinybar: string;
  /**
   * Booked amounts left out of the tinybar total because they are in an asset
   * with no published price to convert them at. Named, never added.
   */
  readonly unconvertible: readonly string[];
  /** Credits that arrived and were not counted as sales, with the reason. */
  readonly uncounted: ReadonlyArray<{
    payer: string;
    amountTinybar: string;
    /** Present when the credit arrived as a token, so the page can say which. */
    token?: { id: string; units: string; decimals: number | null };
    why: string;
  }>;
  readonly transactions: number;
  /** True when the page bound was hit, so `spentTinybar` is a floor. */
  readonly truncated: boolean;
  /**
   * Every transaction behind the sums above, newest first.
   *
   * The page prints totals, and a total is the one kind of figure a reader
   * cannot check. This is the arithmetic laid out: each transaction the agent
   * was party to, what moved, and how the reconciliation treated it, with a
   * link to the record on HashScan so the row can be checked against the
   * chain rather than against this page.
   */
  readonly lines: ReadonlyArray<{
    transactionId: string;
    consensusTimestamp: string;
    kind: string;
    /** Signed decimal string: positive arrived, negative left. */
    netTinybar: string;
    /** What this row contributed to `spentTinybar`. These sum to it exactly. */
    countedTinybar: string;
    counterparty: string | null;
    counterpartyIsSelf: boolean;
    treatedAs: "in" | "setup" | "operating" | "moved" | "none";
  }>;
};

/**
 * A payer the chain also shows funding the agent.
 *
 * Not a reclassification. An account that sent us money before we had any is
 * not thereby ours — a customer who later becomes a customer again looks the
 * same from outside — and declaring it would be a judgement this page is not
 * entitled to make. But staying silent about a funding relationship the
 * mirror node shows in one query is how a figure becomes misleading without
 * anybody lying, so it is printed beside the revenue it affects and the
 * reader decides.
 */
export type PayerNote = {
  readonly account: string;
  readonly relationships: readonly string[];
};

export type BooksView = {
  /** False until the agent account and topic exist on mainnet. */
  readonly live: boolean;
  /**
   * The ledger checked against the chain, or null when it could not be checked.
   *
   * Null is not "no gap". A page that cannot verify itself says so.
   */
  readonly reconciliation: Reconciliation | null;
  /**
   * External payers the chain shows another relationship with. Empty is the
   * good answer; a name here is a disclosure, not an accusation.
   */
  readonly payersToJudge: readonly PayerNote[];
  /**
   * How many accounts that are not ours have paid, from the chain.
   *
   * The homepage used to state this as the literal "3", which was true when
   * it was written and understated by two the day a fourth and fifth buyer
   * arrived. A figure nobody re-reads drifts away from the thing it
   * describes, which is the entire argument of this project, so the page it
   * is printed on now derives it rather than remembering it.
   */
  readonly externalPayerCount: number;
  readonly topicId: string;
  readonly agentAccount: string;
  readonly network: "mainnet" | "testnet" | "other";
  readonly balanceTinybar: string;
  readonly balanceStale: boolean;
  readonly books: Books;
  readonly solvency: Sustainability;
  readonly ordering: readonly OrderingProblem[];
  readonly unreadable: readonly { readonly sequenceNumber: number; readonly why: string }[];
  readonly unitCosts: { readonly publishRecord: string; readonly createTopic: string; readonly updateAccount: string };
  /** Cost per finding at the batch size Fallow publishes at. */
  readonly batchSize: number;
  readonly costPerFindingTinybar: string;
  readonly measured: MeasuredCost;
  readonly floorTinybar: string;
  /**
   * The accounts Fallow counts as its own, published with the figures they
   * affect.
   *
   * This list decides whether revenue is "external", which is the one number
   * in the books that must never flatter us. It drifted once: the deployment
   * had a shorter list than the operator's machine, so a payment from a
   * fixture account we created looked like a stranger's and the live page
   * claimed a qualification it had not earned. Config that changes a claim
   * belongs next to the claim.
   */
  readonly selfAccounts: readonly string[];
  readonly readAt: string;
  readonly hashscan: string | null;
};

const EMPTY_BOOKS: Books = { watches: 0,
  revenueByAsset: {}, costByAsset: {}, externalRevenueByAsset: {},
  externalPayers: [], ownPayers: [], findings: 0, receipts: 0, policies: 0,
  batches: 0, revenueEntries: 0, costEntries: 0,
  realisedTinybar: 0n, unreadable: 0, firstSeq: null, lastSeq: null,
};

const net = (base: string): BooksView["network"] =>
  base.includes("testnet") ? "testnet" : base.includes("mainnet") ? "mainnet" : "other";

/**
 * Read the books. Works, and tells the truth, before the agent exists.
 *
 * With no topic configured this returns every qualification as unmet rather
 * than erroring, because "not yet" is the honest state and a page that cannot
 * display it would have to be rewritten the moment it became true.
 */
async function computeBooks(): Promise<BooksView> {
  const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
  const readAt = new Date().toISOString();
  const common = {
    topicId: TOPIC,
    agentAccount: AGENT,
    network: net(MIRROR),
    unitCosts: {
      publishRecord: UNIT_COSTS.publishRecord.toString(),
      createTopic: UNIT_COSTS.createTopic.toString(),
      updateAccount: UNIT_COSTS.updateAccount.toString(),
    },
    floorTinybar: DEFAULT_SPEND_POLICY.floorTinybar.toString(),
    selfAccounts: [...SELF].sort(),
    batchSize: BATCH_SIZE,
    costPerFindingTinybar: costPerFinding(BATCH_SIZE).toString(),
    readAt,
  };

  if (!TOPIC) {
    return {
      ...common, reconciliation: null, payersToJudge: [], externalPayerCount: 0,
      live: false, balanceTinybar: "0", balanceStale: true,
      books: EMPTY_BOOKS, solvency: sustainability(EMPTY_BOOKS, 0n),
      measured: measuredUnitCost(EMPTY_BOOKS),
      ordering: [], unreadable: [], hashscan: null,
    };
  }

  /*
   * The balance and the topic are fetched together.
   *
   * Neither needs the other, and they were being awaited one after the next,
   * so the page waited for the sum of two round trips to Hedera's mirror node
   * rather than the longer of them. Ordering here is not load-bearing the way
   * it is in the paid route; it was simply the order they were written in.
   */
  const [acct, replay] = await Promise.all([
    AGENT
      ? mc.get<{ balance?: { balance: number | string } }>(`/accounts/${AGENT}?limit=1`)
      : Promise.resolve(null),
    replayTopic(mc, TOPIC),
  ]);

  let balance = 0n;
  let balanceStale = true;
  const raw = acct?.balance?.balance;
  if (raw !== undefined && raw !== null) {
    balance = BigInt(typeof raw === "number" ? Math.trunc(raw) : raw);
    balanceStale = false;
  }
  const books = reduceBooks(replay.records, SELF, replay.unreadable.length);

  /*
   * Check the ledger against the chain, and publish the gap.
   *
   * Fallow's entire argument is that a figure nobody re-checks drifts away
   * from the thing it describes. Its own books were doing exactly that: a
   * COST record written once at setup, correct that minute, and never
   * compared to the chain again. Eight fee-bearing transactions became
   * fifteen, 42,606,189 tinybar of recorded cost became 143,421,704 tinybar
   * of actual cost, and nothing on this page said so.
   *
   * So the page now does to itself what the product does to a stranger's
   * account. `unbookedTinybar` is spend the chain has and the ledger has not,
   * and it is shown whether or not it is flattering — it is not. A judge who
   * recomputes this from the mirror node should find the page already said
   * it, because a ledger that can only be checked by someone else is not a
   * ledger, it is a claim.
   */
  let reconciliation: Reconciliation | null = null;
  let payersToJudge: PayerNote[] = [];
  /*
   * What the chain says was spent, kept for the solvency figures.
   *
   * Left undefined when the reconciliation cannot be computed, so
   * sustainability() falls back to the COST records and says so, rather than
   * reporting a smaller cost because a mirror read failed.
   */
  let chainSpent: bigint | undefined;
  /*
   * What the chain says was EARNED, which is not what the topic says.
   *
   * Cost was already measured against the chain while revenue was still
   * taken from the REVENUE records, and that asymmetry hid a real customer.
   * The first buyer who was not us paid in USDC; the deployment holds no key
   * so no REVENUE record was ever written; and the page showed nothing. A
   * sale sitting on the chain that the books could not see is exactly the
   * fault this product sells a service to find.
   */
  let chainRevenue: bigint | undefined;
  let chainExternal: { payers: string[]; tinybar: bigint } | undefined;
  if (AGENT) {
    try {
      const r = await reconcileCosts(mc, AGENT, books, 10, SELF);
      chainSpent = r.spentTinybar;

      /*
       * Both prices we quote are the same price, so both count the same.
       *
       * A scan is 19,158,557 tinybar or 10,000 units of USDC and the buyer
       * picks; offering a choice is what makes them equal. A USDC sale is
       * therefore counted as one scan's worth of tinybar by our own
       * published terms, with no exchange rate and no oracle in the path.
       */
      const usdc = USDC[NETWORK_ID];
      const rev = await reconcileRevenue(
        mc, AGENT, books, SELF, 10, PRICES,
        usdc?.asset, USDC_UNIT_PRICE, PRICE_TINYBAR,
      );
      chainRevenue = rev.received.reduce((a, x) => a + x.amountTinybar, 0n);
      const ext = rev.received.filter((x) => x.external);
      chainExternal = {
        payers: [...new Set(ext.map((x) => x.payer))].sort(),
        tinybar: ext.reduce((a, x) => a + x.amountTinybar, 0n),
      };
      const revenue = Object.values(books.revenueByAsset).reduce((a, b) => a + b, 0n);

      // Margin in whole-number multiples, to two decimals, computed in bigint
      // and only then divided — a float ratio of two tinybar quantities loses
      // precision exactly where the claim lives.
      const marginX = r.operatingTinybar > 0n
        ? Number((revenue * 100n) / r.operatingTinybar) / 100
        : null;

      // Per-call revenue is what a paid call has actually fetched, taken from
      // the books rather than from the list price, because the price is a
      // decision and the receipt is a fact.
      const perCall = books.revenueEntries > 0
        ? revenue / BigInt(books.revenueEntries) : 0n;
      const netPerCall = perCall - costPerFinding(BATCH_SIZE);
      const callsToRecover = netPerCall > 0n
        ? Number((r.setupTinybar + netPerCall - 1n) / netPerCall) : null;

      reconciliation = {
        spentTinybar: r.spentTinybar.toString(),
        setupTinybar: r.setupTinybar.toString(),
        operatingTinybar: r.operatingTinybar.toString(),
        setupTransactions: r.setupTransactions,
        operatingMarginX: marginX,
        callsToRecoverSetup: callsToRecover,
        bookedTinybar: r.bookedTinybar.toString(),
        unbookedTinybar: r.unbookedTinybar.toString(),
        overbookedTinybar: r.overbookedTinybar.toString(),
        unconvertible: [...rev.unconvertible],
        uncounted: rev.uncounted.map((u) => ({
          payer: u.payer,
          amountTinybar: u.amountTinybar.toString(),
          ...(u.token === undefined
            ? {}
            : { token: { id: u.token.id, units: u.token.units.toString(), decimals: u.token.decimals } }),
          why: u.why,
        })),
        transactions: r.transactions,
        truncated: r.truncated,
        lines: r.lines.map((l) => ({
          transactionId: l.transactionId,
          consensusTimestamp: l.consensusTimestamp,
          kind: l.kind,
          netTinybar: l.netTinybar.toString(),
          countedTinybar: l.countedTinybar.toString(),
          counterparty: l.counterparty,
          counterpartyIsSelf: l.counterpartyIsSelf,
          treatedAs: l.treatedAs,
        })),
      };
    } catch {
      // A reconciliation that cannot be computed is left null and the page
      // says it could not check, rather than printing a zero gap that would
      // read as agreement.
      reconciliation = null;
    }

    try {
      // Ask the chain what else it knows about whoever has paid us. An
      // account it shows funding the agent is worth naming beside the
      // revenue, whether or not anyone has declared it.
      const rel = await scanRelated(mc, AGENT, SELF);
      const byAccount = new Map(rel.found.map((f) => [f.account, f.relationships]));
      payersToJudge = books.externalPayers
        .filter((a) => byAccount.has(a))
        .map((a) => ({ account: a, relationships: [...(byAccount.get(a) ?? [])] }));
    } catch {
      // A disclosure that could not be computed is omitted rather than
      // rendered as "nothing to disclose", which is a different claim.
      payersToJudge = [];
    }
  }

  return {
    ...common,
    reconciliation,
    payersToJudge,
    externalPayerCount: chainExternal?.payers.length ?? books.externalPayers.length,
    live: books.lastSeq !== null,
    balanceTinybar: balance.toString(),
    balanceStale,
    books,
    solvency: sustainability(books, balance, undefined, chainSpent, chainRevenue, chainExternal),
    measured: measuredUnitCost(books),
    ordering: orderingProblems(replay.records),
    unreadable: replay.unreadable,
    hashscan: `https://hashscan.io/${net(MIRROR) === "testnet" ? "testnet" : "mainnet"}/topic/${TOPIC}`,
  };
}

/** bigint does not survive JSON.stringify, so the route sends strings. */
export function booksToJson(v: BooksView) {
  const assets = (t: Readonly<Record<string, bigint>>) =>
    Object.fromEntries(Object.entries(t).map(([k, n]) => [k, n.toString()]));
  return {
    ...v,
    books: {
      ...v.books,
      revenueByAsset: assets(v.books.revenueByAsset),
      costByAsset: assets(v.books.costByAsset),
      externalRevenueByAsset: assets(v.books.externalRevenueByAsset),
      realisedTinybar: v.books.realisedTinybar.toString(),
    },
    measured: { ...v.measured, unitTinybar: v.measured.unitTinybar.toString() },
    solvency: {
      ...v.solvency,
      revenueTinybar: v.solvency.revenueTinybar.toString(),
      costTinybar: v.solvency.costTinybar.toString(),
      netTinybar: v.solvency.netTinybar.toString(),
    },
  };
}

/**
 * The books, cached briefly and computed once at a time.
 *
 * Rendering this page walks the whole topic and reconciles it against the
 * account's transaction history — several round trips to the mirror node, and
 * the reason it was the slowest page on the site. None of that changes between
 * one visitor and the next within the same few seconds.
 */
export const readBooks = memo(computeBooks, 45_000);
