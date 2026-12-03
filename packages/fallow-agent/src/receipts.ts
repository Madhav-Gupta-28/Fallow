import type { MirrorClient } from "@fallow/mirror";
import { consensusSeconds, tinybar } from "@fallow/core";
import type { StampedRecord } from "./records.ts";

/**
 * Finding a receipt to publish, without a daemon.
 *
 * A background watcher is the obvious design and the wrong one here: the app
 * is serverless, so there is no process to keep. This is a **pull** instead —
 * one idempotent pass that asks the chain what has happened since each finding
 * and reports what is now settleable. Anybody can run it, including a judge,
 * and it returns the same answer every time because every input comes from the
 * chain. Nothing is remembered between passes.
 *
 * A receipt is only due when a reward actually landed AFTER the network
 * timestamped the finding. That ordering is the whole value of the record: a
 * prediction made after the outcome is not a prediction, so the comparison is
 * against the finding's own consensus timestamp rather than against any time
 * this process knows.
 */

export type Settleable = {
  /** The sequence number of the FINDING this would settle. */
  readonly findingSeq: number;
  readonly target: string;
  readonly findingId: string;
  /** The reward that landed after the finding, in tinybar. */
  readonly realisedTinybar: bigint;
  /** When that reward landed, as a consensus timestamp. */
  readonly rewardTimestamp: string;
  /** The transaction the holder's fix was applied in, when it can be identified. */
  readonly fixTxId: string;
};

export type ReceiptScan = {
  readonly settleable: readonly Settleable[];
  /** Findings with no reward yet. Reported so "nothing happened" is visible. */
  readonly waiting: readonly { readonly findingSeq: number; readonly target: string }[];
  /** Findings that already have a receipt. */
  readonly settled: number;
};

type RewardRow = { timestamp?: string; amount?: number | string };

/**
 * One pass: which findings are now settleable, which are still waiting.
 *
 * Costs one mirror-node read per unsettled finding, and nothing at all when
 * everything is settled.
 */
export async function scanForReceipts(
  mirror: MirrorClient,
  records: readonly StampedRecord[],
): Promise<ReceiptScan> {
  const findings = records.filter((r) => r.record.type === "FINDING");
  const alreadySettled = new Set(
    records.flatMap((r) => (r.record.type === "RECEIPT" ? [r.record.findingSeq] : [])),
  );

  const settleable: Settleable[] = [];
  const waiting: { findingSeq: number; target: string }[] = [];

  for (const f of findings) {
    if (f.record.type !== "FINDING") continue;
    if (alreadySettled.has(f.sequenceNumber)) continue;

    const target = f.record.target;
    const publishedAt = consensusSeconds(f.consensusTimestamp);
    const body = await mirror.get<{ rewards?: RewardRow[] }>(
      `/accounts/${target}/rewards?limit=10&order=desc`,
    );
    // The first reward strictly after the finding was timestamped.
    const after = (body?.rewards ?? [])
      .filter((r) => r.timestamp && consensusSeconds(r.timestamp) > publishedAt)
      .sort((a, b) => consensusSeconds(a.timestamp!) - consensusSeconds(b.timestamp!))[0];

    if (!after || !after.timestamp) {
      waiting.push({ findingSeq: f.sequenceNumber, target });
      continue;
    }
    settleable.push({
      findingSeq: f.sequenceNumber,
      target,
      findingId: f.record.findingId,
      realisedTinybar: tinybar(after.amount ?? 0),
      rewardTimestamp: after.timestamp,
      // The fix is whatever the holder did between the finding and the reward.
      // Naming it precisely needs their transaction, which we may not be able
      // to attribute, so the reward itself is cited instead of guessing.
      fixTxId: `reward:${after.timestamp}`,
    });
  }

  return { settleable, waiting, settled: alreadySettled.size };
}
