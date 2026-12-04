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
