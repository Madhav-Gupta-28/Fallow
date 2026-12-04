import type { StampedRecord } from "./records.ts";

/**
 * The income statement, reduced from the topic and from nothing else.
 *
 * This is the document the track asks for — "a revenue and cost ledger
 * viewable on HashScan" — and it is deliberately not a document Fallow
 * writes. It is a function of the topic's messages, so anyone can compute it
 * from `curl` against the mirror node and get the same answer, including when
 * Fallow's server is switched off.
 */

export type AssetTotals = Readonly<Record<string, bigint>>;

export type Books = {
  readonly revenueByAsset: AssetTotals;
  readonly costByAsset: AssetTotals;
  /** Revenue whose payer is not the builder's own account. The qualification. */
  readonly externalRevenueByAsset: AssetTotals;
  readonly externalPayers: readonly string[];
  readonly ownPayers: readonly string[];
  readonly findings: number;
  readonly receipts: number;
  /** Solvency decisions on the topic. Neither revenue nor cost. */
  readonly policies: number;
  /** Subscriptions seen on the topic. Disclosed, never totalled as income. */
  readonly watches: number;
  /** Merkle batches. `findings` already includes everything they commit to. */
  readonly batches: number;
  /**
   * How many REVENUE and COST records there are, as opposed to their totals.
   *
   * Needed because a per-asset total cannot tell you how many calls produced
   * it. `measuredUnitCost` was written against the asset count by mistake and
   * so always read 1, which kept it permanently below its sample threshold
   * and made the whole measurement unreachable.
   */
  readonly revenueEntries: number;
  readonly costEntries: number;
  readonly realisedTinybar: bigint;
  /** Lines on the topic this codec could not read. Reported, never ignored. */
  readonly unreadable: number;
  readonly firstSeq: number | null;
  readonly lastSeq: number | null;
};

const add = (m: Map<string, bigint>, k: string, v: bigint) => m.set(k, (m.get(k) ?? 0n) + v);
const obj = (m: Map<string, bigint>): AssetTotals => Object.fromEntries([...m].sort());

function amount(s: string, where: string): bigint {
  // A record that reached the topic with an unparseable amount must not be
  // silently counted as zero: that would understate a cost and overstate the
  // net, which is the one direction an income statement must never err in.
  let v: bigint;
  try { v = BigInt(s); } catch { throw new Error(`${where}: amount ${JSON.stringify(s)} is not an integer`); }
  if (v < 0n) throw new Error(`${where}: amount ${s} is negative`);
  return v;
}

/**
 * `self` is every account Fallow controls.
 *
 * Revenue from one of them is real money moving but it is not a customer, so
 * it is counted in `revenueByAsset` and excluded from `externalRevenueByAsset`.
 * The rival measured in the specification failed exactly this distinction: its
 * apparent revenue included a transfer from `0.0.2`, a network account.
 */
export function reduceBooks(
  records: readonly StampedRecord[],
  self: ReadonlySet<string>,
  unreadable = 0,
): Books {
  const rev = new Map<string, bigint>();
  const cost = new Map<string, bigint>();
  const ext = new Map<string, bigint>();
  const extPayers = new Set<string>();
  const ownPayers = new Set<string>();
  let findings = 0, receipts = 0, policies = 0, batches = 0, watches = 0, realised = 0n;
  let revenueEntries = 0, costEntries = 0;
  let firstSeq: number | null = null, lastSeq: number | null = null;

  for (const s of records) {
    firstSeq = firstSeq === null ? s.sequenceNumber : Math.min(firstSeq, s.sequenceNumber);
    lastSeq = lastSeq === null ? s.sequenceNumber : Math.max(lastSeq, s.sequenceNumber);
    const r = s.record;
    const at = `seq ${s.sequenceNumber}`;

    if (r.type === "REVENUE") {
      const v = amount(r.amountTinybar, at);
      revenueEntries++;
      add(rev, r.asset, v);
      if (self.has(r.payer)) ownPayers.add(r.payer);
      else { add(ext, r.asset, v); extPayers.add(r.payer); }
    } else if (r.type === "COST") {
      costEntries++;
      add(cost, r.asset, amount(r.amountTinybar, at));
    } else if (r.type === "FINDING") {
      findings++;
    } else if (r.type === "BATCH") {
      // A batch commits to `count` findings for one message. Counting them as
      // findings is what makes the volume figure honest: the work was done and
      // committed to, it was simply recorded once rather than `count` times.
      batches++;
      findings += r.count;
    } else if (r.type === "POLICY") {
      // A solvency decision is neither revenue nor cost. It is counted so the
      // books disclose that the topic holds records they do not total.
      policies++;
    } else if (r.type === "WATCH") {
      // A subscription is not revenue either. The HBAR that bought it arrives
      // as its own REVENUE record, reconciled from the chain like every other
      // payment, so counting the WATCH as income would book the same money
      // twice. It is counted only so the books disclose that it is there.
      watches++;
    } else {
      receipts++;
      realised += amount(r.realisedTinybar, at);
    }
  }

  return {
    revenueByAsset: obj(rev),
    costByAsset: obj(cost),
    externalRevenueByAsset: obj(ext),
    externalPayers: [...extPayers].sort(),
    ownPayers: [...ownPayers].sort(),
    findings, receipts, policies, batches, watches, revenueEntries, costEntries,
    realisedTinybar: realised, unreadable, firstSeq, lastSeq,
  };
}

export type OrderingProblem = {
  readonly sequenceNumber: number;
  readonly why: string;
};

/**
 * Check that every receipt settles a finding that was published BEFORE it.
 *
 * This is the invariant that makes the track record worth anything. A receipt
 * is a claim that a prediction came true, and a prediction is only a
 * prediction if the network timestamped it first. If Fallow could append a
 * finding after observing the outcome, the whole record would be a backdated
 * story — so the ordering is checked here and asserted in the tests, and a
 * third party can re-run exactly this check from the topic alone.
 */
export function orderingProblems(records: readonly StampedRecord[]): OrderingProblem[] {
  const out: OrderingProblem[] = [];
  const findingAt = new Map<number, { target: string; findingId: string }>();

  for (const s of records) {
    if (s.record.type === "FINDING") {
      findingAt.set(s.sequenceNumber, { target: s.record.target, findingId: s.record.findingId });
    }
  }

  for (const s of records) {
    const r = s.record;
    if (r.type !== "RECEIPT") continue;
    const f = findingAt.get(r.findingSeq);
    if (!f) {
      out.push({ sequenceNumber: s.sequenceNumber, why: `finding_seq ${r.findingSeq} is not a FINDING on this topic` });
      continue;
    }
    if (r.findingSeq >= s.sequenceNumber) {
      out.push({ sequenceNumber: s.sequenceNumber, why: `settles finding_seq ${r.findingSeq}, which is not earlier than itself` });
    }
    if (f.target !== r.target || f.findingId !== r.findingId) {
      out.push({
        sequenceNumber: s.sequenceNumber,
        why: `settles ${f.target}/${f.findingId} but claims ${r.target}/${r.findingId}`,
      });
    }
  }
  return out;
}

/** Net position per asset, revenue minus cost. Negative is a loss, and says so. */
export function net(b: Books): AssetTotals {
  const m = new Map<string, bigint>();
  for (const [a, v] of Object.entries(b.revenueByAsset)) add(m, a, v);
  for (const [a, v] of Object.entries(b.costByAsset)) add(m, a, -v);
  return obj(m);
}
