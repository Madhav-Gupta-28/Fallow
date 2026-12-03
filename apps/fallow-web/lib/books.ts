import { MAINNET_MIRROR, MirrorClient } from "@fallow/mirror";
import {
  DEFAULT_SPEND_POLICY, orderingProblems, reduceBooks, replayTopic, sustainability,
  UNIT_COSTS, type Books, type OrderingProblem, type Sustainability,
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
const SELF = new Set(
  (process.env["FALLOW_SELF_ACCOUNTS"] ?? AGENT).split(",").map((s) => s.trim()).filter(Boolean),
);

export type BooksView = {
  /** False until the agent account and topic exist on mainnet. */
  readonly live: boolean;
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
  readonly floorTinybar: string;
  readonly readAt: string;
  readonly hashscan: string | null;
};

const EMPTY_BOOKS: Books = {
  revenueByAsset: {}, costByAsset: {}, externalRevenueByAsset: {},
  externalPayers: [], ownPayers: [], findings: 0, receipts: 0, policies: 0,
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
export async function readBooks(): Promise<BooksView> {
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
    readAt,
  };

  if (!TOPIC) {
    return {
      ...common, live: false, balanceTinybar: "0", balanceStale: true,
      books: EMPTY_BOOKS, solvency: sustainability(EMPTY_BOOKS, 0n),
      ordering: [], unreadable: [], hashscan: null,
    };
  }

  let balance = 0n;
  let balanceStale = true;
  if (AGENT) {
    const acct = await mc.get<{ balance?: { balance: number | string } }>(`/accounts/${AGENT}?limit=1`);
    const raw = acct?.balance?.balance;
    if (raw !== undefined && raw !== null) {
      balance = BigInt(typeof raw === "number" ? Math.trunc(raw) : raw);
      balanceStale = false;
    }
  }

  const replay = await replayTopic(mc, TOPIC);
  const books = reduceBooks(replay.records, SELF, replay.unreadable.length);

  return {
    ...common,
    live: books.lastSeq !== null,
    balanceTinybar: balance.toString(),
    balanceStale,
    books,
    solvency: sustainability(books, balance),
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
    solvency: {
      ...v.solvency,
      revenueTinybar: v.solvency.revenueTinybar.toString(),
      costTinybar: v.solvency.costTinybar.toString(),
      netTinybar: v.solvency.netTinybar.toString(),
    },
  };
}
