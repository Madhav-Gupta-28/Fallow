import { MAINNET_MIRROR, MirrorClient, TESTNET_MIRROR } from "@fallow/mirror";

/**
 * Booking revenue, as a side effect that is never allowed to fail a response.
 *
 * A caller who has already been charged must get their answer. If this write
 * fails the payment still happened and the chain still records it, so
 * `reconcileCosts`-style reconciliation finds the gap later rather than the
 * money vanishing. That is why every path here returns a value instead of
 * throwing.
 *
 * The signer is imported lazily, inside the function. Importing
 * `@fallow/agent/signer` at module scope would put a key-holding module in the
 * import graph of every route in this app, including the free scan.
 */

export type BookResult =
  | { readonly booked: true; readonly sequenceNumber: number }
  | { readonly booked: false; readonly why: string };

export async function bookRevenue(entry: {
  readonly payer: string;
  /** The amount in the asset's own smallest unit: tinybar for HBAR. */
  readonly amountTinybar: string;
  /**
   * The asset that was paid. `"0.0.0"` is HBAR.
   *
   * It was hardcoded to HBAR while the route it serves quotes two prices, so
   * a USDC sale was recorded as though ten thousand units of a six-decimal
   * token were ten thousand tinybar. Passing it in is the only way the record
   * can be true for both quotes.
   */
  readonly asset?: string;
  readonly what: string;
}): Promise<BookResult> {
  const topicId = process.env["FALLOW_TOPIC_ID"];
  if (!topicId) return { booked: false, why: "FALLOW_TOPIC_ID is not set" };
  if (!process.env["FALLOW_AGENT_KEY"]) return { booked: false, why: "FALLOW_AGENT_KEY is not set" };

  try {
    const [{ AgentSigner }, { Publisher }] = await Promise.all([
      import("@fallow/agent/signer"),
      import("@fallow/agent/publish"),
    ]);
    const network = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";
    const mirror = new MirrorClient({
      base: process.env["FALLOW_MIRROR"] ?? (network === "mainnet" ? MAINNET_MIRROR : TESTNET_MIRROR),
      timeoutMs: 15_000,
      retries: 1,
    });
    const signer = AgentSigner.fromEnv();
    try {
      const publisher = new Publisher({ signer, topicId, mirror });
      const out = await publisher.publish(
        {
          type: "REVENUE",
          ts: String(Math.floor(Date.now() / 1000)),
          payer: entry.payer,
          amountTinybar: entry.amountTinybar,
          asset: entry.asset ?? "0.0.0",
          what: entry.what.slice(0, 200),
        },
        // Recording a sale is always worth one message: it is the evidence for
        // three of the five qualifications.
        { paid: true },
      );
      if (!out.published) return { booked: false, why: out.decision.reason };
      // No fee here: reading it would cost a paid record query worth ~45% of
      // the message. `reconcileCosts` reads every fee from the mirror node.
      return { booked: true, sequenceNumber: out.result.sequenceNumber };
    } finally {
      signer.close();
    }
  } catch (err) {
    return { booked: false, why: err instanceof Error ? err.message : String(err) };
  }
}
