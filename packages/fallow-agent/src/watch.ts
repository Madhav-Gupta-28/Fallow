import type { Blueprint } from "@fallow/core";
import { leafHash, merkleRoot } from "./merkle.ts";
import { blueprintDigest, type StampedRecord, type WatchRecord } from "./records.ts";

/**
 * Who is owed a check, and what has changed since the last one.
 *
 * Fallow's diagnosis is that 578 accounts have been staked to a node that
 * stopped existing and nobody told them. A product that only diagnoses leaves
 * that intact: it still needs somebody to think to look. Watching is the part
 * that does not.
 *
 * What makes it worth paying for is not node death, which happens once and is
 * fixed once. It is dilution. Measured against mainnet on 4 December 2026,
 * five of thirty-one nodes were over their `max_stake` and paying below the
 * cap — node 20 at 2400 against a cap of 4961, with 930,650,512 HBAR on it.
 * 2,802,728,313 HBAR sits on reduced-rate nodes, forgoing 10,053,461 HBAR a
 * year between them. None of those holders sees anything wrong: the wallet
 * says staked and a reward does arrive. It is simply about half the size it
 * should be, and which nodes are diluted changes as stake moves.
 *
 * Everything here is pure. The subscription list, the previous observations
 * and the current state all arrive as arguments, so a pass can be replayed
 * against a recorded topic and give the same answer — including by whoever
 * is paying for it.
 */

/** One account's state at one moment, as the watcher saw it. */
export type Observation = {
  readonly target: string;
  /** The node it is staked to, or "none". */
  readonly node: string;
  /** That node's `reward_rate_start`, or "0" when unstaked. */
  readonly rate: string;
  /** The highest rate any node publishes, for comparison. */
  readonly cap: string;
  /** Costed findings, so a change in count is a change worth telling. */
  readonly costed: number;
  /** Annual loss in tinybar, as a decimal string. */
  readonly annualTinybar: string;
};

/**
 * Why a subscriber is being told something.
 *
 * Each is a transition rather than a state, because a subscriber who is told
 * the same true thing every day stops reading. `first` is the exception: the
 * opening observation is worth sending once, so the subscription visibly
 * starts.
 */
export type AlertKind =
  | "first"
  | "rate-fell-below-cap"
  | "rate-returned-to-cap"
  | "stake-changed"
  | "new-costed-finding";

export type Alert = {
  readonly target: string;
  readonly kind: AlertKind;
  readonly detail: string;
  readonly was: Observation | null;
  readonly now: Observation;
};

/**
 * The watches that are live at `nowSeconds`.
 *
 * A later WATCH for the same account extends it: subscriptions are additive
 * and the furthest expiry wins, so paying twice never shortens anything. The
 * topic is append-only and there is no cancellation record on purpose — a
 * refund is a conversation, not a protocol, and a cancel record somebody else
 * could write would be a way to switch off a stranger's monitoring.
 */
export function activeWatches(
  records: readonly StampedRecord[],
  nowSeconds: number,
): ReadonlyMap<string, WatchRecord> {
  const live = new Map<string, WatchRecord>();
  for (const { record } of records) {
    if (record.type !== "WATCH") continue;
    const expires = Number(record.expires);
    if (!Number.isFinite(expires) || expires <= nowSeconds) continue;
    const held = live.get(record.target);
    if (!held || Number(held.expires) < expires) live.set(record.target, record);
  }
  return live;
}

/**
 * Reduce a blueprint to the few fields a watcher compares between passes.
 *
 * The staking election is not on the blueprint — a blueprint is findings and
 * figures, not raw account state — so it is passed in from the snapshot the
 * scan already read. Taking it from a finding's evidence instead would work
 * only for accounts that have a finding, and an account with nothing wrong is
 * exactly the one a watch exists to keep checking.
 */
export function observe(
  bp: Blueprint,
  staking: { readonly node: number | null; readonly rate: number | null },
): Observation {
  return {
    target: bp.id,
    node: staking.node === null ? "none" : String(staking.node),
    rate: String(staking.rate ?? 0),
    cap: String(bp.rewardCap),
    costed: bp.counts.costed,
    annualTinybar: String(Math.round(bp.annualHbar * 1e8)),
  };
}

/**
 * What changed, and whether it is worth a message.
 *
 * Deliberately conservative about `stake-changed`: a node's rate drifts by a
 * tinybar or two as stake moves, and alerting on that would bury the one
 * alert that matters. Only crossing the cap counts.
 */
export function diff(was: Observation | null, now: Observation): Alert | null {
  const base = { target: now.target, was, now };

  if (!was) {
    return {
      ...base,
      kind: "first",
      detail:
        now.node === "none"
          ? `watch started: ${now.target} is not staked`
          : `watch started: ${now.target} is staked to node ${now.node}, which pays ${now.rate} against a cap of ${now.cap}`,
    };
  }

  // The node vanishing from the address book is the whole reason this exists.
  if (was.node !== "none" && now.node === "none") {
    return {
      ...base,
      kind: "stake-changed",
      detail: `${now.target} is no longer staked; it was on node ${was.node}`,
    };
  }
  if (was.node !== now.node) {
    return {
      ...base,
      kind: "stake-changed",
      detail: `${now.target} moved from node ${was.node} to node ${now.node}`,
    };
  }

  const wasFull = was.rate === was.cap;
  const nowFull = now.rate === now.cap;
  if (wasFull && !nowFull) {
    const short = Number(now.cap) - Number(now.rate);
    const pct = Number(now.cap) > 0 ? (100 * short) / Number(now.cap) : 0;
    return {
      ...base,
      kind: "rate-fell-below-cap",
      detail:
        `node ${now.node} now pays ${now.rate} against a cap of ${now.cap} — ` +
        `${pct.toFixed(1)}% below, because it is over its maximum stake. ` +
        `${now.target} still shows as staked and its rewards are smaller.`,
    };
  }
  if (!wasFull && nowFull) {
    return {
      ...base,
      kind: "rate-returned-to-cap",
      detail: `node ${now.node} is paying the full ${now.cap} again`,
    };
  }

  if (now.costed > was.costed) {
    return {
      ...base,
      kind: "new-costed-finding",
      detail: `${now.target} has ${now.costed} costed findings, up from ${was.costed}`,
    };
  }

  return null;
}

/**
 * One pass: every watched account's observation, and the alerts worth sending.
 *
 * The leaves are the observations, in a fixed order, so the root is a
 * commitment to exactly what was seen. A subscriber who was told nothing can
 * still prove they were checked, which is what stops "no news" from being
 * indistinguishable from "nobody looked".
 */
export type Pass = {
  readonly observations: readonly Observation[];
  readonly alerts: readonly Alert[];
  /** SHA-384 Merkle root over the observation leaves, or null when none. */
  readonly root: string | null;
  readonly leaves: readonly string[];
};

/**
 * `previous` is empty in both callers today, and that is a limit, not a bug
 * here.
 *
 * `diff` needs the last observation to report a transition, and nothing
 * persists one: a BATCH record commits to the Merkle ROOT of a pass, which
 * proves the check happened and lets a subscriber verify an observation they
 * already hold, but a root cannot be read back into the observations that
 * made it. So every pass currently reports `first` for every watch, and the
 * four transition kinds below are reachable only for a caller that supplies
 * the previous pass.
 *
 * Both halves of fixing that are deliberate choices the operator has to make
 * rather than defaults this code can take: the observations must be persisted
 * somewhere a later pass can read them, and the scheduled pass must hold the
 * agent key to write them, which the web deployment does not. Until then this
 * is a watch that provably checks and reports state, not one that reports
 * change — and the page says so in those words rather than better ones.
 */
export function runPass(
  current: readonly Observation[],
  previous: ReadonlyMap<string, Observation>,
): Pass {
  // Sorted so the root depends on what was seen and not on the order the
  // scans happened to finish in.
  const observations = [...current].sort((a, b) => a.target.localeCompare(b.target));
  const alerts: Alert[] = [];
  for (const now of observations) {
    const a = diff(previous.get(now.target) ?? null, now);
    if (a) alerts.push(a);
  }
  const leaves = observations.map((o) => observationLeaf(o));
  return {
    observations,
    alerts,
    root: leaves.length > 0 ? merkleRoot(leaves) : null,
    leaves,
  };
}

/**
 * One observation as a Merkle leaf.
 *
 * Field order is fixed here and nowhere else, because a leaf whose encoding
 * drifts makes every past root unverifiable.
 */
export function observationLeaf(o: Observation): string {
  // `leafHash` domain-separates a 96-hex digest; it does not hash text. So
  // the observation is digested first, canonically, exactly as a blueprint
  // is — which also means a leaf can be recomputed by anyone holding the
  // observation and nothing else.
  return leafHash(blueprintDigest(o));
}
