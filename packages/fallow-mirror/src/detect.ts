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
 * **Precedence is load-bearing; sequence is not.** A contract answers BOTH
 * /contracts and /accounts, so a contract must win over an account or every
 * contract is scanned with the wrong finding set. Measured against five real
 * mainnet ids — see ARCHITECTURE.md section 3.7.
 *
 * The first version enforced that by asking in order and stopping at the
 * first answer, which cost four sequential round trips for an account — the
 * commonest case. Warm, the mirror node answers in about 50ms and nobody
 * notices; cold, a single probe was measured at 4.3 seconds, and four of
 * those in a row is the lag a first visitor actually experiences.
 *
 * All four questions are now asked at once and the same precedence is applied
 * to the answers, so the classification is identical and the cost is one
 * round trip instead of four. It trades requests for latency: an account
 * still costs four, and a contract now costs four rather than one. Against a
 * free, unmetered endpoint that is the right way round.
 *
 * `probes` therefore counts requests sent, not questions needed.
 */
export async function detectWith(probe: Probe, rawId: string): Promise<Detection> {
  const id = rawId.trim();
  if (!HEDERA_ENTITY_ID_REGEX.test(id)) throw new BadId(id);

  // A 404 is an answer, so a probe resolves to null rather than rejecting.
  // A genuine failure — a timeout, a 500 — must still propagate, otherwise a
  // mirror node having a bad minute would read as "this id is not a contract"
  // and an account would be misclassified rather than the scan refused. So
  // these are awaited together with Promise.all, which rejects on the first
  // real error, and not with allSettled, which would swallow it.
  /*
   * `transactions=false` on the account probe, and it is not cosmetic.
   *
   * `/accounts/{id}` embeds the account's 25 most recent transactions, with
   * full transfer lists, in a response this function reads four fields of.
   * Measured against mainnet: `/accounts/0.0.98` is 21,716 bytes and takes
   * 7.29s, and the same read with `transactions=false` is 937 bytes and
   * 0.45s. Nothing in this codebase has ever read that array. Since the four
   * probes run together, the slowest one is what detection costs, so a
   * well-known account made every scan of it wait seven seconds before any
   * of the real work began.
   *
   * The parameter is valid on `/accounts/{id}` and a 400 on the `/accounts`
   * list — those two were conflated in a comment on the snapshot read, which
   * is why this was left on the table. Verified on both: the list answers 400
   * "Unknown query parameter: transactions", and the single-account form
   * answers 200 with `balance` and `staked_node_id` intact, for plain ids and
   * for 0x addresses alike.
   */
  const [contract, token, topic, account] = await Promise.all([
    probe(`/contracts/${id}`),
    probe(`/tokens/${id}`),
    probe(`/topics/${id}`),
    probe(`/accounts/${id}?transactions=false`),
  ]);
  const probes = 4;

  // 1. Contract first, because a contract is also an account.
  if (contract) return { kind: "contract", id, probes };

  // 2. Token, and the `type` field separates a collection from a fungible token.
  if (token) {
    const kind: Kind = token["type"] === "NON_FUNGIBLE_UNIQUE" ? "nft" : "token";
    return { kind, id, probes };
  }

  // 3. Topic.
  if (topic) return { kind: "topic", id, probes };

  // 4. Account last.
  if (account) return { kind: "account", id, probes };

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
    const acct = await client.get<{ account?: string }>(
      `/accounts/${id}?transactions=false`,
    );
    if (!acct?.account) throw new BadId(rawId);
    id = acct.account;
  }

  return detectWith((path) => client.get<Record<string, unknown>>(path), id);
}
