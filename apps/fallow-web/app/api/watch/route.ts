import {
  activeWatches, findWatchSales, replayTopic, scheduleWatchTerms, tinybarFromEnv,
  watchesAlreadyRecorded, DEFAULT_WATCH_TINYBAR,
} from "@fallow/agent";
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
const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const PRICE = tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR);

const json = (b: unknown, status = 200) =>
  Response.json(b, { status, headers: { "cache-control": "no-store" } });

export async function GET() {
  // String, not the bigint: JSON.stringify throws on a BigInt, and this
  // route answered 502 for exactly that reason the moment the price stopped
  // being read as a string.
  if (!TOPIC) {
    return json({ live: false, watches: [], priceTinybar: String(PRICE), topicId: null });
  }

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

    /*
     * What has been paid for and not yet written down.
     *
     * A buyer whose payment is on the chain and whose record is not yet on
     * the topic is owed checks, and showing nothing until a key-holder's pass
     * runs makes a real wait indistinguishable from a failure. The same rule
     * the agent uses decides what counts, so this list and the record it is
     * waiting for cannot describe different purchases.
     */
    const pending: {
      target: string;
      payer: string;
      expires: string;
      daysLeft: number;
      boughtWith: string;
      boundBy: "memo" | "amount";
    }[] = [];
    if (AGENT) {
      const recorded = watchesAlreadyRecorded(replay.records);
      const sales = await findWatchSales(mc, AGENT, PRICE, recorded);
      // Terms stack, and the arithmetic is the agent's own rather than a
      // second copy of it: see scheduleWatchTerms.
      for (const sale of scheduleWatchTerms(replay.records, sales)) {
        if (sale.expires <= now) continue;
        pending.push({
          target: sale.target,
          payer: sale.payer,
          expires: String(sale.expires),
          daysLeft: Math.max(0, Math.round((sale.expires - now) / 86_400)),
          boughtWith: sale.txId,
          boundBy: sale.boundBy,
        });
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
      priceTinybar: String(PRICE),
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
          /** On the topic, which is the record. */
          pending: false,
        }))
        .sort((a, b) => a.target.localeCompare(b.target)),
      /*
       * Payments the topic has not acknowledged yet, read straight off the
       * mirror node by the same rule the agent will apply to them.
       *
       * Kept in a separate field rather than mixed into `watches`, because
       * these two are not the same kind of fact: one is the agent's signed
       * acknowledgement on a public topic, the other is a transfer that
       * implies one is owed. The page shows both and labels which is which;
       * so does this.
       */
      awaitingRecord: pending,
      note:
        "`watches` is reduced from the topic, not from a database — replay it yourself and " +
        "you get the same list. `awaitingRecord` is read from the mirror node instead: " +
        "payments that bought a watch and have no WATCH record yet, because this deployment " +
        "holds no agent key and cannot write one.",
    });
  } catch (err) {
    return json(
      { error: "upstream", message: err instanceof Error ? err.message : String(err) },
      502,
    );
  }
}
