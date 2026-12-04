import { activeWatches, replayTopic } from "@fallow/agent";
import { MAINNET_MIRROR, MirrorClient } from "@fallow/mirror";

export const dynamic = "force-dynamic";

/**
 * What is being watched, read back off the topic.
 *
 * This server holds no key and decides nothing. The subscription list is a
 * reduction over Fallow's public Hedera Consensus Service topic, exactly as
 * its books are, so a subscriber can compute this themselves from the mirror
 * node and does not have to take the seller's word for what they bought.
 */

const TOPIC = process.env["FALLOW_TOPIC_ID"] ?? "";
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const PRICE = process.env["FALLOW_WATCH_TINYBAR"] ?? "19158557";

const json = (b: unknown, status = 200) =>
  Response.json(b, { status, headers: { "cache-control": "no-store" } });

export async function GET() {
  if (!TOPIC) return json({ live: false, watches: [], priceTinybar: PRICE, topicId: null });

  const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
  const now = Math.floor(Date.now() / 1000);

  try {
    const replay = await replayTopic(mc, TOPIC);
    const live = activeWatches(replay.records, now);

    // The last attestation says when anything was last checked. A watch with
    // no pass behind it is a promise, not a service, and the page should be
    // able to tell the difference.
    let lastPass: { sequenceNumber: number; consensusTimestamp: string; count: number } | null = null;
    for (const r of replay.records) {
      if (r.record.type !== "BATCH") continue;
      if (!lastPass || r.sequenceNumber > lastPass.sequenceNumber) {
        lastPass = {
          sequenceNumber: r.sequenceNumber,
          consensusTimestamp: r.consensusTimestamp,
          count: r.record.count,
        };
      }
    }

    const told = new Map<string, string[]>();
    for (const { record } of replay.records) {
      if (record.type !== "FINDING") continue;
      const list = told.get(record.target) ?? [];
      if (!list.includes(record.findingId)) list.push(record.findingId);
      told.set(record.target, list);
    }

    return json({
      live: true,
      topicId: TOPIC,
      priceTinybar: PRICE,
      now,
      lastPass,
      watches: [...live.values()]
        .map((w) => ({
          target: w.target,
          payer: w.payer,
          expires: w.expires,
          daysLeft: Math.max(0, Math.round((Number(w.expires) - now) / 86_400)),
          boughtWith: w.txId,
          toldAbout: told.get(w.target) ?? [],
        }))
        .sort((a, b) => a.target.localeCompare(b.target)),
      note:
        "Reduced from the topic, not from a database. Replay it yourself and you get this list.",
    });
  } catch (err) {
    return json(
      { error: "upstream", message: err instanceof Error ? err.message : String(err) },
      502,
    );
  }
}
