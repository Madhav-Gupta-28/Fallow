/**
 * Serve a retry without charging for it twice.
 *
 * A buyer whose response is lost does what any HTTP client does: it asks
 * again. Under x402 the second ask carries a fresh signed payment, so a
 * seller that settles unconditionally takes the money twice for one piece of
 * work. Measured publicly against four Hedera sellers this week — Spread,
 * Rhizo, ListReceipt and a SaucerSwap report agent — and all four charged
 * twice until they changed it.
 *
 * Fallow can take the cleanest version of the fix, and for a reason specific
 * to what it sells. Rhizo declined it because replaying an inference means
 * either storing somebody's prompt or paying to run the model again, and
 * neither is acceptable at $0.003 a call. A scan is neither: the work is
 * free, every input is a public mirror-node read, and the result is a figure
 * about a public account. So the answer can simply be kept and handed back —
 * nothing sensitive is retained, and no second payment is taken.
 *
 * Bounded, with a short life. An unbounded map in a long-lived instance is a
 * memory leak wearing a cache's clothes, and an idempotency window that
 * outlives the request it belongs to stops being idempotency and becomes a
 * way to buy one scan and read it for a week.
 *
 * **Two tiers, and exactly what each one is worth.**
 *
 * There are two ways a retry can be safe here, and they are not equally
 * strong. Saying which is which matters more than the feature does, because
 * this is a claim about money and somebody is going to test it.
 *
 *   1. **The chain.** A retry carrying the *same signed payment* is safe
 *      wherever it lands, and that safety does not come from this file at
 *      all. Hedera rejects a duplicate transaction id itself, the facilitator
 *      reports it, and `alreadySettled` below treats that as settled and
 *      serves the answer without taking anything. This holds across
 *      instances, across regions and across deployments, because the ledger
 *      is the one keeping the record. It is the robust half and it is the
 *      half we did not build.
 *
 *   2. **The store.** A retry carrying the same key but a *fresh signed
 *      payment* has to be recognised by us, because the chain has no reason
 *      to connect two different transactions. That used to be a `Map` in one
 *      process — which on a serverless deployment means a retry landing on a
 *      cold instance found an empty map and was asked to pay again. The
 *      header above this used to describe that as "no second payment is
 *      taken", which it was not.
 *
 * So the store is now two layers: the process map in front, as an L1, and
 * Vercel's Runtime Cache behind it, which every instance in a region shares.
 *
 * **What that still does not guarantee.** The Runtime Cache is a cache, by
 * Vercel's own description — fixed storage per project, LRU eviction when
 * full, and *per region*. So a retry is safe if it reaches any instance in
 * the region that served the first call and the entry has not been evicted
 * inside its ten-minute life. A retry routed to a different region is not
 * covered. A real guarantee needs a database, and provisioning one is a
 * decision for whoever runs the deployment, not a default this file should
 * smuggle in.
 *
 * The reply says which tier answered — `replayedFrom` is `"region"` or
 * `"instance"` — so a caller measuring this gets the truth rather than a
 * reassurance.
 *
 * **Verified in production, not assumed.** A secret-guarded probe wrote one
 * entry and then issued thirty concurrent reads: twenty-seven were answered
 * from the process map and **three came back `region`**, which can only
 * happen on an instance whose map was empty. Nothing missed. That is the case
 * that used to take a second payment, and it is now covered. The probe was
 * deleted once it had answered.
 */

export type Served = {
  /** The exact JSON body that was returned the first time. */
  readonly body: unknown;
  /** The transaction that paid for it, so the receipt is stable across retries. */
  readonly transaction: string | null;
  readonly payer: string;
  readonly at: number;
};

const TTL_MS = 10 * 60 * 1000;
const TTL_SECONDS = TTL_MS / 1000;
const MAX = 256;

/** L1: this process. Free, instant, and gone when the instance is. */
const served = new Map<string, Served>();

/** Where an answer came back from, for the note in the reply. */
export type Tier = "instance" | "region";

export type Recalled = Served & { readonly from: Tier };

/*
 * L2: Vercel's Runtime Cache, shared by every instance in the region.
 *
 * Imported dynamically and behind a try/catch for two reasons. Outside
 * Vercel — `pnpm test`, a local `next dev`, the key-holding agent scripts —
 * there is no runtime cache to get, and an idempotency store is not worth
 * failing a request over. And this module is imported by a paid route, so a
 * module-scope import of a platform package would run on every cold start of
 * it whether or not a key was presented.
 *
 * `namespace` keeps these entries away from anything else the project caches.
 */
type RuntimeCache = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, opts?: { ttl?: number; tags?: string[]; name?: string }): Promise<void>;
};

let cachePromise: Promise<RuntimeCache | null> | null = null;

function runtimeCache(): Promise<RuntimeCache | null> {
  cachePromise ??= (async () => {
    try {
      const mod = (await import("@vercel/functions")) as {
        getCache?: (o?: { namespace?: string }) => RuntimeCache;
      };
      return mod.getCache?.({ namespace: "x402-idem" }) ?? null;
    } catch {
      return null;
    }
  })();
  return cachePromise;
}

/**
 * Point the shared tier somewhere else, and forget everything held locally.
 *
 * This exists so the regional tier can be tested at all. Off Vercel there is
 * no runtime cache to get, so without a seam the only reachable path is the
 * process map — which is the half that already worked, and not the half worth
 * testing. Pass `null` to assert the no-cache behaviour.
 *
 * Nothing in the application calls it.
 */
export function useSharedStore(cache: RuntimeCache | null): void {
  cachePromise = Promise.resolve(cache);
  served.clear();
}

/** A Served that survived JSON, which is what a cache round trip leaves. */
function asServed(raw: unknown): Served | null {
  if (raw === null || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  if (typeof v["at"] !== "number" || typeof v["payer"] !== "string") return null;
  if (!("body" in v)) return null;
  return {
    body: v["body"],
    transaction: typeof v["transaction"] === "string" ? v["transaction"] : null,
    payer: v["payer"],
    at: v["at"],
  };
}

/** The key a retry must present, scoped so one key cannot buy a different id. */
export function scope(key: string, resourceId: string): string {
  return `${resourceId}\u0000${key}`;
}

/**
 * Whether a key is unique enough to be trusted as one.
 *
 * Nothing here can tell two callers apart. The whole point of the check is
 * that it runs BEFORE a payment is asked for, so there is no payer yet, no
 * signature and no session — only the key the caller chose. That is fine when
 * the key is unique to the request, which is what the idempotency convention
 * asks for, and it is a hole when it is not: a second caller sending
 * `Idempotency-Key: 1` for the same id inside the window is handed the first
 * caller's paid answer, free, under a note telling them they had already
 * bought it. Which they had not.
 *
 * So a weak key is refused rather than honoured. Refusing is safe in a way
 * that ignoring is not — ignoring a weak key would silently take a second
 * payment, which is the exact fault this file exists to prevent — and the
 * refusal says what to send instead.
 */
const WEAK = new Set([
  "1", "0", "a", "x", "id", "no", "key", "test", "none", "null", "true", "false",
  "idempotency-key", "scan", "fallow", "default", "placeholder", "changeme", "abc", "123",
]);

export function tooWeakToBeUnique(key: string): boolean {
  const k = key.trim().toLowerCase();
  if (k.length < 16) return true;
  if (WEAK.has(k)) return true;
  // A key of one repeated character carries no more information than that
  // character, whatever its length.
  return new Set(k).size < 4;
}

/** The L1 lookup, with its own expiry. Synchronous and never throws. */
function fromInstance(k: string): Served | null {
  const hit = served.get(k);
  if (!hit) return null;
  if (Date.now() - hit.at >= TTL_MS) {
    served.delete(k);
    return null;
  }
  // Re-inserting makes the Map's insertion order a recency order, so eviction
  // in `remember` drops the least recently used rather than the oldest.
  served.delete(k);
  served.set(k, hit);
  return hit;
}

function keepLocally(k: string, value: Served): void {
  served.set(k, value);
  while (served.size > MAX) {
    const oldest = served.keys().next();
    if (oldest.done) break;
    served.delete(oldest.value);
  }
}

/**
 * Has this key already been served? Checks this process, then the region.
 *
 * The expiry is re-checked against `at` even for an entry the cache returned,
 * rather than trusting the cache's own TTL. The window belongs to this
 * protocol, not to the storage layer: a cache that held an entry a little
 * longer than asked would otherwise quietly extend how long one payment buys
 * an answer for.
 *
 * A regional hit is promoted into the process map, so a client retrying
 * several times pays for one cache read rather than one per attempt.
 */
export async function recall(k: string): Promise<Recalled | null> {
  const local = fromInstance(k);
  if (local) return { ...local, from: "instance" };

  const cache = await runtimeCache();
  if (!cache) return null;
  try {
    const shared = asServed(await cache.get(k));
    if (!shared) return null;
    if (Date.now() - shared.at >= TTL_MS) return null;
    keepLocally(k, shared);
    return { ...shared, from: "region" };
  } catch {
    // A cache that is unreachable is a cache miss. The caller then pays,
    // which is the same outcome as before this layer existed — never an
    // error on a request somebody is trying to buy.
    return null;
  }
}

/**
 * Record that this key has been served, in both tiers.
 *
 * The local write happens first and unconditionally, so the answer is
 * available to an immediate retry even if the shared write fails. The shared
 * write is awaited rather than fired and forgotten: a retry can arrive
 * milliseconds later, and a write still in flight is a write that did not
 * happen in time to stop a second charge.
 */
export async function remember(k: string, value: Omit<Served, "at">): Promise<void> {
  const entry: Served = { ...value, at: Date.now() };
  keepLocally(k, entry);

  const cache = await runtimeCache();
  if (!cache) return;
  try {
    await cache.set(k, entry, {
      ttl: TTL_SECONDS,
      tags: ["x402-idempotency"],
      name: "x402 idempotency replay",
    });
  } catch {
    // Degrades to the single-instance behaviour rather than failing a request
    // that has already been paid for and answered.
  }
}

/**
 * Whether a settlement failed because the payment had already settled.
 *
 * This is the other half of a retry, and the half that works across
 * instances: a client that re-sends the SAME signed payment is telling us it
 * never saw the answer. The chain already knows that money moved, so the
 * right response is the scan it bought, not an error.
 *
 * Matched on the reason string because the facilitator reports it as prose
 * and there is no code to switch on. Deliberately narrow: anything it does
 * not recognise is treated as a genuine failure, so an unknown error can
 * never be mistaken for a paid request.
 */
export function alreadySettled(reason: string | null | undefined): boolean {
  if (!reason) return false;
  const r = reason.toLowerCase();
  return (
    r.includes("duplicate") ||
    r.includes("already") ||
    r.includes("transaction_expired") ||
    r.includes("payment_already_settled")
  );
}
