import { MAINNET_MIRROR, MirrorClient } from "@fallow/mirror";

export const dynamic = "force-dynamic";

/**
 * Has a schedule executed yet?
 *
 * The browser asks this rather than trusting its own wallet: a successful EVM
 * call only means the call did not revert, and the thing that matters is
 * whether Hedera ran the scheduled transaction. That is a fact on the chain,
 * and this reads it there.
 */
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const ID = /^\d{1,10}\.\d{1,10}\.\d{1,10}$/;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const asked = decodeURIComponent(id);
  if (!ID.test(asked)) {
    return Response.json({ error: "bad-id" }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  const mirror = new MirrorClient({ base: MIRROR, timeoutMs: 10_000, retries: 1 });
  try {
    const s = await mirror.get<{
      schedule_id?: string;
      executed_timestamp?: string | null;
      deleted?: boolean;
    }>(`/schedules/${asked}`);
    return Response.json(
      {
        id: asked,
        executed: Boolean(s?.executed_timestamp),
        executedAt: s?.executed_timestamp ?? null,
        deleted: Boolean(s?.deleted),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    return Response.json(
      { error: "upstream", message: err instanceof Error ? err.message : String(err) },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
