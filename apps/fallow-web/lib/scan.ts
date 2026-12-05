import {
  BadId, MAINNET_MIRROR, MirrorClient, NotScannable, detect,
  networkFromChain, snapshotFromChain, type ReadMeta,
} from "@fallow/mirror";
import { buildBlueprint, TruncatedNodeList, type Blueprint } from "@fallow/core";

export type ScanResult = {
  readonly blueprint: Blueprint;
  readonly meta: ReadMeta;
  /**
   * Every mirror node request this scan made, detection and the network read
   * included.
   *
   * `meta.requests` counts only the snapshot phase, so reporting that as the
   * cost of a scan understates it: the first version of this page said 6 for
   * a scan that actually sent 13. The page shows this figure instead.
   */
  readonly requests: number;
};

/** Why a scan could not be produced, in a form the page can render plainly. */
export type ScanError =
  | { readonly code: "bad-id"; readonly status: 400; readonly message: string }
  | { readonly code: "not-scannable"; readonly status: 422; readonly message: string }
  | { readonly code: "upstream"; readonly status: 502; readonly message: string };

export class ScanFailed extends Error {
  readonly detail: ScanError;
  constructor(detail: ScanError) {
    super(detail.message);
    this.name = "ScanFailed";
    this.detail = detail;
  }
}

const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;

/**
 * The node list and the exchange rate, cached for 60 seconds.
 *
 * Both are network-wide and identical for every scan, so caching them is what
 * turns a 10-request cold scan into a 7-request warm one. 60 seconds is chosen
 * against the exchange rate, which the network republishes hourly: a stale
 * rate is refused outright by the policy rather than quietly presented, so the
 * cache can only ever be a little behind, never wrong.
 */
let cache: { net: Awaited<ReturnType<typeof networkFromChain>>; at: number } | null = null;

async function network(mc: MirrorClient) {
  if (cache && Date.now() - cache.at < 60_000) return cache.net;
  const net = await networkFromChain(mc);
  cache = { net, at: Date.now() };
  return net;
}

/**
 * The address book, from this cache, for callers outside a scan.
 *
 * `/api/fix` read it with `networkFromChain` on a MirrorClient of its own,
 * which bypassed this cache entirely and paid for the node list and the
 * exchange rate again — three requests — on every click of "Build the fix",
 * and paid for them *after* the scan rather than beside it. Exporting the
 * cached read is the whole fix: the figures are network-wide and identical
 * for every caller, so there was never a reason for a second copy.
 */
export async function readNetwork(): Promise<Awaited<ReturnType<typeof networkFromChain>>> {
  return network(new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 }));
}

/**
 * Scans, held for half a minute.
 *
 * The node list cache above already survives between invocations — a live
 * scan reports 10 mirror requests, not 13 — so the remaining cost is the
 * ten reads themselves, from a function in Virginia, which no amount of
 * local cleverness shortens.
 *
 * What it can avoid is reading the same account twice in the same minute,
 * which is precisely what someone clicking between the examples and back
 * does. Thirty seconds is well under the time any of these findings takes to
 * change: a staking election is a deliberate act, and a reward lands once a
 * day. The page still prints the timestamp it actually read, so a cached
 * answer says when it was true rather than implying it is this instant.
 *
 * Bounded, because a module-level Map in a long-lived instance is a memory
 * leak wearing a cache's clothes.
 */
const SCAN_TTL_MS = 30_000;
const SCAN_CACHE_MAX = 64;
const scans = new Map<string, { at: number; result: ScanResult }>();

function cachedScan(key: string): ScanResult | null {
  const hit = scans.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at >= SCAN_TTL_MS) {
    scans.delete(key);
    return null;
  }
  // Re-inserting makes the Map's insertion order a recency order, so the
  // eviction below drops the least recently used rather than the oldest.
  scans.delete(key);
  scans.set(key, hit);
  return hit.result;
}

function remember(key: string, result: ScanResult): void {
  scans.set(key, { at: Date.now(), result });
  while (scans.size > SCAN_CACHE_MAX) {
    const oldest = scans.keys().next();
    if (oldest.done) break;
    scans.delete(oldest.value);
  }
}

/**
 * Paste an id, get a blueprint. The whole product, in one function.
 *
 * No key, no wallet, no signature, no account of the caller's is touched. It
 * is all GET, which is what makes the free scan free to give away.
 */
export async function runScan(rawId: string): Promise<ScanResult> {
  const key = rawId.trim().toLowerCase();
  const hit = cachedScan(key);
  if (hit) return hit;

  /*
   * One scan at a time per id, not one per caller.
   *
   * The cache above only helps the SECOND caller, and only once the first has
   * finished. Twenty people opening the same link at once all missed it and
   * all started their own walk — thirteen mirror-node requests each, against
   * a public endpoint that costs Hedera money and charges nobody for it, for
   * one answer they were going to share anyway. `lib/memo.ts` has done this
   * for every page on the site since the day the homepage was measured; the
   * scan itself, which is the expensive one, did not.
   *
   * A rejection is never shared beyond the callers already waiting: the entry
   * is cleared in `finally` and only a fulfilled result is cached, so a mirror
   * hiccup is retried by the next visitor rather than served to everybody for
   * the next thirty seconds.
   */
  const running = inflight.get(key);
  if (running) return running;

  const work = (async () => {
    const fresh = await readScan(rawId);
    remember(key, fresh);
    return fresh;
  })();
  inflight.set(key, work);
  try {
    return await work;
  } finally {
    inflight.delete(key);
  }
}

const inflight = new Map<string, Promise<ScanResult>>();

async function readScan(rawId: string): Promise<ScanResult> {
  const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });

  // What the id is, and what the network looks like, are independent
  // questions, so they are asked at the same time rather than one after the
  // other. The network read is usually already cached and free; when it is
  // not, this hides it entirely behind detection.
  //
  // The rejection is parked with a no-op catch and re-awaited below. Without
  // that, a network read that fails before `detect` finishes is an unhandled
  // rejection, which in Node is fatal — the process exits and the visitor
  // gets no page at all rather than a 502 explaining itself.
  const netPromise = network(mc);
  netPromise.catch(() => {});

  let det;
  try {
    det = await detect(mc, rawId);
  } catch (err) {
    if (err instanceof BadId) {
      throw new ScanFailed({
        code: "bad-id", status: 400,
        message: `${JSON.stringify(rawId.slice(0, 40))} is not a Hedera id. Try a shard.realm.num like 0.0.8428337, or a 0x address.`,
      });
    }
    if (err instanceof NotScannable) {
      throw new ScanFailed({
        code: "not-scannable", status: 422,
        message: `${rawId} is a real Hedera id, but it is not an account, token, contract or topic. Schedule ids and file ids look the same and are not scannable.`,
      });
    }
    throw new ScanFailed({ code: "upstream", status: 502, message: describe(err) });
  }

  try {
    const net = await netPromise;
    const { snapshot, meta } = await snapshotFromChain(mc, det, { network: net });
    return { blueprint: buildBlueprint(snapshot), meta, requests: mc.requestCount };
  } catch (err) {
    if (err instanceof TruncatedNodeList) {
      // The reward cap would be derived from a short list, so every figure
      // below it would be wrong. Refusing is the only safe answer.
      throw new ScanFailed({ code: "upstream", status: 502, message: err.message });
    }
    throw new ScanFailed({ code: "upstream", status: 502, message: describe(err) });
  }
}

const describe = (err: unknown) =>
  `The Hedera mirror node did not answer: ${err instanceof Error ? err.message : String(err)}`;
