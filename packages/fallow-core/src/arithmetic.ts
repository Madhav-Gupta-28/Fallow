import type { NetworkSnapshot, NodeRecord, Policy } from "./types.ts";
import { TruncatedNodeList } from "./types.ts";

export const TINYBAR_PER_HBAR = 100_000_000n;
export const DAYS_PER_YEAR = 365n;

/** Parse a tinybar value that the mirror node may send as a number or a string. */
export function tinybar(v: number | string): bigint {
  return BigInt(typeof v === "number" ? Math.trunc(v) : v.trim());
}

/** Whole HBAR, truncated. Rewards accrue on whole HBAR, and truncating understates. */
export function wholeHbar(tb: bigint): bigint {
  return tb / TINYBAR_PER_HBAR;
}

/** Seconds from a mirror-node consensus timestamp, e.g. "1796304952.338706280". */
export function consensusSeconds(ts: string): number {
  const n = Number.parseFloat(ts);
  if (!Number.isFinite(n)) throw new Error(`not a consensus timestamp: ${ts}`);
  return n;
}

/**
 * The maximum reward rate any live node publishes, in tinybar per hbar per day.
 *
 * Derived, never a literal. It was 4966 on 2026-12-03 and is not a constant.
 *
 * Throws if the node list looks truncated. A 25-node list and the correct
 * 31-node list produce the SAME cap, so the cap cannot detect the problem and
 * the length has to. Reading a truncated list as complete has published a
 * staking rate 24% too high in this project once already.
 */
export function rewardCap(net: NetworkSnapshot): number {
  if (net.nodes.length === 0) throw new TruncatedNodeList(0, net.nodePages);
  if (net.nodes.length <= 25 && net.nodePages <= 1) {
    throw new TruncatedNodeList(net.nodes.length, net.nodePages);
  }
  return Math.max(...net.nodes.map((n) => n.reward_rate_start));
}

/**
 * Reward forgone per year, in tinybar, from a per-day rate shortfall.
 *
 * Integer throughout. The only float step in the whole pricing path is the
 * conversion to USD, and it happens once, at the end.
 */
export function forgoneTinybarPerYear(balanceTinybar: bigint, rateShortfall: number): bigint {
  if (!Number.isInteger(rateShortfall)) {
    throw new Error(`rate shortfall must be an integer tinybar rate, got ${rateShortfall}`);
  }
  if (rateShortfall <= 0) return 0n;
  return wholeHbar(balanceTinybar) * BigInt(rateShortfall) * DAYS_PER_YEAR;
}

/**
 * Group digits the same way for every reader.
 *
 * Never use toLocaleString() without a locale: this machine is en-IN, where it
 * renders 448810000 as "44,88,10,000". A product string must not change shape
 * with the reader's machine.
 */
export function groupDigits(n: number): string {
  return Math.trunc(n).toLocaleString("en-US");
}

/**
 * Tinybar to HBAR, keeping six decimal places.
 *
 * It does NOT floor to whole HBAR. Flooring made the USD figure
 * irreproducible: a 13.74 HBAR finding presented 13 HBAR and $0.66, and a
 * reader multiplying 13 by the rate got $0.62 — a 6% gap on a number we
 * invited them to check. The HBAR figure is the assertion, so the USD figure
 * must be derivable from it exactly.
 *
 * The division happens in BigInt first, which keeps the magnitude two orders
 * below Number.MAX_SAFE_INTEGER even for a multi-billion-HBAR balance.
 */
export function toHbar(tb: bigint): number {
  return Number(tb / 100n) / 1e6;
}

/**
 * The one float step in the whole pricing path.
 *
 * Derived from toHbar, not from tinybar, so that `hbarPerYear * rateUsed`
 * reproduces this value to the cent. Rounds down, so a headline understates.
 */
export function toUsd(tb: bigint, usdPerHbar: number): number {
  return Math.floor(toHbar(tb) * usdPerHbar * 100) / 100;
}

export type NodeChoice = {
  readonly nodeId: number;
  readonly rate: number;
  readonly headroomHbar: number;
  readonly reason: string;
};

/**
 * Pick the node a remedy should point at.
 *
 * Not simply the highest rate: recommending one node to everybody would
 * saturate it and recreate the defect this product sells against. So among
 * nodes paying the full published rate, prefer the one with the most room,
 * and never send a holder to a node their own stake could push over the cap.
 */
export function bestNode(
  net: NetworkSnapshot,
  balanceTinybar: bigint,
  policy: Policy,
): NodeChoice {
  const cap = rewardCap(net);
  const mine = Number(wholeHbar(balanceTinybar));
  const headroom = (n: NodeRecord) =>
    Number(tinybar(n.max_stake) - tinybar(n.stake_rewarded)) / 1e8;

  const fullRate = net.nodes
    .filter((n) => n.reward_rate_start === cap)
    .filter((n) => n.decline_reward !== true);

  if (fullRate.length === 0) {
    throw new Error("no node publishes the full reward rate; saturation has spread");
  }

  const roomy = fullRate
    .filter((n) => headroom(n) > mine * policy.headroomMultiple)
    .sort((a, b) => headroom(b) - headroom(a));

  if (roomy.length > 0) {
    const n = roomy[0]!;
    return {
      nodeId: n.node_id,
      rate: n.reward_rate_start,
      headroomHbar: Math.floor(headroom(n)),
      reason: `pays the full ${cap} tinybar/hbar/day and has room for ${groupDigits(headroom(n))} more HBAR`,
    };
  }

  // Fall back to the emptiest full-rate node, and say so rather than pretend.
  const fallback = [...fullRate].sort((a, b) => headroom(b) - headroom(a))[0]!;
  return {
    nodeId: fallback.node_id,
    rate: fallback.reward_rate_start,
    headroomHbar: Math.floor(headroom(fallback)),
    reason:
      `pays the full ${cap} tinybar/hbar/day, but a stake this size is large ` +
      `relative to every node's remaining room, so expect to re-check`,
  };
}

/** The live node ids, for deciding whether a staking election points anywhere. */
export function liveNodeIds(net: NetworkSnapshot): ReadonlySet<number> {
  return new Set(net.nodes.map((n) => n.node_id));
}

export function nodeById(net: NetworkSnapshot, id: number): NodeRecord | undefined {
  return net.nodes.find((n) => n.node_id === id);
}

/** True when the exchange rate is too old to present a USD figure from. */
export function rateIsStale(net: NetworkSnapshot, readAt: string, policy: Policy): boolean {
  return consensusSeconds(readAt) - consensusSeconds(net.rateTimestamp) > policy.maxRateAgeSeconds;
}
