import {
  bestNode, consensusSeconds, forgoneTinybarPerYear, groupDigits, liveNodeIds,
  nodeById, rewardCap, tinybar, toHbar, toUsd, wholeHbar,
} from "./arithmetic.ts";
import type { CostedFinding, Evidence, Finding, FlaggedFinding, InfoFinding, Policy, Snapshot } from "./types.ts";

const ev = (endpoint: string, field: string, value: Evidence["value"]): Evidence => ({ endpoint, field, value });

/**
 * Every defect Fallow can find on an account, priced where the arithmetic
 * holds and flagged where it does not.
 *
 * Pure: the only clock is `snap.readAt`, so one snapshot always yields the
 * same findings.
 */
export function scanAccount(snap: Snapshot, policy: Policy): Finding[] {
  const a = snap.account;
  if (!a) return [];

  const out: Finding[] = [];
  const net = snap.network;
  const cap = rewardCap(net);
  const live = liveNodeIds(net);
  const bal = tinybar(a.balance.balance);
  const balHbar = wholeHbar(bal);
  const rate = net.usdPerHbar;
  const at = `/accounts/${a.account}`;
  // The kind comes from the snapshot, not from this function's name. Hardcoding
  // "account" labelled every finding on a CONTRACT as an account finding, and
  // a caller choosing an encoder by that field would build an
  // AccountUpdateTransaction for a contract — which is not the transaction
  // that sets staking on one. See ARCHITECTURE.md section 16 item 30.
  const kind = snap.kind;

  const costed = (
    f: Omit<CostedFinding, "severity" | "hbarPerYear" | "usdPerYear" | "rateUsed" | "kind" | "readAt" | "oneOff">
      & { tinybarPerYear: bigint; oneOff?: boolean },
  ): CostedFinding => {
    // Destructure the internal tinybar value OUT rather than spreading it in.
    // Spreading put an undeclared bigint on every costed finding, which the
    // type system did not catch and which makes the object unserialisable —
    // so the API would have returned 500 on its first real response.
    const { tinybarPerYear, oneOff, ...rest } = f;
    return {
      ...rest, kind, readAt: snap.readAt, severity: "costed",
      hbarPerYear: toHbar(tinybarPerYear),
      usdPerYear: toUsd(tinybarPerYear, rate),
      rateUsed: rate,
      oneOff: oneOff ?? false,
    };
  };
  const flagged = (f: Omit<FlaggedFinding, "severity" | "kind" | "readAt">): FlaggedFinding =>
    ({ ...f, kind, readAt: snap.readAt, severity: "flagged" });
  const info = (f: Omit<InfoFinding, "severity" | "kind" | "readAt">): InfoFinding =>
    ({ ...f, kind, readAt: snap.readAt, severity: "info" });

  const staked = a.staked_node_id;

  // ---------------------------------------------------------------- staking
  if (staked !== null && staked !== undefined && !live.has(staked)) {
    // Staked to a node that is not in the address book at all.
    const target = bestNode(net, bal, policy);
    const shared: Pick<CostedFinding, "evidence"> = {
      evidence: [
        ev(at, "staked_node_id", staked),
        ev("/network/nodes", `node ${staked} present`, false),
        ev(at, "pending_reward", String(a.pending_reward)),
      ],
    };

    // Costed ONLY if the node is also one measured to accrue exactly zero.
    // Both conditions, so a node returning to the address book stops this
    // being costed without anyone editing a list.
    if (policy.provablyZeroNodes.has(staked)) {
      out.push(costed({
        id: "dead-node-zero",
        title: `Staked to node ${staked}, which no longer exists`,
        detail:
          `This account is staked to node ${staked}. That node is not in Hedera's address ` +
          `book, and every account measured on it has accrued exactly nothing. ` +
          `${groupDigits(Number(balHbar))} HBAR is earning zero. Re-stake to node ` +
          `${target.nodeId}, which ${target.reason}.`,
        ...shared,
        tinybarPerYear: forgoneTinybarPerYear(bal, cap),
        remedy: { op: "set-staked-node", target: a.account, nodeId: target.nodeId },
      }));
    } else {
      out.push(flagged({
        id: "dead-node-unknown",
        title: `Staked to node ${staked}, which is not in the address book`,
        detail:
          `Node ${staked} is absent from Hedera's address book, so this staking election ` +
          `points at nothing current. Accounts on it are accruing something, but not at a ` +
          `rate we can derive, so we will not put a number on it. Re-staking to node ` +
          `${target.nodeId} is safe either way.`,
        whyNotCosted:
          "For this node the implied reward rate cannot be derived: these accounts show a " +
          "balance change with no reward payout, so neither elapsed-time denominator is " +
          "right, and one of them yields a rate above the protocol cap, which is impossible.",
        ...shared,
        remedy: { op: "set-staked-node", target: a.account, nodeId: target.nodeId },
      }));
    }
  } else if (staked === null || staked === undefined) {
    if (a.decline_reward) {
      out.push(info({
        id: "declining-rewards",
        title: "This account has chosen to decline staking rewards",
        detail:
          "decline_reward is set, so not staking is a declared choice rather than an " +
          "oversight. Nothing here is a defect.",
        evidence: [ev(at, "decline_reward", true), ev(at, "staked_node_id", null)],
        remedy: { op: "accept-rewards", target: a.account },
      }));
    } else if (balHbar > 0n) {
      const target = bestNode(net, bal, policy);
      out.push(costed({
        id: "unstaked",
        title: "Not staked, and not declining rewards either",
        detail:
          `${groupDigits(Number(balHbar))} HBAR is sitting unstaked. decline_reward is not ` +
          `set, so these rewards are not being refused — they are simply not being claimed. ` +
          `Stake to node ${target.nodeId}, which ${target.reason}. There is no lock-up, no ` +
          `bonding period and no slashing on Hedera.`,
        evidence: [
          ev(at, "staked_node_id", null),
          ev(at, "decline_reward", false),
          ev(at, "balance.balance", String(bal)),
        ],
        tinybarPerYear: forgoneTinybarPerYear(bal, cap),
        remedy: { op: "set-staked-node", target: a.account, nodeId: target.nodeId },
      }));
    }
  } else {
    const node = nodeById(net, staked);
    if (node && node.reward_rate_start < cap) {
      const shortfall = cap - node.reward_rate_start;
      const target = bestNode(net, bal, policy);
      const pct = ((100 * node.reward_rate_start) / cap).toFixed(1);
      out.push(costed({
        id: "diluted-node",
        title: `Node ${staked} pays ${pct}% of the full reward rate`,
        detail:
          `Node ${staked} has more stake than its cap rewards, so it publishes ` +
          `${node.reward_rate_start} tinybar per hbar per day where the maximum is ${cap}. ` +
          `This account earns ${pct}% of what it could. Re-stake to node ${target.nodeId}, ` +
          `which ${target.reason}.`,
        evidence: [
          ev(at, "staked_node_id", staked),
          ev("/network/nodes", `node ${staked} reward_rate_start`, node.reward_rate_start),
          ev("/network/nodes", "maximum reward_rate_start", cap),
          ev("/network/nodes", `node ${staked} stake_rewarded`, String(tinybar(node.stake_rewarded))),
        ],
        tinybarPerYear: forgoneTinybarPerYear(bal, shortfall),
        remedy: { op: "set-staked-node", target: a.account, nodeId: target.nodeId },
      }));
    }
  }

  // ------------------------------------------------- rewards about to lapse
  const pending = tinybar(a.pending_reward);
  const lastReward = snap.rewards?.[0];
  if (pending > 0n && lastReward) {
    const days = (consensusSeconds(snap.readAt) - consensusSeconds(lastReward.timestamp)) / 86400;
    if (days > policy.pendingLapseAfterDays) {
      out.push(costed({
        id: "pending-will-lapse",
        title: "Uncollected rewards are approaching the point where they lapse",
        detail:
          `${(Number(pending) / 1e8).toFixed(2)} HBAR of reward is pending and the last ` +
          `payout was ${Math.floor(days)} days ago. Hedera stores 365 staking periods, so ` +
          `rewards older than that are gone. Any transaction that changes the balance pays ` +
          `them out; a one tinybar transfer to yourself is enough.`,
        evidence: [
          ev(at, "pending_reward", String(pending)),
          ev(`${at}/rewards`, "most recent payout", lastReward.timestamp),
        ],
        tinybarPerYear: pending,
        oneOff: true,
        remedy: { op: "touch-balance", target: a.account, tinybar: 1 },
      }));
    }
  }

  // ---------------------------------------------------- standing approvals
  for (const al of snap.cryptoAllowances ?? []) {
    out.push(flagged({
      id: "crypto-allowance-open",
      title: `${al.spender} can spend your HBAR without asking again`,
      detail:
        `An outstanding allowance lets ${al.spender} move up to ` +
        `${(Number(tinybar(al.amount)) / 1e8).toFixed(4)} HBAR from this account with no ` +
        `further signature from you. Revoke it by setting the amount to zero.`,
      whyNotCosted:
        "An allowance is an exposure, not a loss. Whether the spender intends to use it is " +
        "not knowable from the ledger, so there is no honest number to put on it.",
      evidence: [
        ev(`${at}/allowances/crypto`, "spender", al.spender),
        ev(`${at}/allowances/crypto`, "amount", String(tinybar(al.amount))),
      ],
      remedy: { op: "revoke-crypto-allowance", target: a.account, spender: al.spender },
    }));
  }
  for (const al of snap.tokenAllowances ?? []) {
    out.push(flagged({
      id: "token-allowance-open",
      title: `${al.spender} can spend your ${al.token_id} without asking again`,
      detail: `An outstanding token allowance for ${al.token_id} is open to ${al.spender}.`,
      whyNotCosted: "An allowance is an exposure, not a loss.",
      evidence: [
        ev(`${at}/allowances/tokens`, "spender", al.spender),
        ev(`${at}/allowances/tokens`, "token_id", al.token_id),
      ],
      remedy: { op: "revoke-token-allowance", target: a.account, spender: al.spender, tokenId: al.token_id },
    }));
  }
  for (const al of snap.nftAllowances ?? []) {
    if (al.approved_for_all !== true) continue;
    out.push(flagged({
      id: "nft-approved-for-all",
      title: `${al.spender} can transfer every ${al.token_id} you own`,
      detail:
        `approved_for_all is set for ${al.token_id}, which covers the whole collection ` +
        `including NFTs you have not bought yet.`,
      whyNotCosted: "An approval is an exposure, not a loss, and an NFT has no ledger price.",
      evidence: [
        ev(`${at}/allowances/nfts`, "spender", al.spender),
        ev(`${at}/allowances/nfts`, "approved_for_all", true),
      ],
      remedy: { op: "revoke-nft-allowance", target: a.account, spender: al.spender, tokenId: al.token_id },
    }));
  }

  // --------------------------------------------------- what the tokens allow
  const feeKind = (t: { custom_fees?: { fractional_fees?: readonly unknown[]; fixed_fees?: readonly unknown[] } }) => {
    const pct = (t.custom_fees?.fractional_fees ?? []).length > 0;
    const flat = (t.custom_fees?.fixed_fees ?? []).length > 0;
    return pct && flat ? "a percentage and a flat fee" : pct ? "a percentage" : flat ? "a flat fee" : null;
  };
  const taxed = (snap.heldTokens ?? []).map((t) => ({ t, how: feeKind(t) })).filter((x) => x.how !== null);
  if (taxed.length > 0) {
    out.push(info({
      id: "holds-taxed-token",
      title: `${taxed.length} token${taxed.length === 1 ? "" : "s"} here charge a fee on every transfer`,
      detail: taxed
        .map((x) => `${x.t.symbol ?? x.t.token_id ?? "a token"} takes ${x.how} on each transfer`)
        .join("; ") + ". Nothing is wrong; you are paying it either way.",
      evidence: taxed.map((x) => ev(`/tokens/${x.t.token_id}`, "custom_fees", x.how!)),
      remedy: null,
    }));
  }
  const seizable = (snap.heldTokens ?? []).filter((t) => t.freeze_key || t.wipe_key);
  if (seizable.length > 0) {
    out.push(info({
      id: "holds-freezable-token",
      title: `${seizable.length} token${seizable.length === 1 ? "" : "s"} here can be frozen or wiped by their issuer`,
      detail:
        seizable.map((t) => t.symbol ?? t.token_id ?? "a token").join(", ") +
        ". These are declared powers on the token, not a prediction that anyone will use them.",
      evidence: seizable.flatMap((t) => [
        ev(`/tokens/${t.token_id}`, "freeze_key", t.freeze_key ? "set" : "none"),
        ev(`/tokens/${t.token_id}`, "wipe_key", t.wipe_key ? "set" : "none"),
      ]),
      remedy: null,
    }));
  }

  return out;
}
