import { addFractions, percentString, type Fraction } from "./arithmetic.ts";
import type {
  Evidence, Finding, FlaggedFinding, FractionalFee, InfoFinding, Kind,
  RoyaltyFee, Snapshot, TokenKeys,
} from "./types.ts";

/**
 * Findings for the things that are not accounts: fungible tokens, NFT
 * collections, contracts and topics.
 *
 * None of these is costed, and that is the honest answer rather than a gap. A
 * token's freeze key is a power the issuer holds, not a loss anybody has
 * taken; pricing it would mean guessing at intent. So they are `flagged` with
 * a reason, or `info` where nothing is even wrong. The one costed finding that
 * touches a contract is the staking one, and it comes from the account
 * catalogue, because a contract holding HBAR has exactly that defect.
 */

const ev = (endpoint: string, field: string, value: Evidence["value"]): Evidence => ({ endpoint, field, value });
const set = (k: unknown) => (k ? "set" : "none");

function make(snap: Snapshot) {
  const kind: Kind = snap.kind;
  return {
    flagged: (f: Omit<FlaggedFinding, "severity" | "kind" | "readAt">): FlaggedFinding =>
      ({ ...f, kind, readAt: snap.readAt, severity: "flagged" }),
    info: (f: Omit<InfoFinding, "severity" | "kind" | "readAt">): InfoFinding =>
      ({ ...f, kind, readAt: snap.readAt, severity: "info" }),
  };
}

const pct = (a?: { numerator?: number; denominator?: number }) => {
  const n = a?.numerator, d = a?.denominator;
  if (typeof n !== "number" || typeof d !== "number" || d === 0) return null;
  return { n, d, text: `${percentString({ n: BigInt(n), d: BigInt(d) })}%` };
};

/**
 * Sum several on-chain fractions exactly.
 *
 * A token may charge any number of separate percentage fees and they all come
 * off the same transfer, so the number a holder needs is the TOTAL. Reporting
 * them one card at a time was the first version of this and it was wrong twice
 * over: it never stated the total — `MOUTH` (`0.0.4929186`) charges six fees
 * adding to 6.001% and the page showed six cards and no sum — and because the
 * catalogue id is a finding TYPE, six findings shared one id.
 */
const sumFractions = (fs: readonly { amount?: { numerator?: number; denominator?: number } }[]) => {
  let total: Fraction = { n: 0n, d: 1n };
  let counted = 0;
  for (const f of fs) {
    const p = pct(f.amount);
    if (!p) continue;
    total = addFractions(total, { n: BigInt(p.n), d: BigInt(p.d) });
    counted++;
  }
  return { total, counted };
};

const label = (t: TokenKeys) => t.symbol || t.name || t.token_id || "this token";

/** Powers an issuer holds over a token, reported for both token kinds. */
function issuerPowers(snap: Snapshot, t: TokenKeys, at: string): Finding[] {
  const { flagged } = make(snap);
  const out: Finding[] = [];
  const name = label(t);

  if (t.freeze_key) {
    out.push(flagged({
      id: "can-freeze",
      title: `The issuer can freeze ${name} in your account`,
      detail:
        `A freeze key is set on ${name}. The issuer can stop this token moving out of any ` +
        `account, including yours, without asking anyone.`,
      whyNotCosted:
        "A freeze key is a power, not an event. Nothing has been lost, and whether the " +
        "issuer will ever use it is not knowable from the ledger.",
      evidence: [ev(at, "freeze_key", set(t.freeze_key))],
      remedy: null,
    }));
  }
  if (t.wipe_key) {
    out.push(flagged({
      id: t.type === "NON_FUNGIBLE_UNIQUE" ? "can-wipe-nft" : "can-wipe",
      title: `The issuer can destroy ${name} that you already hold`,
      detail:
        `A wipe key is set on ${name}. It lets the issuer remove the token from a holder's ` +
        `account outright, not merely stop it moving.`,
      whyNotCosted: "A wipe key is a power, not an event, and an unexercised power has no price.",
      evidence: [ev(at, "wipe_key", set(t.wipe_key))],
      remedy: null,
    }));
  }
  if (t.pause_key) {
    out.push(flagged({
      id: "can-pause",
      title: `The issuer can halt all transfers of ${name}`,
      detail: `A pause key is set on ${name}, which stops the token moving for everybody at once.`,
      whyNotCosted: "A pause key is a power, not an event.",
      evidence: [ev(at, "pause_key", set(t.pause_key))],
      remedy: null,
    }));
  }
  return out;
}

/** Fungible token findings. */
export function scanToken(snap: Snapshot): Finding[] {
  const t = snap.token;
  if (!t) return [];
  const { flagged, info } = make(snap);
  const at = `/tokens/${t.token_id ?? snap.id}`;
  const out: Finding[] = [];
  const name = label(t);

  const frac = t.custom_fees?.fractional_fees ?? [];
  const fixed = t.custom_fees?.fixed_fees ?? [];

  const pctFees = sumFractions(frac);
  if (pctFees.counted > 0) {
    const totalText = percentString(pctFees.total);
    const capped = frac.filter((f): f is FractionalFee & { maximum: number } =>
      typeof f.maximum === "number" && f.maximum > 0);
    out.push(info({
      id: "transfer-tax-pct",
      title: `${name} takes ${totalText}% of every transfer`,
      detail:
        (pctFees.counted === 1
          ? `A percentage fee is charged on each transfer of ${name}.`
          : `${pctFees.counted} separate percentage fees are charged on each transfer of ` +
            `${name}, to ${new Set(frac.map((f) => f.collector_account_id).filter(Boolean)).size} ` +
            `collectors, and they all come off the same transfer — so the number that matters ` +
            `is the total, ${totalText}%.`) +
        (capped.length > 0
          ? ` ${capped.length} of them is capped, so above a certain size the effective ` +
            `percentage falls below ${totalText}%.`
          : "") +
        ` Nothing here is broken; you pay it on every move.`,
      evidence: [
        ev(at, "custom_fees.fractional_fees length", frac.length),
        ev(at, "sum of fractional fees", `${totalText}% (${pctFees.total.n}/${pctFees.total.d})`),
        ...frac.flatMap((f, i) => {
          const p = pct(f.amount);
          return p
            ? [ev(at, `fractional_fees[${i}]`, `${p.n}/${p.d} = ${p.text} to ${f.collector_account_id ?? "?"}`)]
            : [];
        }),
      ],
      remedy: null,
    }));
  }

  const flat = fixed.filter((f) => typeof f.amount === "number" && f.amount > 0);
  if (flat.length > 0) {
    const byAsset = new Map<string, number>();
    for (const f of flat) {
      const asset = f.denominating_token_id ?? "HBAR (tinybar)";
      byAsset.set(asset, (byAsset.get(asset) ?? 0) + (f.amount as number));
    }
    const summary = [...byAsset].map(([a, v]) => `${v} of ${a}`).join(", ");
    out.push(info({
      id: "transfer-tax-flat",
      title: `${name} takes a flat fee on every transfer, whatever the size`,
      detail:
        `${flat.length === 1 ? "A fixed fee" : `${flat.length} fixed fees`} totalling ` +
        `${summary} ${flat.length === 1 ? "is" : "are"} charged on each transfer of ${name}, ` +
        `regardless of amount. On a small transfer that is a large percentage, and unlike a ` +
        `percentage fee it does not scale down.`,
      evidence: [
        ev(at, "custom_fees.fixed_fees length", flat.length),
        ev(at, "sum of fixed fees", summary),
        ...flat.map((f, i) =>
          ev(at, `fixed_fees[${i}]`,
            `${f.amount} of ${f.denominating_token_id ?? "HBAR (tinybar)"} to ${f.collector_account_id ?? "?"}`)),
      ],
      remedy: null,
    }));
  }

  if (t.fee_schedule_key && (frac.length > 0 || fixed.length > 0)) {
    out.push(flagged({
      id: "tax-is-raisable",
      title: `The fee on ${name} can be raised without your consent`,
      detail:
        `${name} charges a transfer fee and also has a fee schedule key, so the issuer can ` +
        `change that fee at any time. The fee you checked is not the fee you are promised.`,
      whyNotCosted:
        "The current fee is knowable and the future fee is not, so any number here would be " +
        "a guess about the issuer's intentions.",
      evidence: [
        ev(at, "fee_schedule_key", set(t.fee_schedule_key)),
        ev(at, "custom_fees present", frac.length + fixed.length),
      ],
      remedy: null,
    }));
  }

  out.push(...issuerPowers(snap, t, at));

  if (t.admin_key) {
    // Not in the catalogue as first written: the fungible table had no
    // admin-key row while the NFT table did. It is the same power for the same
    // reason — an admin key lets the issuer add a wipe or freeze key that is
    // not there today — so a fungible holder was being told less than an NFT
    // holder about an identical risk. USDC is the example: admin_key set,
    // wipe_key absent, and the first can produce the second.
    out.push(flagged({
      id: "token-reconfigurable",
      title: `${name} can be reconfigured by its admin`,
      detail:
        `An admin key is set on ${name}. The issuer can change the token's properties, ` +
        `including adding powers it does not have today — a wipe key, for instance, where ` +
        `there is none now.`,
      whyNotCosted:
        "An admin key is a power over the token's future configuration, and no number can be " +
        "put on a change that has not happened.",
      evidence: [ev(at, "admin_key", set(t.admin_key))],
      remedy: null,
    }));
  }

  if (t.supply_key && t.supply_type === "INFINITE") {
    out.push(flagged({
      id: "supply-unbounded",
      title: `More ${name} can be minted without limit`,
      detail:
        `The supply type is INFINITE and a supply key is set, so the issuer can mint ` +
        `additional ${name} at will. Your share of the total is not fixed.`,
      whyNotCosted:
        "Dilution depends on how much is minted and when, neither of which is on the ledger " +
        "yet. The power is the finding.",
      evidence: [
        ev(at, "supply_type", t.supply_type),
        ev(at, "supply_key", set(t.supply_key)),
      ],
      remedy: null,
    }));
  }
  return out;
}

/** NFT collection findings. */
export function scanNft(snap: Snapshot): Finding[] {
  const t = snap.token;
  if (!t) return [];
  const { flagged, info } = make(snap);
  const at = `/tokens/${t.token_id ?? snap.id}`;
  const out: Finding[] = [];
  const name = label(t);
  const royalties = t.custom_fees?.royalty_fees ?? [];

  const roy = sumFractions(royalties);
  if (roy.counted > 0) {
    const totalText = percentString(roy.total);
    out.push(info({
      id: "royalty",
      title: `${name} pays a ${totalText}% royalty on every sale`,
      detail:
        (roy.counted === 1
          ? `A royalty goes to ${royalties[0]?.collector_account_id ?? "the collector"} on each ` +
            `transfer that carries value.`
          : `${roy.counted} separate royalties are charged on each transfer that carries ` +
            `value, totalling ${totalText}%.`),
      evidence: [
        ev(at, "custom_fees.royalty_fees length", royalties.length),
        ev(at, "sum of royalty fees", `${totalText}% (${roy.total.n}/${roy.total.d})`),
        ...royalties.flatMap((r, i) => {
          const p = pct(r.amount);
          return p
            ? [ev(at, `royalty_fees[${i}]`, `${p.n}/${p.d} = ${p.text} to ${r.collector_account_id ?? "?"}`)]
            : [];
        }),
      ],
      remedy: null,
    }));
  }

  const noFallback = royalties.filter((r: RoyaltyFee) =>
    r.fallback_fee === null || r.fallback_fee === undefined);
  if (noFallback.length > 0) {
    out.push(info({
      id: "royalty-no-fallback",
      title: `A zero-price transfer of ${name} pays no royalty at all`,
      detail:
        `${noFallback.length === royalties.length ? "No royalty on this collection has" : `${noFallback.length} of the royalties has`} ` +
        `a fallback fee, so a transfer carrying no fungible value pays nothing. That is a ` +
        `finding in the opposite direction: the royalty is avoidable by moving the NFT as a ` +
        `gift and settling elsewhere.`,
      evidence: noFallback.map((_r, i) =>
        ev(at, `royalty_fees[${i}].fallback_fee`, null)),
      remedy: null,
    }));
  }

  if (t.fee_schedule_key && royalties.length > 0) {
    out.push(flagged({
      id: "royalty-is-raisable",
      title: `The royalty on ${name} can be changed by the issuer`,
      detail:
        `${name} has a royalty and a fee schedule key, so the rate can be altered after you buy.`,
      whyNotCosted: "A future royalty is not on the ledger. The power to set it is.",
      evidence: [
        ev(at, "fee_schedule_key", set(t.fee_schedule_key)),
        ev(at, "custom_fees.royalty_fees length", royalties.length),
      ],
      remedy: null,
    }));
  }

  if (t.admin_key) {
    out.push(flagged({
      id: "collection-reconfigurable",
      title: `${name} can be reconfigured by its admin`,
      detail:
        `An admin key is set, so the collection's own properties — including which of the ` +
        `other keys exist — can be changed after you hold one.`,
      whyNotCosted: "An admin key is a power over the future, and the future is not measurable.",
      evidence: [ev(at, "admin_key", set(t.admin_key))],
      remedy: null,
    }));
  }

  out.push(...issuerPowers(snap, t, at));
  return out;
}

/**
 * Contract findings, beyond the staking defect it shares with an account.
 *
 * The staking findings come from the account catalogue and are labelled
 * `kind: "contract"`, because the transaction that fixes them on a contract is
 * `ContractUpdate` and not `AccountUpdate`.
 */
export function scanContract(snap: Snapshot): Finding[] {
  const c = snap.contract;
  const { flagged, info } = make(snap);
  const out: Finding[] = [];
  const at = `/contracts/${snap.id}`;

  if (c?.admin_key) {
    out.push(flagged({
      id: "contract-mutable-admin",
      title: "This contract can still be changed by its admin",
      detail:
        "An admin key is set on the contract, so its properties can be updated. Code you " +
        "read today is not necessarily the code that runs tomorrow.",
      whyNotCosted:
        "Whether the admin will change anything, and to what, is not on the ledger. The " +
        "retained power is the finding.",
      evidence: [ev(at, "admin_key", set(c.admin_key))],
      remedy: null,
    }));
  }

  if (snap.account) {
    const bal = snap.account.balance.balance;
    out.push(info({
      id: "contract-is-also-account",
      title: "This contract is also an account, and holds HBAR",
      detail:
        `A contract answers /accounts as well as /contracts, and it has its own balance and ` +
        `its own staking election. This one holds ${String(bal)} tinybar and is ` +
        `${snap.account.staked_node_id === null ? "not staked" : `staked to node ${snap.account.staked_node_id}`}. ` +
        `Almost nothing looks at this.`,
      evidence: [
        ev(`/accounts/${snap.id}`, "balance.balance", String(bal)),
        ev(`/accounts/${snap.id}`, "staked_node_id", snap.account.staked_node_id),
      ],
      remedy: null,
    }));
  }
  return out;
}

/** Topic findings. */
export function scanTopic(snap: Snapshot): Finding[] {
  const t = snap.topic;
  if (!t) return [];
  const { info } = make(snap);
  const at = `/topics/${t.topic_id ?? snap.id}`;
  const out: Finding[] = [];

  if (t.admin_key) {
    out.push(info({
      id: "topic-admin-key",
      title: "This topic is mutable",
      detail:
        "An admin key is set, so the topic's properties can be changed and it can be " +
        "deleted. The messages already on it keep their consensus timestamps either way.",
      evidence: [ev(at, "admin_key", set(t.admin_key))],
      remedy: null,
    }));
  }

  const fees = t.custom_fees?.fixed_fees ?? [];
  if (fees.length > 0) {
    out.push(info({
      id: "topic-has-fees",
      title: "Submitting to this topic costs more than the base fee",
      detail:
        `A HIP-991 custom fee is set on this topic, so a submit pays the network fee plus ` +
        `${fees.length} custom ${fees.length === 1 ? "fee" : "fees"} on top.`,
      evidence: fees.map((f) =>
        ev(at, "custom_fees.fixed_fees[].amount", f.amount ?? null)),
      remedy: null,
    }));
  }
  return out;
}

/**
 * A contract with no admin key cannot be re-staked by anybody.
 *
 * `ContractUpdate` must be signed with the contract's admin key. When there is
 * none the contract is immutable, so its staking election can never be
 * changed: the HBAR is idle permanently and there is no transaction that fixes
 * it. Offering `set-staked-node` there would hand someone bytes that no key on
 * earth can sign — on a product whose entire claim is that the transaction it
 * gives you works.
 *
 * So the loss stops being costed and becomes flagged with the reason. It is
 * still real, and it is still reported; it is just not recoverable, and the
 * headline figure is what a holder could recover.
 *
 * Measured on 2026-12-03: 151 of the 400 oldest mainnet contracts have no
 * admin key, and 97 of those hold HBAR while unstaked — all at dust balances,
 * below the one-whole-HBAR floor where rewards accrue, so none of them
 * produces a costed finding today. This guard is for correctness rather than
 * for a measured population.
 */
export function applyContractSignability(findings: readonly Finding[], snap: Snapshot): Finding[] {
  if (snap.kind !== "contract") return [...findings];
  if (snap.contract?.admin_key) return [...findings];

  return findings.map((f): Finding => {
    if (f.severity !== "costed") return f;
    if (f.remedy.op !== "set-staked-node") return f;
    const { hbarPerYear, usdPerYear, rateUsed, oneOff, remedy, severity, ...rest } = f;
    return {
      ...rest,
      severity: "flagged",
      title: `${f.title}, and no one can change it`,
      detail:
        `${f.detail} This contract has no admin key, so its staking election is immutable: ` +
        `ContractUpdate must be signed with that key and there is not one. The HBAR is idle ` +
        `permanently.`,
      whyNotCosted:
        `The loss is real — ${hbarPerYear} HBAR a year at the published reward rate — but it ` +
        `cannot be recovered by any transaction, so it is not counted in a figure that says ` +
        `what you could recover.`,
      remedy: null,
    };
  });
}
