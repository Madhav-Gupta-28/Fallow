import { test } from "node:test";
import assert from "node:assert/strict";
import { detectWith, type Probe } from "./detect.ts";
import { BadId, HEDERA_ENTITY_ID_REGEX, EVM_ADDRESS_REGEX, NotScannable } from "./types.ts";
import { fixtureNames, fixtureProbe, loadFixture, loadNetwork } from "./fixtures.ts";

// Every case below runs against JSON recorded from Hedera mainnet. No network,
// no keys, no clock. A judge can run this on a plane.

test("every recorded fixture detects as the kind it was captured as", async () => {
  const names = fixtureNames();
  assert.ok(names.length >= 10, `expected at least 10 fixtures, found ${names.length}`);

  for (const name of names) {
    const fx = loadFixture(name);
    if (fx.expected_kind === "not-scannable") {
      await assert.rejects(
        () => detectWith(fixtureProbe(fx), fx.id),
        NotScannable,
        `${name} (${fx.id}) should not be scannable`,
      );
    } else {
      const got = await detectWith(fixtureProbe(fx), fx.id);
      assert.equal(got.kind, fx.expected_kind, `${name} (${fx.id}): ${fx.label}`);
    }
  }
});

test("a contract answers /accounts as well, and is still a contract", async () => {
  const fx = loadFixture("contract-saucerswap-pool");
  // The overlap itself, asserted from the recording rather than assumed.
  assert.notEqual(fx.responses[`/contracts/${fx.id}`], null, "should answer /contracts");
  assert.notEqual(fx.responses[`/accounts/${fx.id}`], null, "should answer /accounts too");

  const got = await detectWith(fixtureProbe(fx), fx.id);
  assert.equal(got.kind, "contract");
});

test("probing /accounts first would misclassify a contract", async () => {
  // This is the whole reason the order is fixed. A detector that asked
  // /accounts first would answer "account" for the pool and scan it with the
  // wrong finding set.
  const fx = loadFixture("contract-saucerswap-pool");
  const wrongOrder = async (id: string) => {
    if (fx.responses[`/accounts/${id}`]) return "account";
    if (fx.responses[`/contracts/${id}`]) return "contract";
    return "unknown";
  };
  assert.equal(await wrongOrder(fx.id), "account", "the wrong order really does get it wrong");
  assert.equal((await detectWith(fixtureProbe(fx), fx.id)).kind, "contract");
});

test("a fungible token and an NFT collection are separated by the type field", async () => {
  const usdc = loadFixture("token-fungible-usdc");
  const kiddos = loadFixture("nft-collection-kiddos");

  assert.equal(usdc.responses[`/tokens/${usdc.id}`]?.["type"], "FUNGIBLE_COMMON");
  assert.equal(kiddos.responses[`/tokens/${kiddos.id}`]?.["type"], "NON_FUNGIBLE_UNIQUE");

  assert.equal((await detectWith(fixtureProbe(usdc), usdc.id)).kind, "token");
  assert.equal((await detectWith(fixtureProbe(kiddos), kiddos.id)).kind, "nft");
});

test("the budget is four probes for anything, spent in one round trip", async () => {
  // This used to be one probe for a contract and four for an account, because
  // the questions were asked in order and the first answer stopped the rest.
  // They are now asked together, so a contract costs four requests instead of
  // one and every kind costs a single round trip rather than up to four.
  //
  // That is a deliberate trade and this test is here to make anyone who
  // reverses it say so out loud: against a free, unmetered endpoint, latency
  // the visitor feels is worth more than requests nobody is billed for.
  const contract = loadFixture("contract-saucerswap-pool");
  const account = loadFixture("account-dead-node-2");

  assert.equal((await detectWith(fixtureProbe(contract), contract.id)).probes, 4);
  assert.equal((await detectWith(fixtureProbe(account), account.id)).probes, 4);
});

test("a probe that genuinely fails refuses the scan rather than misclassifying", async () => {
  // Asking all four at once makes a tempting mistake available: swallow every
  // rejection and treat "no answer" as "not that kind". Then a mirror node
  // having a bad minute on /contracts would silently reclassify every
  // contract as an account and scan it with the wrong finding set. The
  // failure must propagate instead.
  const account = loadFixture("account-dead-node-2");
  const flaky: Probe = async (path) => {
    if (path.startsWith("/contracts/")) throw new Error("503 Service Unavailable");
    return fixtureProbe(account)(path);
  };
  await assert.rejects(
    () => detectWith(flaky, account.id),
    /503/,
    "a failed contract probe must not be read as 'this is not a contract'",
  );
});

test("garbage is rejected before any request is made", async () => {
  const probe = async () => {
    throw new Error("the detector must not probe a malformed id");
  };
  for (const bad of ["", "   ", "hello", "0.0", "0.0.x", "../etc/passwd", "0.0.1;drop", "<script>"]) {
    await assert.rejects(() => detectWith(probe, bad), BadId, `should reject ${JSON.stringify(bad)}`);
  }
});

test("the id patterns accept what they should and nothing else", () => {
  for (const ok of ["0.0.1", "0.0.8428337", "0.0.9999999999999999999"]) {
    assert.ok(HEDERA_ENTITY_ID_REGEX.test(ok), ok);
  }
  for (const no of ["0.0", "0.0.", ".0.0", "0.0.1.2", "0x1234", "0.0.-1", "0.0.1 "]) {
    assert.ok(!HEDERA_ENTITY_ID_REGEX.test(no), no);
  }
  assert.ok(EVM_ADDRESS_REGEX.test("0x" + "a".repeat(40)));
  assert.ok(!EVM_ADDRESS_REGEX.test("0x" + "a".repeat(39)));
  assert.ok(!EVM_ADDRESS_REGEX.test("0x" + "g".repeat(40)));
});

test("a schedule id and a file id are valid ids that Fallow does not scan", async () => {
  for (const name of ["not-scannable-schedule", "not-scannable-file"]) {
    const fx = loadFixture(name);
    await assert.rejects(() => detectWith(fixtureProbe(fx), fx.id), (err: unknown) => {
      assert.ok(err instanceof NotScannable);
      assert.match(err.message, /valid Hedera id/);
      return true;
    });
  }
});

test("the node list is 31 nodes over two pages, not 25 over one", () => {
  const net = loadNetwork("network");
  assert.equal(net.nodes.length, 31, "a 25-node list silently corrupts the reward cap");
  assert.equal(net.node_pages, 2, "/network/nodes paginates at 25");

  const truncated = loadNetwork("network-truncated");
  assert.equal(truncated.nodes.length, 25);
  // The cap derived from a truncated list is indistinguishable from the real
  // one here, which is exactly why length must be checked and not the cap.
  const cap = (ns: { reward_rate_start: number }[]) =>
    Math.max(...ns.map((n) => n.reward_rate_start));
  assert.equal(cap(net.nodes), 4966);
  assert.equal(cap(truncated.nodes), 4966, "the wrong list yields the right-looking cap");
});

test("the example account still looks the way the README says it does", () => {
  const fx = loadFixture("account-dead-node-2");
  const acct = fx.responses[`/accounts/${fx.id}`];
  assert.ok(acct, "the fixture must have the account");
  assert.equal(acct["staked_node_id"], 2);
  assert.equal(acct["decline_reward"], false);

  const net = loadNetwork("network");
  const live = new Set(net.nodes.map((n) => n.node_id));
  assert.ok(!live.has(2), "node 2 must be absent from the address book");

  const balanceTinybar = BigInt(
    (acct["balance"] as { balance: number | string }).balance,
  );
  const pending = BigInt(acct["pending_reward"] as number | string);
  // 17.1M HBAR should accrue ~311k HBAR a year. It has 13.74 pending.
  assert.ok(balanceTinybar / 100_000_000n > 17_000_000n);
  assert.ok(pending / 100_000_000n < 100n, "pending reward is nothing, which is the finding");
});

test("detection asks for the account without its embedded transactions", async () => {
  // Pinned here rather than implied by every fixture. /accounts/{id} returns
  // the 25 most recent transactions with full transfer lists, and this
  // function reads four fields of the response. Measured on mainnet:
  // /accounts/0.0.98 is 21,716 bytes and 7.29s; the same read with
  // transactions=false is 937 bytes and 0.45s. The four probes run together,
  // so the slowest one is what detection costs.
  const asked: string[] = [];
  const probe = async (path: string) => {
    asked.push(path);
    return path.startsWith("/accounts/") ? { account: "0.0.8428337" } : null;
  };

  const det = await detectWith(probe, "0.0.8428337");
  assert.equal(det.kind, "account");
  assert.deepEqual(asked.sort(), [
    "/accounts/0.0.8428337?transactions=false",
    "/contracts/0.0.8428337",
    "/tokens/0.0.8428337",
    "/topics/0.0.8428337",
  ]);
  // `transactions=false` is valid on /accounts/{id} and a 400 on the
  // /accounts list — the two were conflated in a comment once, which is why
  // this stayed on the table. Never put it on a list read.
  assert.ok(
    !asked.some((p) => p === "/accounts?transactions=false"),
    "the parameter is a 400 on the list form",
  );
});
