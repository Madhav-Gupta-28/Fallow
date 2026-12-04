/**
 * Compute something expensive at most once per window, and once at a time.
 *
 * Every page on this site renders from live reads of Hedera's public mirror
 * node, which is the point — a figure nobody re-checks drifts away from the
 * thing it describes. But "live" need not mean "again, for each visitor". The
 * chain does not change between two people opening the same page a second
 * apart, and a link posted somewhere busy would otherwise mean fifty
 * simultaneous visitors each starting their own walk of a topic.
 *
 * The in-flight promise is the half that matters under load: the fiftieth
 * visitor waits on the first visitor's work rather than starting a fifty-first
 * set of requests against an endpoint that costs Hedera money and charges
 * nobody for it.
 *
 * A rejection is never cached. `inflight` is cleared in `finally` and only a
 * fulfilled value is stored, so a mirror hiccup is retried by the next visitor
 * instead of being served to everyone for the rest of the window.
 */
export function memo<T>(compute: () => Promise<T>, ttlMs: number): () => Promise<T> {
  let hit: { at: number; value: T } | null = null;
  let inflight: Promise<T> | null = null;

  return async function read(): Promise<T> {
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    if (inflight) return inflight;
    inflight = (async () => {
      const value = await compute();
      hit = { at: Date.now(), value };
      return value;
    })();
    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  };
}
