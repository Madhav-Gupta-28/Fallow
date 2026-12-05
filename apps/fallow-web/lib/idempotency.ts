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
 * **What this does NOT guarantee, stated plainly because the paragraphs above
 * read as though it did.**
 *
 * `served` is a Map in one process. This deployment is serverless, so a retry
 * that lands on a different instance — or on the same one after it has been
 * recycled — finds an empty Map and asks for payment again. The protection is
 * therefore not "a retry is never charged twice"; it is two narrower things:
 *
 *   1. A retry carrying the **same signed payment** is safe wherever it
 *      lands, and that safety does not come from here. Hedera rejects a
 *      duplicate transaction id itself, the facilitator reports it, and
 *      `alreadySettled` below treats that as settled and serves the answer
 *      without taking anything. That is the robust half.
 *   2. A retry carrying the same key but a **fresh signed payment** is safe
 *      only while the first instance is still warm and holding this Map.
 *      Otherwise the second payment is a real second payment.
 *
 * Closing (2) needs state shared between instances — Vercel KV, Upstash, or
 * any store outside the process. It is deliberately not faked here: a
 * single-process Map described as a cross-instance guarantee is exactly the
 * kind of claim this project exists to catch other people making, and the
 * response note handed to a replayed caller says which of the two happened.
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
const MAX = 256;

const served = new Map<string, Served>();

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

export function recall(k: string): Served | null {
  const hit = served.get(k);
  if (!hit) return null;
  if (Date.now() - hit.at >= TTL_MS) {
    served.delete(k);
    return null;
  }
  // Re-inserting makes the Map's insertion order a recency order, so eviction
  // below drops the least recently used rather than the oldest.
  served.delete(k);
  served.set(k, hit);
  return hit;
}

export function remember(k: string, value: Omit<Served, "at">): void {
  served.set(k, { ...value, at: Date.now() });
  while (served.size > MAX) {
    const oldest = served.keys().next();
    if (oldest.done) break;
    served.delete(oldest.value);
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
