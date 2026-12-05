import assert from "node:assert/strict";
import test from "node:test";
import {
  alreadySettled, recall, remember, scope, tooWeakToBeUnique, useSharedStore,
} from "./idempotency.ts";

/**
 * The retry that must not be charged twice.
 *
 * This file had no tests at all, and could not have had any: the suite ran
 * `packages/*​/src/*.test.ts`, so every line of the web app — including the
 * one piece of logic that decides whether a buyer pays a second time — was
 * outside it. The glob now reaches here.
 *
 * The regional tier is what these mostly exercise, because it is the new half
 * and the half that can be wrong. The other half is the chain's: a retry
 * carrying the same signed payment is caught by Hedera rejecting a duplicate
 * transaction id, which `alreadySettled` reads.
 */

/** A stand-in for Vercel's Runtime Cache, with the faults a real one has. */
function fakeCache(opts: { failGet?: boolean; failSet?: boolean; evict?: boolean } = {}) {
  const store = new Map<string, string>();
  let gets = 0;
  let sets = 0;
  return {
    store,
    get gets() { return gets; },
    get sets() { return sets; },
    api: {
      async get(key: string) {
        gets++;
        if (opts.failGet) throw new Error("cache unreachable");
        if (opts.evict) return undefined;
        const raw = store.get(key);
        // A real cache round-trips through serialization, which is how a
        // Date or a bigint would quietly stop being one.
        return raw === undefined ? undefined : JSON.parse(raw);
      },
      async set(key: string, value: unknown) {
        sets++;
        if (opts.failSet) throw new Error("cache unreachable");
        store.set(key, JSON.stringify(value));
      },
    },
  };
}

const entry = (payer = "0.0.10890485") => ({
  body: { blueprint: { id: "0.0.8428337" }, payment: { settled: true, charged: true } },
  transaction: "0.0.10890485-1796470554-579430379",
  payer,
});

test("control: a first call is not a replay", async () => {
  const c = fakeCache();
  useSharedStore(c.api);
  assert.equal(await recall(scope("k".repeat(32), "0.0.8428337")), null);
});

test("a retry on THIS instance is served, and never reaches the shared tier", async () => {
  const c = fakeCache();
  useSharedStore(c.api);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");

  await remember(k, entry());
  const before = c.gets;
  const got = await recall(k);

  assert.ok(got, "the process that served it must recognise the retry");
  assert.equal(got.from, "instance");
  assert.equal(got.payer, "0.0.10890485");
  assert.equal(c.gets, before, "an L1 hit should cost no cache read");
});

test("a retry on a COLD instance is served from the region — the whole point", async () => {
  const c = fakeCache();
  useSharedStore(c.api);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");
  await remember(k, entry());

  // A different instance: same shared cache, empty process map.
  useSharedStore(c.api);

  const got = await recall(k);
  assert.ok(got, "this is the case that used to take a second payment");
  assert.equal(got.from, "region");
  assert.equal(got.transaction, "0.0.10890485-1796470554-579430379");
  assert.deepEqual(
    (got.body as { blueprint: unknown }).blueprint,
    { id: "0.0.8428337" },
    "and the body must survive the round trip intact",
  );
});

test("a regional hit is promoted, so repeated retries cost one cache read", async () => {
  const c = fakeCache();
  useSharedStore(c.api);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");
  await remember(k, entry());
  useSharedStore(c.api);

  assert.equal((await recall(k))?.from, "region");
  const after = c.gets;
  assert.equal((await recall(k))?.from, "instance");
  assert.equal((await recall(k))?.from, "instance");
  assert.equal(c.gets, after, "a client retrying five times should not read the cache five times");
});

test("with no shared store at all it degrades to one instance, and says so", async () => {
  useSharedStore(null);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");
  await remember(k, entry());
  assert.equal((await recall(k))?.from, "instance");

  useSharedStore(null);
  assert.equal(await recall(k), null, "a cold instance has nothing, which is the old behaviour");
});

test("an unreachable cache is a miss, never an error on a paid request", async () => {
  const bad = fakeCache({ failGet: true, failSet: true });
  useSharedStore(bad.api);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");

  await assert.doesNotReject(() => remember(k, entry()), "a failed write must not fail the reply");
  useSharedStore(bad.api);
  assert.equal(await recall(k), null, "and a failed read is simply a miss");
});

test("eviction is a miss, not a stale answer", async () => {
  const c = fakeCache({ evict: true });
  useSharedStore(c.api);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");
  await remember(k, entry());
  useSharedStore(c.api);
  assert.equal(await recall(k), null, "an LRU eviction means the buyer pays — honest, not silent");
});

test("the window belongs to this protocol, not to the cache's TTL", async () => {
  const c = fakeCache();
  useSharedStore(c.api);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");

  // A cache that held the entry longer than asked would otherwise extend how
  // long one payment buys an answer for.
  const stale = { ...entry(), at: Date.now() - 11 * 60 * 1000 };
  c.store.set(k, JSON.stringify(stale));
  useSharedStore(c.api);
  c.store.set(k, JSON.stringify(stale));

  assert.equal(await recall(k), null, "past ten minutes it is not a replay whatever the cache says");
});

test("one key cannot buy a different id", async () => {
  const c = fakeCache();
  useSharedStore(c.api);
  const key = "a1b2c3d4e5f6a7b8c9d0";
  await remember(scope(key, "0.0.8428337"), entry());
  useSharedStore(c.api);

  assert.ok(await recall(scope(key, "0.0.8428337")), "the id it was bought for");
  assert.equal(await recall(scope(key, "0.0.2")), null, "and not any other");
});

test("garbage in the shared tier is ignored rather than trusted", async () => {
  const c = fakeCache();
  useSharedStore(c.api);
  const k = scope("a1b2c3d4e5f6a7b8c9d0", "0.0.8428337");

  for (const junk of ["null", '"a string"', "42", "{}", '{"at":"nope","payer":"x","body":1}', '{"at":1,"payer":5}']) {
    c.store.set(k, junk);
    useSharedStore(c.api);
    c.store.set(k, junk);
    assert.equal(await recall(k), null, `${junk} is not a served answer`);
  }
});

test("a weak Idempotency-Key is refused, because refusing is the safe direction", () => {
  // Ignoring a weak key would hand one buyer's paid answer to the next caller
  // who guessed it, or silently take a second payment from the honest one.
  for (const weak of ["1", "test", "abc", "idempotency-key", "short", "aaaaaaaaaaaaaaaaaaaa",
                      "                    ", "0000000000000000", "ababababababababab"]) {
    assert.equal(tooWeakToBeUnique(weak), true, JSON.stringify(weak));
  }
  for (const ok of ["a1b2c3d4e5f6a7b8c9d0", crypto.randomUUID(), "fallow-scan-2026-12-05-x9q2"]) {
    assert.equal(tooWeakToBeUnique(ok), false, JSON.stringify(ok));
  }
});

test("the chain's half: a duplicate payment reads as settled, an unknown error does not", () => {
  for (const reason of ["DUPLICATE_TRANSACTION", "payment already settled",
                        "PAYMENT_ALREADY_SETTLED", "TRANSACTION_EXPIRED"]) {
    assert.equal(alreadySettled(reason), true, reason);
  }
  for (const reason of [null, undefined, "", "INSUFFICIENT_PAYER_BALANCE", "INVALID_SIGNATURE",
                        "network unreachable"]) {
    assert.equal(alreadySettled(reason), false, String(reason));
  }
});
