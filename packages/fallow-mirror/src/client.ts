import { MalformedRequest } from "./types.ts";

export type ClientOptions = {
  /** Mirror node base URL, including /api/v1 and no trailing slash. */
  readonly base: string;
  /** Per-request timeout in milliseconds. */
  readonly timeoutMs?: number;
  /** How many times to retry a transient failure. A 400 is never retried. */
  readonly retries?: number;
  /** Injected for tests. Defaults to global fetch. */
  readonly fetchImpl?: typeof fetch;
};

/**
 * A read-only Hedera mirror node client.
 *
 * It exposes GET and nothing else. The signing key lives in another package,
 * so no code reachable from a scan can sign anything.
 */
export class MirrorClient {
  readonly base: string;
  readonly #timeoutMs: number;
  readonly #retries: number;
  readonly #fetch: typeof fetch;
  /** Requests actually sent. Useful for asserting the request budget. */
  requestCount = 0;

  constructor(opts: ClientOptions) {
    this.base = opts.base.replace(/\/+$/, "");
    this.#timeoutMs = opts.timeoutMs ?? 30_000;
    this.#retries = opts.retries ?? 3;
    this.#fetch = opts.fetchImpl ?? fetch;
  }

  /**
   * GET a path. Returns null on 404, throws MalformedRequest on 400.
   *
   * A 404 is an answer — it is how the detector learns what an id is not — so
   * it is a value and not an exception.
   */
  async get<T = unknown>(path: string): Promise<T | null> {
    const url = this.base + (path.startsWith("/") ? path : "/" + path);
    let lastErr: unknown;

    for (let attempt = 0; attempt <= this.#retries; attempt++) {
      this.requestCount++;
      try {
        const res = await this.#fetch(url, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(this.#timeoutMs),
        });
        if (res.status === 404) return null;
        // A 400 means the request is wrong. Retrying a wrong request is a bug
        // that presents as rate limiting. Fail immediately.
        if (res.status === 400) throw new MalformedRequest(path, await res.text());
        if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${path}`);
        return (await res.json()) as T;
      } catch (err) {
        if (err instanceof MalformedRequest) throw err;
        lastErr = err;
        if (attempt === this.#retries) break;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  /** True if the path answers at all. */
  async exists(path: string): Promise<boolean> {
    return (await this.get(path)) !== null;
  }

  /**
   * Follow every `links.next` page and concatenate one field.
   *
   * `maxPages` is a required bound, not an optional one: an unbounded follow
   * against a large collection is how a scan becomes a crawl. If the bound is
   * reached while a next link remains, `truncated` is true and the caller must
   * decide — several figures in this project were wrong because a truncated
   * page set was read as a complete one.
   */
  async paginate<T>(
    firstPath: string,
    field: string,
    maxPages: number,
  ): Promise<{ items: T[]; pages: number; truncated: boolean }> {
    if (!Number.isInteger(maxPages) || maxPages < 1) {
      throw new Error("paginate requires a positive integer maxPages");
    }
    const items: T[] = [];
    let path: string | null = firstPath;
    let pages = 0;

    while (path && pages < maxPages) {
      const body = await this.get<Record<string, unknown>>(path);
      pages++;
      if (!body) break;
      const page = body[field];
      const batch: T[] = Array.isArray(page) ? (page as T[]) : [];
      items.push(...batch);

      // An empty page is the end of the data, whatever the links say.
      //
      // The mirror node emits a `links.next` on a timestamp-paginated
      // collection even when the page it just served was not full, and that
      // link walks backwards in fixed sixty-day windows forever. Following it
      // returns zero rows, then zero rows again, until the page bound runs
      // out. Trusting the link alone therefore cost ten requests where one
      // would do, and — worse — reported `truncated` on a figure that was
      // actually complete, so the agent's own books carried an "at least"
      // caveat they had not earned. /network/nodes terminates properly; the
      // timestamp-keyed collections do not.
      if (batch.length === 0) {
        path = null;
        break;
      }

      const links = body["links"] as { next?: string | null } | undefined;
      const next = links?.next ?? null;
      // The mirror node's next link includes the /api/v1 prefix that base
      // already carries, so strip it rather than doubling it.
      path = next ? next.replace(/^\/api\/v1/, "") : null;
    }
    return { items, pages, truncated: path !== null };
  }
}
