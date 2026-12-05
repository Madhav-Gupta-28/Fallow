import { buildPaidScanServer, contextFor, DEFAULT_ROUTE } from "@fallow/x402/server";
import type { x402HTTPResourceServer } from "@x402/core/server";
import { runScan, ScanFailed } from "@/lib/scan";
import { alreadySettled, recall, remember, scope, tooWeakToBeUnique } from "@/lib/idempotency";
import { bookRevenue } from "@/lib/revenue";
import { tinybarFromEnv, DEFAULT_SCAN_TINYBAR } from "@fallow/agent";

/*
 * Never cached, unlike the pages.
 *
 * Every page in this app is rendered on a revalidate interval, because a
 * figure about a public account is still checkable when it is forty-five
 * seconds old and the page prints the second it was read. No API route that
 * handles money may do that: this one takes a payment, and the pay routes
 * build and verify transactions, where a cached answer is a correctness bug
 * wearing a fast page's clothes.
 */
export const dynamic = "force-dynamic";

/**
 * The paid scan: the same finding set, sold to an agent for $0.01 in HBAR.
 *
 * The order of operations here is the whole replay story. x402 offers an
 * `authorization` flow, where the handler runs and settlement follows, and an
 * `upfront` flow, where settlement comes first. Both rival agents measured in
 * §3.14 chose `authorization` and then had to build application-level replay
 * machinery — a dedup table in one, a five-state machine over SQLite in the
 * other — because work can be done for a payment that never settles.
 *
 * This settles **first**. A replayed payment therefore fails at settlement and
 * no scan is performed, which needs no database at all — and a serverless
 * deployment could not keep one anyway.
 *
 * Booking the revenue is deliberately best-effort and happens last. A paid
 * caller who has already been charged must get their answer even if the
 * bookkeeping write fails; the books reconcile against the chain, so a missed
 * REVENUE record shows up as a gap rather than disappearing.
 */

const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";
const NETWORK = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet"
  ? "hedera:mainnet" as const
  : "hedera:testnet" as const;
const PRICE_TINYBAR = String(tinybarFromEnv("FALLOW_PRICE_TINYBAR", DEFAULT_SCAN_TINYBAR));

let cached: Promise<x402HTTPResourceServer> | null = null;

/** Built once per instance; `initialize()` talks to the facilitator. */
function server(): Promise<x402HTTPResourceServer> {
  if (!AGENT) throw new Error("FALLOW_AGENT_ACCOUNT is not set, so there is nothing to be paid into");
  if (!cached) {
    cached = (async () => {
      const s = buildPaidScanServer({
        payTo: AGENT,
        network: NETWORK,
        priceTinybar: PRICE_TINYBAR,
      });
      await s.initialize();
      return s;
    })();
  }
  return cached;
}

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const asked = decodeURIComponent(id);

  /*
   * A retry is answered before anything is asked of the buyer.
   *
   * This has to come before the 402 is issued, not merely before settlement.
   * A client retrying a lost response starts the whole exchange again — it
   * asks without a payment first — so a check placed after the payment-error
   * return is a check that retry never reaches. Tested against a real pair of
   * mainnet purchases, which is how that was found.
   *
   * The buyer names the request with an Idempotency-Key. If that key has
   * already been served for this id, the answer is handed straight back and
   * no payment is requested at all. Charging twice for one piece of work is
   * the bug four other Hedera sellers shipped this week; the reason it is
   * cheap to avoid here is that a scan costs nothing to keep — it is a figure
   * about a public account, not somebody's prompt.
   */
  const idemKey = req.headers.get("idempotency-key") ?? req.headers.get("Idempotency-Key");
  if (idemKey && tooWeakToBeUnique(idemKey)) {
    /*
     * A key that is not unique is not an idempotency key.
     *
     * This check cannot know who is asking — it runs before any payment, so
     * there is no payer to scope the key to — which means a guessable key
     * would hand one buyer's paid answer to the next caller who guessed it.
     * Refused rather than ignored: ignoring it would quietly take a second
     * payment from the honest caller instead.
     */
    return json(
      {
        error: "weak-idempotency-key",
        message:
          "Idempotency-Key must be unique to this request: at least 16 characters, and not a " +
          "constant like \"1\" or \"test\". A key anyone could guess would hand your paid answer " +
          "to the next caller who guessed it. A UUID is the usual choice.",
      },
      400,
    );
  }
  const idem = idemKey ? scope(idemKey.trim(), asked) : null;
  if (idem) {
    const before = await recall(idem);
    if (before) {
      const body = before.body as Record<string, unknown>;
      return json(
        {
          ...body,
          payment: {
            ...((body["payment"] as Record<string, unknown>) ?? {}),
            settled: true,
            charged: false,
            note:
              "already bought under this Idempotency-Key — no payment was requested and none " +
              "was taken, so you were not charged a second time. The scope, stated rather than " +
              "implied: this is a regional store with a ten-minute life, so a retry routed to " +
              "another region, or arriving after eviction, is asked to pay again. A retry " +
              "carrying the SAME signed payment is safe regardless, because Hedera rejects a " +
              "duplicate transaction id and that is treated as settled.",
            /** `region` = the shared Runtime Cache. `instance` = this process. */
            replayedFrom: before.from,
          },
        },
        200,
      );
    }
  }

  let s: x402HTTPResourceServer;
  try {
    s = await server();
  } catch (err) {
    return json(
      { error: "not-configured", message: err instanceof Error ? err.message : String(err) },
      503,
    );
  }

  const ctx = contextFor(req, DEFAULT_ROUTE);
  const result = await s.processHTTPRequest(ctx);

  if (result.type === "payment-error") {
    // The 402 and its PAYMENT-REQUIRED header, verbatim from the library.
    return json(result.response.body ?? { error: "Payment required" }, result.response.status, result.response.headers);
  }

  if (result.type === "no-payment-required") {
    // Should not happen for this route; if the route config ever stops
    // matching, fail loudly rather than giving the scan away by accident.
    return json({ error: "misconfigured", message: "this route must require payment" }, 500);
  }

  // --- settle BEFORE doing the work, so a replay buys nothing.
  //
  // `processSettlement` returns a SettleResponse extended in place — the
  // fields are at the top level and it carries its own response headers. It
  // does not wrap them, which an earlier version of this file assumed.
  let settlement;
  try {
    settlement = await s.processSettlement(
      result.paymentPayload,
      result.paymentRequirements,
      result.declaredExtensions,
    );
  } catch (err) {
    return json(
      { error: "settlement-failed", message: err instanceof Error ? err.message : String(err) },
      402,
    );
  }
  if (!settlement.success) {
    /*
     * A payment that has already settled is not a failure, it is a retry.
     *
     * This is the half that works across server instances, because the chain
     * is the shared memory rather than this process: a client that re-sends
     * the SAME signed payment is telling us it never saw the answer, and the
     * money has already moved. Refusing it would be keeping both the payment
     * and the goods.
     */
    if (alreadySettled(settlement.errorReason)) {
      try {
        const { blueprint, meta, requests } = await runScan(asked);
        return json(
          {
            asked,
            blueprint,
            read: { ...meta, requests },
            payment: {
              settled: true,
              charged: false,
              note:
                "this payment had already settled, so the scan it bought is returned rather " +
                "than an error; you were not charged again",
            },
          },
          200,
        );
      } catch {
        // fall through to the ordinary failure below
      }
    }

    return json(
      {
        error: "settlement-failed",
        message: settlement.errorReason ?? "the facilitator did not settle this payment",
      },
      402,
      settlement.headers,
    );
  }

  // --- paid for. Now do the work.
  let blueprint;
  let meta;
  try {
    const scan = await runScan(asked);
    blueprint = scan.blueprint;
    meta = scan.meta;
  } catch (err) {
    if (err instanceof ScanFailed) {
      // The caller has paid and the id was not scannable. Say so plainly and
      // keep the payment: the work of resolving the id was done, and refunding
      // would need a second transaction the caller did not ask for.
      return json({ asked, error: err.detail.code, message: err.detail.message, paid: true }, err.detail.status);
    }
    throw err;
  }

  /*
   * What was actually paid, in the asset it was actually paid in.
   *
   * This route quotes two prices and lets the buyer pick — HBAR, and the same
   * price in USDC — and then reported the HBAR one to everybody. A buyer who
   * took the USDC quote got a receipt saying they had sent 19,158,557 tinybar
   * of HBAR, and the REVENUE record written beside it said the same. The
   * first real third-party customer paid in USDC, so that receipt was wrong
   * on the only sale that mattered.
   *
   * `paymentRequirements` is the requirement the SERVER matched the payload
   * against, not the one the payload claims, so it cannot be steered by the
   * caller. `settlement.amount` takes precedence where the scheme reports a
   * settled amount that differs from the authorised one.
   */
  const paidAsset = String(result.paymentRequirements.asset);
  const paidAmount = String(settlement.amount ?? result.paymentRequirements.amount);

  // --- book it. Never fails the response.
  const payer = settlement.payer ?? "unknown";
  const booked = await bookRevenue({
    payer,
    amountTinybar: paidAmount,
    asset: paidAsset,
    what: `paid scan of ${blueprint.id}`,
  });

  const body = {
    asked,
    blueprint,
    read: meta,
    payment: {
      payer,
      // Named for tinybar because that is what it is when the asset is HBAR.
      // For any other asset it is that token's smallest unit, which `asset`
      // identifies — the figure and the thing it counts travel together.
      amountTinybar: paidAmount,
      asset: paidAsset,
      network: NETWORK,
      transaction: settlement.transaction ?? null,
      settled: true,
      charged: true,
    },
    booked,
  };

  // Kept against the key, so the retry above has something to hand back
  // instead of taking a second payment. Stored after the work rather than
  // before it: an answer that was never produced is not one worth replaying.
  //
  // Awaited, not fired and forgotten: a retry can arrive milliseconds later,
  // and a write still in flight is a write that did not happen in time to
  // stop a second charge.
  if (idem) {
    await remember(idem, { body, transaction: settlement.transaction ?? null, payer });
  }

  return json(body, 200, settlement.headers);
}
