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
 * Paste an id, get a blueprint. The whole product, in one function.
 *
 * No key, no wallet, no signature, no account of the caller's is touched. It
 * is all GET, which is what makes the free scan free to give away.
 */
export async function runScan(rawId: string): Promise<ScanResult> {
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
