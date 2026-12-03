import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ContractRecord, Kind, NetworkSnapshot, Snapshot, TokenKeys, TopicRecord } from "./types.ts";

/**
 * Build a Snapshot from a recorded @fallow/mirror fixture.
 *
 * This lives in the core package so its tests can run with nothing installed.
 * It reads JSON off disk, which is the only I/O in this package and is test
 * scaffolding, not part of the scan path.
 */
const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)), "..", "..", "fallow-mirror", "fixtures",
);

type RawFixture = {
  id: string; label: string; expected_kind: string; captured_at: string;
  responses: Record<string, Record<string, unknown> | null>;
};

export function fixtureFile(name: string): RawFixture {
  return JSON.parse(readFileSync(join(FIXTURES, name + ".json"), "utf8")) as RawFixture;
}

/** Fixtures that describe one ID and its kind. Selected by content, not name. */
export function fixtureList(): string[] {
  return readdirSync(FIXTURES)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .filter((name) => {
      const raw = JSON.parse(readFileSync(join(FIXTURES, name + ".json"), "utf8")) as Record<string, unknown>;
      return typeof raw["expected_kind"] === "string";
    })
    .sort();
}

export function networkFixture(name = "network"): NetworkSnapshot {
  const raw = JSON.parse(readFileSync(join(FIXTURES, name + ".json"), "utf8"));
  const cur = raw.exchangerate?.current_rate;
  return {
    nodes: raw.nodes,
    nodePages: raw.node_pages,
    // Recorded fixtures state it; the truncated fixture is the one that was
    // captured with a next link still outstanding.
    nodesTruncated: raw.nodes_truncated === true,
    usdPerHbar: cur ? cur.cent_equivalent / cur.hbar_equivalent / 100 : 0.048099,
    rateTimestamp: raw.exchangerate?.timestamp ?? "0",
  };
}

const arr = <T>(v: unknown, key: string): readonly T[] =>
  (v && typeof v === "object" && Array.isArray((v as Record<string, unknown>)[key])
    ? ((v as Record<string, unknown>)[key] as T[]) : []);

export function snapshotFromFixture(
  name: string,
  opts: { network?: NetworkSnapshot; readAt?: string } = {},
): Snapshot {
  const fx = fixtureFile(name);
  const net = opts.network ?? networkFixture();
  const id = fx.id;
  const r = fx.responses;
  const kind = fx.expected_kind as Kind;

  // The recorded fixtures already contain /tokens/{id}, /contracts/{id} and
  // /topics/{id} for the ids that have them, so the token, NFT, contract and
  // topic finding sets are testable offline from the same captures.
  const token = (r[`/tokens/${id}`] ?? undefined) as TokenKeys | undefined;
  const contract = (r[`/contracts/${id}`] ?? undefined) as ContractRecord | undefined;
  const topic = (r[`/topics/${id}`] ?? undefined) as TopicRecord | undefined;

  return {
    id,
    kind,
    ...(token ? { token } : {}),
    ...(contract ? { contract } : {}),
    ...(topic ? { topic } : {}),
    // Use the capture time, not the current clock, so a fixture's findings
    // never change with the date the test is run.
    readAt: opts.readAt ?? String(Date.parse(fx.captured_at) / 1000),
    network: net,
    account: (r[`/accounts/${id}`] ?? undefined) as Snapshot["account"],
    rewards: arr(r[`/accounts/${id}/rewards?limit=5&order=desc`], "rewards"),
    heldTokens: arr(r[`/accounts/${id}/tokens?limit=25`], "tokens"),
    cryptoAllowances: arr(r[`/accounts/${id}/allowances/crypto?limit=25`], "allowances"),
    tokenAllowances: arr(r[`/accounts/${id}/allowances/tokens?limit=25`], "allowances"),
    nftAllowances: arr(r[`/accounts/${id}/allowances/nfts?limit=25`], "allowances"),
  };
}
