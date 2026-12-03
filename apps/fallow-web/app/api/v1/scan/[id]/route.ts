import { buildPaidScanServer, contextFor, DEFAULT_ROUTE } from "@fallow/x402/server";
import type { x402HTTPResourceServer } from "@x402/core/server";
import { runScan, ScanFailed } from "@/lib/scan";
import { bookRevenue } from "@/lib/revenue";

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
const PRICE_TINYBAR = process.env["FALLOW_PRICE_TINYBAR"] ?? "19158557";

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

  // --- book it. Never fails the response.
  const payer = settlement.payer ?? "unknown";
  const booked = await bookRevenue({
    payer,
    amountTinybar: PRICE_TINYBAR,
    what: `paid scan of ${blueprint.id}`,
  });

  return json(
    {
      asked,
      blueprint,
      read: meta,
      payment: {
        payer,
        amountTinybar: PRICE_TINYBAR,
        asset: "0.0.0",
        network: NETWORK,
        transaction: settlement.transaction ?? null,
        settled: true,
      },
      booked,
    },
    200,
    settlement.headers,
  );
}
