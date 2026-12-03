import type { MirrorClient } from "./client.ts";
import { BadId, EVM_ADDRESS_REGEX, HEDERA_ENTITY_ID_REGEX, NotScannable, type Kind } from "./types.ts";

/**
 * Probes one path and reports whether it answered.
 *
 * Injected so the detector can be tested against recorded snapshots with no
 * network. The second element is the body, which the token probe needs in
 * order to tell a fungible token from an NFT collection.
 */
export type Probe = (path: string) => Promise<Record<string, unknown> | null>;

export type Detection = { readonly kind: Kind; readonly id: string; readonly probes: number };

/**
 * Work out what a Hedera id is.
 *
 * The order is fixed and load-bearing. A contract answers BOTH /contracts and
 * /accounts, so /accounts must be probed last; probing it first classifies
 * every contract as an account and scans it with the wrong finding set.
 * Measured against five real mainnet ids — see ARCHITECTURE.md section 3.7.
 *
 * Costs one probe for a contract and four for an account, so the common case
 * is not the cheapest case. That is accepted: a wrong classification is worse
 * than three extra requests against a free endpoint.
 */
export async function detectWith(probe: Probe, rawId: string): Promise<Detection> {
  const id = rawId.trim();
  if (!HEDERA_ENTITY_ID_REGEX.test(id)) throw new BadId(id);

  let probes = 0;
  const hit = async (path: string) => {
    probes++;
    return probe(path);
  };

  // 1. Contract first, because a contract is also an account.
  if (await hit(`/contracts/${id}`)) return { kind: "contract", id, probes };

  // 2. Token, and the `type` field separates a collection from a fungible token.
  const token = await hit(`/tokens/${id}`);
  if (token) {
    const kind: Kind = token["type"] === "NON_FUNGIBLE_UNIQUE" ? "nft" : "token";
    return { kind, id, probes };
  }

  // 3. Topic.
  if (await hit(`/topics/${id}`)) return { kind: "topic", id, probes };

  // 4. Account last.
  if (await hit(`/accounts/${id}`)) return { kind: "account", id, probes };

  // Schedule ids and file ids share the 0.0.N shape and reach here.
  throw new NotScannable(id);
}

/**
 * Resolve an EVM address to a Hedera id, then detect.
 *
 * The mirror node accepts a 0x address on /accounts directly. Never derive a
 * long-zero id by hand: long-zero addresses revert for alias-bearing accounts,
 * as both sender and receiver and as a parameter, not only as a call target.
 * See ARCHITECTURE.md section 3.13 item 7.
 */
export async function detect(client: MirrorClient, rawId: string): Promise<Detection> {
  let id = rawId.trim();

  if (EVM_ADDRESS_REGEX.test(id)) {
    const acct = await client.get<{ account?: string }>(`/accounts/${id}`);
    if (!acct?.account) throw new BadId(rawId);
    id = acct.account;
  }

  return detectWith((path) => client.get<Record<string, unknown>>(path), id);
}
