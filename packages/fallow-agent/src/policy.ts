import type { Books } from "./books.ts";

/**
 * How the agent stays solvent without anyone topping it up.
 *
 * This is a track qualification in its own right — "keeps running without
 * top-ups" — and it is the one Fallow is structurally best placed to meet, so
 * it is stated as arithmetic rather than as an intention. One paid call earns
 * 19,158,557 tinybar at $0.01 and costs one HCS message to record, which is a
 * measured 356,025 tinybar. That is a 53.8x margin, so the agent cannot spend
 * itself to death on work it is paid for. What could kill it is unpaid work,
 * and that is what the stances below govern.
 */

/**
 * Mainnet medians, in tinybar, measured over nonce==0 transactions.
 *
 * `publishRecord` was 572,667, which is the median fee EVERY submitter on
 * mainnet pays for a CONSENSUSSUBMITMESSAGE — a figure the verify harness
 * still checks, and which still holds at 572,881 today. It was the wrong
 * population for this constant. An HCS fee scales with the size of the
 * message, and Fallow's records are one short line, so what Fallow actually
 * pays is 356,025: the median of the fourteen messages this agent has paid
 * for, spread 340,446 to 472,535 with the longer records at the top.
 *
 * The distinction matters because this number is used to decide whether the
 * agent can afford to work. Charging it the network's median for somebody
 * else's larger message overstated its cost of doing business by 1.61x — in
 * the pessimistic direction, which is the safe way to be wrong and still
 * wrong.
 *
 * It is a measurement, not a fact, and it will drift again. `measuredUnitCost`
 * below exists to replace it from the agent's own books as soon as there are
 * enough paid calls to divide by.
 */
export const UNIT_COSTS = {
  /** One record on the topic, as THIS agent is charged. Median of 14, 2026-12-04. */
  publishRecord: 356_025n,
  /** CONSENSUSCREATETOPIC: once, at setup. */
  createTopic: 37_711_655n,
  /** CRYPTOUPDATEACCOUNT: staking its own treasury, and what a holder pays. */
  updateAccount: 440_339n,
} as const;

export type SpendPolicy = {
  /** Below this the agent spends nothing at all. */
  readonly floorTinybar: bigint;
  /** Below this it spends only on work somebody paid for. */
  readonly frugalTinybar: bigint;
  /** A price must clear the measured unit cost by at least this multiple. */
  readonly minMarginMultiple: number;
};

/**
 * The floor is one whole HBAR, and that figure is not arbitrary.
 *
 * Staking rewards accrue on whole HBAR, so a treasury that drifts below
 * 1 HBAR stops earning anything at all and the agent's second revenue line —
 * the one that needs no customers — silently becomes zero. Pausing above that
 * line keeps the income statement honest.
 */
export const DEFAULT_SPEND_POLICY: SpendPolicy = {
  floorTinybar: 100_000_000n,
  frugalTinybar: 100_000_000n + 200n * UNIT_COSTS.publishRecord,
  minMarginMultiple: 2,
};

export type Stance = "normal" | "frugal" | "paused";

export type SpendDecision = {
  readonly stance: Stance;
  readonly allowed: boolean;
  readonly reason: string;
  readonly balanceTinybar: bigint;
  readonly costTinybar: bigint;
};

/**
 * Decide whether to spend, given the balance and whether the work was paid for.
 *
 * Paid work is always worth doing while the balance clears the floor, because
 * the revenue exceeds the cost by 33x. Unpaid work — a free scan — is stopped
 * first, because the free scan is the thing that can run the treasury down
 * with nothing coming back.
 */
export function decideSpend(
  balanceTinybar: bigint,
  costTinybar: bigint,
  paid: boolean,
  policy: SpendPolicy = DEFAULT_SPEND_POLICY,
): SpendDecision {
  const base = { balanceTinybar, costTinybar };

  if (balanceTinybar - costTinybar < policy.floorTinybar) {
    return {
      ...base, stance: "paused", allowed: false,
      reason:
        `paying ${costTinybar} tinybar would leave the treasury below its ` +
        `${policy.floorTinybar} tinybar floor, under which staking rewards accrue on ` +
        `zero whole HBAR and the agent stops earning anything`,
    };
  }
  if (balanceTinybar < policy.frugalTinybar) {
    return paid
      ? { ...base, stance: "frugal", allowed: true,
          reason: "below the frugal threshold, but this work was paid for" }
      : { ...base, stance: "frugal", allowed: false,
          reason:
            `below the ${policy.frugalTinybar} tinybar frugal threshold, so only paid work ` +
            `is recorded; the free scan still answers, it is simply not published` };
  }
  return { ...base, stance: "normal", allowed: true, reason: "the treasury is comfortable" };
}

/** True when a price clears the measured unit cost by the required multiple. */
export function priceClearsCost(
  priceTinybar: bigint,
  costTinybar: bigint,
  policy: SpendPolicy = DEFAULT_SPEND_POLICY,
): boolean {
  if (costTinybar <= 0n) return true;
  return priceTinybar >= costTinybar * BigInt(Math.ceil(policy.minMarginMultiple));
}

export type Qualification = {
  readonly id: string;
  readonly requirement: string;
  readonly met: boolean;
  readonly evidence: string;
};

export type Sustainability = {
  readonly revenueTinybar: bigint;
  readonly costTinybar: bigint;
  readonly netTinybar: bigint;
  /** Revenue covers cost, so nobody has to refill it. */
  readonly selfFunding: boolean;
  readonly marginPct: number | null;
  /** Records it can still publish before it would hit the floor. */
  readonly recordsOfRunway: number;
  readonly qualifications: readonly Qualification[];
};

const sum = (t: Readonly<Record<string, bigint>>) =>
  Object.values(t).reduce((a, b) => a + b, 0n);

/**
 * Whether the agent is actually profitable, reduced from the topic.
 *
 * Every qualification below is computed from records the network timestamped,
 * not from anything this process asserts, so each one reads `false` until the
 * chain says otherwise. A judge table that cannot show `false` is a brochure.
 */
export function sustainability(
  books: Books,
  balanceTinybar: bigint,
  policy: SpendPolicy = DEFAULT_SPEND_POLICY,
  /**
   * What the chain says was spent, when it is known.
   *
   * Cost was read from the COST records, which is the ledger reporting on
   * itself. Those records were written by an earlier reconciler that counted
   * differently, and they claim 286,106,687 where the chain shows
   * 187,726,639 — thirty-seven transactions against the thirty-four that
   * exist. The records overstate, so the agent read as less profitable than
   * it is, which is the direction nobody thinks to audit.
   *
   * Fallow's entire argument is that the chain is the authority and a figure
   * nobody re-checks drifts away from it. Taking the ledger's word over the
   * chain's, on this page of all pages, was the one place that argument was
   * not being applied. When a reconciliation is available its figure wins,
   * and the evidence line says which source it came from, so the two can
   * still be compared rather than quietly merged.
   */
  chainSpentTinybar?: bigint,
  /**
   * What the chain says was earned, when it is known.
   *
   * Revenue was read from the REVENUE records while cost had already moved
   * to the chain, and that asymmetry hid a paying customer: the first buyer
   * who was not us paid in USDC, no REVENUE record was ever written because
   * the deployment holds no key, and the books showed nothing at all. Both
   * sides of the income statement come from the same place now.
   */
  chainRevenueTinybar?: bigint,
  /**
   * The external payers the chain shows, when they are known.
   *
   * `books.externalPayers` is replayed from the topic, so it lists only the
   * payers a REVENUE record was written for — and the deployment holds no
   * key, so it writes none. Three different accounts that are not ours have
   * paid this agent and the page named one, because that one happened to be
   * published by a script run. Who paid is a fact about the chain, not about
   * which of our processes was holding a key that day.
   */
  chainExternal?: { readonly payers: readonly string[]; readonly tinybar: bigint },
): Sustainability {
  const booked_rev = sum(books.revenueByAsset);
  const revenue = chainRevenueTinybar ?? booked_rev;
  const booked = sum(books.costByAsset);
  const cost = chainSpentTinybar ?? booked;
  const costSource = chainSpentTinybar === undefined ? "the topic" : "the chain";
  const external = chainExternal?.tinybar ?? sum(books.externalRevenueByAsset);
  const externalPayers = chainExternal?.payers ?? books.externalPayers;
  const netT = revenue - cost;
  const spendable = balanceTinybar > policy.floorTinybar
    ? balanceTinybar - policy.floorTinybar : 0n;

  const qualifications: Qualification[] = [
    {
      id: "earns-and-spends",
      requirement: "Own Hedera account that earns and spends",
      met: revenue > 0n && cost > 0n,
      evidence: `${revenue} tinybar received, ${cost} tinybar paid, from ${costSource}`,
    },
    {
      id: "external-revenue",
      requirement: "Revenue from counterparties other than the builder",
      met: external > 0n && externalPayers.length > 0,
      evidence: externalPayers.length > 0
        ? `${external} tinybar from ${externalPayers.length} payer${externalPayers.length === 1 ? "" : "s"}: ${externalPayers.join(", ")}`
        : "no payer yet that is not one of our own accounts",
    },
    {
      id: "own-input-paid",
      requirement: "Pays for at least one of its own inputs",
      met: cost > 0n,
      evidence: cost > 0n ? `${cost} tinybar paid, measured on ${costSource}` : "nothing paid out yet",
    },
    {
      id: "ledger-on-hashscan",
      requirement: "Revenue and cost ledger viewable on HashScan",
      met: books.lastSeq !== null,
      evidence: books.lastSeq !== null
        ? `${books.lastSeq} messages on the topic, sequence ${books.firstSeq} to ${books.lastSeq}`
        : "the topic has no messages yet",
    },
    {
      id: "runs-without-topups",
      requirement: "Keeps running without top-ups",
      met: netT >= 0n && revenue > 0n,
      evidence: revenue > 0n
        ? `revenue ${revenue} against cost ${cost} measured on ${costSource}, net ${netT} tinybar`
        : "no revenue yet, so nothing is covering the costs",
    },
  ];

  return {
    revenueTinybar: revenue,
    costTinybar: cost,
    netTinybar: netT,
    selfFunding: netT >= 0n && revenue > 0n,
    marginPct: revenue > 0n ? Number((netT * 10_000n) / revenue) / 100 : null,
    recordsOfRunway: Number(spendable / UNIT_COSTS.publishRecord),
    qualifications,
  };
}

// ------------------------------------------------- cost measured, not assumed

/**
 * What one finding actually costs to record, given the batch size.
 *
 * One `CONSENSUSSUBMITMESSAGE` carries one Merkle root over a whole batch, so
 * the cost per finding is that single message divided by the batch. This is
 * the number that decides the profitability question, and it is division
 * rather than rhetoric.
 */
export function costPerFinding(batchSize: number): bigint {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error(`a batch covers at least one finding, got ${batchSize}`);
  }
  return UNIT_COSTS.publishRecord / BigInt(batchSize);
}

export type MeasuredCost = {
  /** Tinybar of cost per paid call, measured from the topic. */
  readonly unitTinybar: bigint;
  /** How many paid calls the measurement is over. */
  readonly samples: number;
  /** True when the figure is the measured median rather than the topic. */
  readonly fallback: boolean;
};

/**
 * Unit cost from the agent's own books, not from a constant in this file.
 *
 * A hardcoded unit cost is a measurement that silently rots — the whole
 * argument of this project. Once the topic holds enough paid calls the price
 * floor follows the cost the agent actually incurred, and the constant is only
 * the starting estimate. Below `minSamples` the measurement would be noise, so
 * the measured mainnet median is used and `fallback` says so.
 *
 * The sample count is `books.revenueEntries` — how many REVENUE records there
 * are. The first version of this divided by the number of distinct *assets*,
 * which is 1 when everything is priced in HBAR, so it never cleared its own
 * sample threshold and the measurement was unreachable. See §16 item 39.
 */
export function measuredUnitCost(books: Books, minSamples = 5): MeasuredCost {
  const paidCalls = books.revenueEntries;
  const cost = Object.values(books.costByAsset).reduce((a, b) => a + b, 0n);

  if (paidCalls < minSamples || cost === 0n) {
    return { unitTinybar: UNIT_COSTS.publishRecord, samples: paidCalls, fallback: true };
  }
  return { unitTinybar: cost / BigInt(paidCalls), samples: paidCalls, fallback: false };
}

/**
 * The lowest price that still clears measured cost at a target margin.
 *
 * This is a **floor**, not the price. Cost-plus pricing on a cost this small
 * produces a number far below what the market pays: at a 90% margin on one
 * batched finding the floor is a few thousand tinybar, where the observed
 * global x402 median is $0.01. An earlier version used this as the price
 * itself and walked $0.01 down to $0.003 over five evaluations, discarding the
 * pricing rationale in §6.3 to chase a cost that was never the constraint.
 */
export function costPlusFloor(unitTinybar: bigint, targetMargin = 0.9): bigint {
  if (!(targetMargin > 0 && targetMargin < 1)) {
    throw new Error(`a target margin must be between 0 and 1, got ${targetMargin}`);
  }
  const denom = BigInt(Math.round((1 - targetMargin) * 1000));
  return (unitTinybar * 1000n) / denom;
}

/**
 * The price to quote: the market price, unless cost has risen above it.
 *
 * The market price is deliberate and stable — a buyer cannot plan against a
 * price that drifts — so it is returned unchanged while it clears the
 * cost-plus floor. Only if costs ever rose past the floor does the price move,
 * and then upwards and rate-limited, because a price that can jump without
 * bound on one noisy reading is worse than a fixed one.
 */
export function priceFor(opts: {
  readonly marketTinybar: bigint;
  readonly unitTinybar: bigint;
  readonly previousTinybar?: bigint;
  readonly targetMargin?: number;
  readonly maxStep?: number;
}): { readonly priceTinybar: bigint; readonly floorTinybar: bigint; readonly reason: string } {
  const floor = costPlusFloor(opts.unitTinybar, opts.targetMargin ?? 0.9);
  if (opts.marketTinybar >= floor) {
    return {
      priceTinybar: opts.marketTinybar,
      floorTinybar: floor,
      reason: `the market price clears the cost-plus floor of ${floor} tinybar, so it is unchanged`,
    };
  }
  const prev = opts.previousTinybar ?? opts.marketTinybar;
  const step = opts.maxStep ?? 0.25;
  const hi = prev + (prev * BigInt(Math.round(step * 100))) / 100n;
  const priceTinybar = floor < hi ? floor : hi;
  return {
    priceTinybar,
    floorTinybar: floor,
    reason:
      `measured cost has risen so the floor is ${floor} tinybar, above the market price ` +
      `${opts.marketTinybar}; moving up to ${priceTinybar}, capped at ${Math.round(step * 100)}% a step`,
  };
}
