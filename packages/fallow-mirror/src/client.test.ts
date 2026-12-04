import { test } from "node:test";
import assert from "node:assert/strict";
import { MirrorClient } from "./client.ts";
import { MalformedRequest } from "./types.ts";

/** A fetch stand-in that records calls and replies from a script. */
function fakeFetch(script: (url: string, n: number) => { status: number; body?: unknown }) {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    const { status, body } = script(url, calls.length);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test("a 400 is never retried, because a malformed request is not transient", async () => {
  // transactions=false is valid on /accounts/{id} and a 400 on /accounts.
  // Retrying it makes a crawler sleep instead of fail, which looks exactly
  // like rate limiting and is not. This cost three stalled crawlers once.
  const { impl, calls } = fakeFetch(() => ({ status: 400, body: { _status: "bad" } }));
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 3 });

  await assert.rejects(() => c.get("/accounts?transactions=false"), MalformedRequest);
  assert.equal(calls.length, 1, "exactly one attempt, no retries");
});

test("a 404 is an answer, not an error", async () => {
  const { impl, calls } = fakeFetch(() => ({ status: 404 }));
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 3 });

  assert.equal(await c.get("/network/nodes?node.id=eq:2"), null);
  assert.equal(calls.length, 1, "a 404 is not retried either");
  assert.equal(await c.exists("/contracts/0.0.1"), false);
});

test("a genuine transient failure is retried, then given up on", async () => {
  const { impl, calls } = fakeFetch((_u, n) =>
    n < 3 ? { status: 503 } : { status: 200, body: { ok: true } },
  );
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl, retries: 3 });

  assert.deepEqual(await c.get("/flaky"), { ok: true });
  assert.equal(calls.length, 3);

  const always = fakeFetch(() => ({ status: 503 }));
  const c2 = new MirrorClient({ base: "https://x/api/v1", fetchImpl: always.impl, retries: 2 });
  await assert.rejects(() => c2.get("/down"));
  assert.equal(always.calls.length, 3, "initial attempt plus two retries");
});

test("pagination strips the /api/v1 prefix the next link repeats", async () => {
  const { impl, calls } = fakeFetch((url) => {
    if (url.endsWith("/items?limit=2")) {
      return { status: 200, body: { items: [1, 2], links: { next: "/api/v1/items?page=2" } } };
    }
    return { status: 200, body: { items: [3], links: { next: null } } };
  });
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl });

  const r = await c.paginate<number>("/items?limit=2", "items", 10);
  assert.deepEqual(r.items, [1, 2, 3]);
  assert.equal(r.pages, 2);
  assert.equal(r.truncated, false);
  // Not https://x/api/v1/api/v1/items — the doubled prefix would 400.
  assert.equal(calls[1], "https://x/api/v1/items?page=2");
});

test("hitting the page bound is reported, never silently treated as complete", async () => {
  // A truncated page set read as a complete one has produced two wrong
  // published figures in this project. The flag exists so a caller cannot
  // make that mistake without ignoring a value.
  const { impl } = fakeFetch(() => ({
    status: 200,
    body: { items: [1], links: { next: "/api/v1/items?page=next" } },
  }));
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl });

  const r = await c.paginate<number>("/items", "items", 3);
  assert.equal(r.pages, 3);
  assert.equal(r.truncated, true, "there was more and the caller must know");
});

test("paginate demands an explicit, positive page bound", async () => {
  const { impl } = fakeFetch(() => ({ status: 200, body: { items: [] } }));
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl });

  for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(() => c.paginate("/items", "items", bad), /positive integer maxPages/);
  }
});

test("the client counts its own requests, so the scan budget can be asserted", async () => {
  const { impl } = fakeFetch(() => ({ status: 200, body: { items: [], links: { next: null } } }));
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl });

  assert.equal(c.requestCount, 0);
  await c.get("/a");
  await c.get("/b");
  assert.equal(c.requestCount, 2);
});

test("a trailing slash on the base URL does not double up", async () => {
  const { impl, calls } = fakeFetch(() => ({ status: 200, body: {} }));
  const c = new MirrorClient({ base: "https://x/api/v1///", fetchImpl: impl });
  await c.get("accounts/0.0.1");
  assert.equal(calls[0], "https://x/api/v1/accounts/0.0.1");
});

test("an empty page ends the walk, however insistent the next link is", async () => {
  // Hedera's mirror node emits a `links.next` on a timestamp-paginated
  // collection even when the page it just served was not full, and that link
  // steps backwards in fixed sixty-day windows for ever. Measured against
  // /transactions for the agent account: page one carried all 18 rows and
  // still offered a next link at `timestamp=lt:` a date before the account
  // existed, and every page after it returned nothing and offered another.
  //
  // Following the link alone therefore spent the whole page budget — ten
  // requests to read eighteen rows — and then reported `truncated`, putting
  // an "at least" caveat on a figure that was complete. The agent's own cost
  // reconciliation was published with that caveat.
  let served = 0;
  const { impl, calls } = fakeFetch((url) => {
    served++;
    if (url.includes("page=")) {
      // Every later page: nothing, and yet another link.
      return { status: 200, body: { items: [], links: { next: `/api/v1/items?page=${served}` } } };
    }
    return { status: 200, body: { items: [1, 2, 3], links: { next: "/api/v1/items?page=1" } } };
  });
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl });

  const r = await c.paginate<number>("/items", "items", 10);
  assert.deepEqual(r.items, [1, 2, 3], "every row is still collected");
  assert.equal(r.pages, 2, "it stops at the first empty page, not at the page bound");
  assert.equal(calls.length, 2, "ten requests to read three rows is the bug this guards");
  assert.equal(
    r.truncated,
    false,
    "nothing was left unread, so the caller must not be told the figure is a floor",
  );
});

test("a short page that is not empty is still followed", async () => {
  // The rule is "no rows means no more data", not "a short page means the
  // end". A collection may legitimately serve fewer rows than the limit and
  // still have more behind it, and stopping there would silently drop them —
  // which is the failure the truncation flag exists to prevent.
  const { impl } = fakeFetch((url) =>
    url.includes("page=2")
      ? { status: 200, body: { items: [9], links: { next: null } } }
      : { status: 200, body: { items: [1], links: { next: "/api/v1/items?page=2" } } },
  );
  const c = new MirrorClient({ base: "https://x/api/v1", fetchImpl: impl });

  const r = await c.paginate<number>("/items?limit=100", "items", 10);
  assert.deepEqual(r.items, [1, 9], "a short page is not an empty one");
  assert.equal(r.truncated, false);
});
