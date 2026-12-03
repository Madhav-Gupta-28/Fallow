import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Probe } from "./detect.ts";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export type Fixture = {
  readonly id: string;
  readonly label: string;
  readonly expected_kind: string;
  readonly captured_at: string;
  readonly source: string;
  readonly responses: Record<string, Record<string, unknown> | null>;
};

export function loadFixture(name: string): Fixture {
  return JSON.parse(readFileSync(join(DIR, name + ".json"), "utf8")) as Fixture;
}

/**
 * The fixtures that describe one ID and its expected kind.
 *
 * Selected by content, not by filename. An earlier version excluded files
 * whose names began with "network", and adding control-group.json then broke
 * the detector tests — a lister that depends on a naming convention breaks
 * every time a new kind of fixture is added.
 */
export function fixtureNames(): string[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .filter((name) => {
      const raw = JSON.parse(readFileSync(join(DIR, name + ".json"), "utf8")) as Record<string, unknown>;
      return typeof raw["expected_kind"] === "string";
    })
    .sort();
}

export function loadNetwork(name = "network"): {
  nodes: { node_id: number; reward_rate_start: number; max_stake: number | string }[];
  node_pages: number;
} {
  return JSON.parse(readFileSync(join(DIR, name + ".json"), "utf8"));
}

/**
 * A Probe backed by a recorded fixture, so the detector can be tested with no
 * network at all. A path the fixture never recorded is a test bug, not a 404,
 * so it throws rather than quietly returning null.
 */
export function fixtureProbe(fx: Fixture): Probe {
  return async (path: string) => {
    if (!(path in fx.responses)) {
      throw new Error(`fixture ${fx.id} has no recorded response for ${path}`);
    }
    return fx.responses[path] ?? null;
  };
}
