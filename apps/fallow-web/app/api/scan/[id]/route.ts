import { runScan, ScanFailed } from "@/lib/scan";

export const dynamic = "force-dynamic";

/**
 * The machine-readable free scan.
 *
 * This is the same call the page makes, returned as JSON so a judge can check
 * any figure on the page with curl and nothing else. On day 3 the paid x402
 * endpoint sits beside this one; the free tier stays free, because the scan
 * costs Fallow nothing but GETs against an unmetered endpoint.
 *
 * Nothing here accepts a body, a key or a signature. GET only.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const asked = decodeURIComponent(id);

  try {
    const { blueprint, meta, requests } = await runScan(asked);
    return Response.json(
      { asked, blueprint, read: { ...meta, totalRequests: requests } },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    if (err instanceof ScanFailed) {
      return Response.json(
        { asked, error: err.detail.code, message: err.detail.message },
        { status: err.detail.status, headers: { "cache-control": "no-store" } },
      );
    }
    // Never leak an internal stack to a caller; the message above is always
    // one we wrote ourselves.
    return Response.json(
      { asked, error: "internal", message: "Fallow failed to complete this scan." },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
