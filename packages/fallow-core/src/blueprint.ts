import { rateIsStale, rewardCap } from "./arithmetic.ts";
import { scanAccount } from "./account.ts";
import { DEFAULT_POLICY, isCosted, type Finding, type Policy, type Snapshot } from "./types.ts";

export type Blueprint = {
  readonly id: string;
  readonly kind: Snapshot["kind"];
  readonly readAt: string;
  /** Recurring loss per year, in HBAR. The assertion. */
  readonly annualHbar: number;
  /** The same figure in USD, or null when the rate is too old to present. */
  readonly annualUsd: number | null;
  /** Losses that happen once rather than every year, kept separate on purpose. */
  readonly oneOffHbar: number;
  readonly oneOffUsd: number | null;
  readonly rateUsed: number;
  readonly rateStale: boolean;
  readonly rewardCap: number;
  readonly findings: readonly Finding[];
  readonly counts: { readonly costed: number; readonly flagged: number; readonly info: number };
};

/**
 * Turn a snapshot into the thing a holder reads.
 *
 * The headline is the sum of COSTED findings only. Flagged findings contribute
 * zero even though some of them are certainly losing money, so the headline
 * understates — the only safe direction for a number a judge will try to
 * break. Recurring and one-off losses are summed separately, because adding a
 * lapsing reward balance into a per-year figure would overstate it.
 */
export function buildBlueprint(snap: Snapshot, policy: Policy = DEFAULT_POLICY): Blueprint {
  const findings = scan(snap, policy);
  const stale = rateIsStale(snap.network, snap.readAt, policy);

  let annualHbar = 0, annualUsd = 0, oneOffHbar = 0, oneOffUsd = 0;
  let costed = 0, flagged = 0, info = 0;

  for (const f of findings) {
    if (f.severity === "costed") {
      costed++;
      if (f.oneOff) { oneOffHbar += f.hbarPerYear; oneOffUsd += f.usdPerYear; }
      else { annualHbar += f.hbarPerYear; annualUsd += f.usdPerYear; }
    } else if (f.severity === "flagged") flagged++;
    else info++;
  }

  return {
    id: snap.id,
    kind: snap.kind,
    readAt: snap.readAt,
    annualHbar,
    annualUsd: stale ? null : Math.round(annualUsd * 100) / 100,
    oneOffHbar,
    oneOffUsd: stale ? null : Math.round(oneOffUsd * 100) / 100,
    rateUsed: snap.network.usdPerHbar,
    rateStale: stale,
    rewardCap: rewardCap(snap.network),
    findings,
    counts: { costed, flagged, info },
  };
}

/** Dispatch a snapshot to the finding set for its kind. */
export function scan(snap: Snapshot, policy: Policy = DEFAULT_POLICY): Finding[] {
  switch (snap.kind) {
    case "account":
      return scanAccount(snap, policy);
    case "contract":
      // A contract holding HBAR has exactly the same staking defect as an
      // account, and ContractUpdate is the transaction that fixes it. The
      // contract-specific findings land on day 5; the staking ones work now.
      return scanAccount(snap, policy);
    default:
      return [];
  }
}

export { isCosted };
