import type { Books } from "./books.ts";

/**
 * How the agent stays solvent without anyone topping it up.
 *
 * This is a track qualification in its own right — "keeps running without
 * top-ups" — and it is the one Fallow is structurally best placed to meet, so
 * it is stated as arithmetic rather than as an intention. One paid call earns
 * 19,158,557 tinybar at $0.01 and costs one HCS message to record, which is a
 * measured 572,667 tinybar. That is a 33x margin, so the agent cannot spend
 * itself to death on work it is paid for. What could kill it is unpaid work,
 * and that is what the stances below govern.
 */

/** Mainnet medians, in tinybar, measured 2026-12-03 over nonce==0 transactions. */
export const UNIT_COSTS = {
  /** CONSENSUSSUBMITMESSAGE: one record on the topic. */
  publishRecord: 572_667n,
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
): Sustainability {
  const revenue = sum(books.revenueByAsset);
  const cost = sum(books.costByAsset);
  const external = sum(books.externalRevenueByAsset);
  const netT = revenue - cost;
  const spendable = balanceTinybar > policy.floorTinybar
    ? balanceTinybar - policy.floorTinybar : 0n;

  const qualifications: Qualification[] = [
    {
      id: "earns-and-spends",
      requirement: "Own Hedera account that earns and spends",
      met: revenue > 0n && cost > 0n,
      evidence: `${revenue} tinybar received, ${cost} tinybar paid, from the topic`,
    },
    {
      id: "external-revenue",
      requirement: "Revenue from counterparties other than the builder",
      met: external > 0n && books.externalPayers.length > 0,
      evidence: books.externalPayers.length > 0
        ? `${external} tinybar from ${books.externalPayers.join(", ")}`
        : "no payer yet that is not one of our own accounts",
    },
    {
      id: "own-input-paid",
      requirement: "Pays for at least one of its own inputs",
      met: cost > 0n,
      evidence: cost > 0n ? `${cost} tinybar of COST records` : "nothing paid out yet",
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
        ? `revenue ${revenue} against cost ${cost}, net ${netT} tinybar`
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
