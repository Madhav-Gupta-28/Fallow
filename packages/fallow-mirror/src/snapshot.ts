import { MirrorClient } from "./client.ts";
import type { Detection } from "./detect.ts";
import type {
  AccountRecord, ContractRecord, NetworkSnapshot, NodeRecord, RewardRecord,
  Snapshot, TokenKeys, TopicRecord,
} from "@fallow/core";

/**
 * Build a Snapshot by reading live mainnet, the counterpart to the fixture
 * builder in @fallow/core.
 *
 * Everything here is GET. The assembled Snapshot is a plain object, so the
 * findings @fallow/core derives from it are identical whether it came from the
 * chain or from a recorded fixture, which is the whole point of the split.
 */

/** What the read cost and what it could not reach. Not part of the Snapshot. */
export type ReadMeta = {
  /** Mirror node requests sent to build this snapshot, network reads included. */
  readonly requests: number;
  /** Token associations returned by /accounts/{id}/tokens. */
  readonly tokensFound: number;
  /** How many of those had their /tokens/{id} detail read. */
  readonly tokensChecked: number;
  /** True when /accounts/{id}/tokens had a further page we did not follow. */
  readonly tokenListTruncated: boolean;
};

export type ChainSnapshot = { readonly snapshot: Snapshot; readonly meta: ReadMeta };

/** Hard ceiling on /tokens/{id} detail reads for one scan. See enrichTokens. */
export const DEFAULT_TOKEN_DETAIL_LIMIT = 10;

type RateBody = {
  current_rate?: { cent_equivalent: number; hbar_equivalent: number };
  timestamp?: string;
};

/**
 * Read /network/nodes and /network/exchangerate.
 *
 * The node list paginates at 25 and there are 31 nodes, so maxPages must be
 * above 1 or the reward cap derived from it is silently wrong. Four is asked
 * for rather than two so that the list growing past 75 nodes does not start
 * truncating unnoticed; `rewardCap` in @fallow/core refuses a list that still
 * looks truncated.
 */
export async function networkFromChain(mc: MirrorClient): Promise<NetworkSnapshot> {
  const [nodes, rate] = await Promise.all([
    mc.paginate<NodeRecord>("/network/nodes?limit=25", "nodes", 4),
    mc.get<RateBody>("/network/exchangerate"),
  ]);

  const cur = rate?.current_rate;
  // cent_equivalent / hbar_equivalent is cents per hbar; divide by 100 for USD.
  // Both halves of the ratio are read; neither is assumed to be 30000.
  const usdPerHbar = cur && cur.hbar_equivalent > 0
    ? cur.cent_equivalent / cur.hbar_equivalent / 100
    : 0;

  return {
    nodes: nodes.items,
    nodePages: nodes.pages,
    // The fact, carried through rather than re-guessed downstream.
    nodesTruncated: nodes.truncated,
    usdPerHbar,
    rateTimestamp: rate?.timestamp ?? "0",
  };
}

/**
 * Read everything one account scan needs, then enrich the tokens it holds.
 *
 * The enrichment exists because /accounts/{id}/tokens does NOT return token
 * properties. It returns the association only — automatic_association,
 * balance, created_timestamp, decimals, token_id, freeze_status, kyc_status —
 * with no symbol, no custom_fees, no freeze_key and no wipe_key. The finding
 * catalogue tests exactly those fields, so before this existed the
 * holds-taxed-token and holds-freezable-token findings could never fire on
 * live data: they were unreachable code that the fixtures did not catch,
 * because the one fixture with a token list carries the real association
 * shape and no test covered either finding.
 *
 * Each detail read is one more request, so the count is capped. `meta` reports
 * how many of the holder's tokens were actually checked, and the page says so
 * rather than implying it checked all of them.
 */
export async function snapshotFromChain(
  mc: MirrorClient,
  det: Detection,
  opts: {
    readonly network?: NetworkSnapshot;
    readonly readAt?: string;
    readonly enrichTokens?: number;
  } = {},
): Promise<ChainSnapshot> {
  const before = mc.requestCount;
  const id = det.id;
  const network = opts.network ?? (await networkFromChain(mc));
  const readAt = opts.readAt ?? String(Math.floor(Date.now() / 1000));

  if (det.kind === "token" || det.kind === "nft") {
    // The detector already proved /tokens/{id} answers, but it did not keep the
    // body: Detection carries the kind and not the record, so that what an id
    // IS stays separable from what the scanner then READS.
    const token = await mc.get<TokenKeys>(`/tokens/${id}`);
    return {
      snapshot: { id, kind: det.kind, readAt, network, ...(token ? { token } : {}) },
      meta: { requests: mc.requestCount - before, tokensFound: 0, tokensChecked: 0, tokenListTruncated: false },
    };
  }

  if (det.kind === "topic") {
    const topic = await mc.get<TopicRecord>(`/topics/${id}`);
    return {
      snapshot: { id, kind: det.kind, readAt, network, ...(topic ? { topic } : {}) },
      meta: { requests: mc.requestCount - before, tokensFound: 0, tokensChecked: 0, tokenListTruncated: false },
    };
  }

  /*
   * `transactions=false`, because the embedded transactions are never read.
   *
   * This said `?limit=1` and the comment beside it said `transactions=false`
   * "is a 400 on this endpoint, never a shortcut". That is true of the
   * `/accounts` list and false of `/accounts/{id}`, and the two were
   * conflated — `MalformedRequest` in types.ts has always drawn the
   * distinction correctly. Measured on mainnet: `?limit=1` on
   * `/accounts/0.0.98` is 1,828 bytes and 1.22s, `transactions=false` is 937
   * bytes and 0.45s, and both carry the balance and the staking election this
   * actually reads.
   */
  const [account, rewards, tokens, crypto, tokenAl, nftAl] = await Promise.all([
    mc.get<AccountRecord>(`/accounts/${id}?transactions=false`),
    mc.get<{ rewards?: RewardRecord[] }>(`/accounts/${id}/rewards?limit=5&order=desc`),
    mc.get<{ tokens?: { token_id: string }[]; links?: { next?: string | null } }>(
      `/accounts/${id}/tokens?limit=25`,
    ),
    mc.get<{ allowances?: { spender: string; amount: number | string }[] }>(
      `/accounts/${id}/allowances/crypto?limit=25`,
    ),
    mc.get<{ allowances?: { spender: string; token_id: string; amount: number | string }[] }>(
      `/accounts/${id}/allowances/tokens?limit=25`,
    ),
    mc.get<{ allowances?: { spender: string; token_id: string; approved_for_all?: boolean }[] }>(
      `/accounts/${id}/allowances/nfts?limit=25`,
    ),
  ]);

  // A contract is also an account, so it gets the account reads above AND its
  // own /contracts record, for the admin key the account record never carries.
  const contract = det.kind === "contract"
    ? await mc.get<ContractRecord>(`/contracts/${id}`)
    : null;

  const associations = tokens?.tokens ?? [];
  const limit = opts.enrichTokens ?? DEFAULT_TOKEN_DETAIL_LIMIT;
  const toCheck = associations.slice(0, Math.max(0, limit));
  const details = await Promise.all(
    toCheck.map((t) => mc.get<TokenKeys>(`/tokens/${t.token_id}`)),
  );
  const heldTokens = details.filter((d): d is TokenKeys => d !== null);

  // exactOptionalPropertyTypes is on, so an absent account is omitted rather
  // than set to undefined.
  const snapshot: Snapshot = {
    id,
    kind: det.kind,
    readAt,
    network,
    ...(account ? { account } : {}),
    ...(contract ? { contract } : {}),
    rewards: rewards?.rewards ?? [],
    heldTokens,
    cryptoAllowances: crypto?.allowances ?? [],
    tokenAllowances: tokenAl?.allowances ?? [],
    nftAllowances: nftAl?.allowances ?? [],
  };

  return {
    snapshot,
    meta: {
      requests: mc.requestCount - before,
      tokensFound: associations.length,
      tokensChecked: heldTokens.length,
      tokenListTruncated: Boolean(tokens?.links?.next),
    },
  };
}
