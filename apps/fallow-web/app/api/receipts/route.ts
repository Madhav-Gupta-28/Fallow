import { MAINNET_MIRROR, MirrorClient, TESTNET_MIRROR } from "@fallow/mirror";
import { replayTopic, scanForReceipts } from "@fallow/agent";

export const dynamic = "force-dynamic";

/**
 * What the receipt loop would settle, right now, derived from the chain.
 *
 * Read-only on purpose. Publishing a receipt needs the agent's key, and the
 * deployed server does not have one — so this endpoint reports what is due and
 * the operator's machine publishes it. That split is the useful one for a
 * reader: anybody can check whether a receipt is owed without trusting Fallow,
 * and Fallow cannot quietly decide one is not.
 *
 * There is no daemon. A background watcher cannot run on serverless anyway,
 * and it is not needed: every input is on the chain, so one idempotent pass
 * gives the same answer to whoever asks.
 */
export async function GET() {
  const topicId = process.env["FALLOW_TOPIC_ID"];
  const network = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";
  if (!topicId) {
    return Response.json(
      { network, topicId: null, settleable: [], waiting: [], settled: 0,
        note: "no topic configured yet, so there is nothing to settle" },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const mirror = new MirrorClient({
    base: process.env["FALLOW_MIRROR"] ?? (network === "mainnet" ? MAINNET_MIRROR : TESTNET_MIRROR),
    timeoutMs: 15_000,
    retries: 2,
  });

  try {
    const replay = await replayTopic(mirror, topicId);
    const scan = await scanForReceipts(mirror, replay.records);
    return Response.json(
      {
        network,
        topicId,
        hashscan: `https://hashscan.io/${network}/topic/${topicId}`,
        settled: scan.settled,
        waiting: scan.waiting,
        settleable: scan.settleable.map((s) => ({
          ...s,
          realisedTinybar: s.realisedTinybar.toString(),
        })),
        note:
          "A receipt is only due once a reward landed AFTER the network timestamped the " +
          "finding. Publishing one needs the agent's key, which this server does not hold.",
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    return Response.json(
      { error: "receipts-unavailable", message: err instanceof Error ? err.message : String(err) },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
