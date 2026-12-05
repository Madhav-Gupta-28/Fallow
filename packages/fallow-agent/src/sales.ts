import type { MirrorClient } from "@fallow/mirror";
import type { StampedRecord } from "./records.ts";

/**
 * What counts as somebody having bought a watch.
 *
 * There is one definition and it lives here, because there are two readers.
 * The key-holding agent reads it to decide what to write to the topic, and
 * the web deployment reads it to show a payment that the topic has not caught
 * up with yet. Those two answers disagreeing is the whole class of bug this
 * module exists to prevent: a buyer who is told they are watched by one of
 * them and is not watched according to the other.
 *
 * **Why the amount decides, and not only the memo.**
 *
 * The memo was the original instruction — `fallow:watch:<account>`, set when
 * the transaction is built, so the buyer says inside the payment what they
 * are paying for and nobody has to be believed afterwards. It is still the
 * stronger proof and it still wins where it exists.
 *
 * It does not exist on every rail. An injected EVM wallet pays by sending
 * value on chain 295, and an EVM value transfer has nowhere to put a Hedera
 * memo: all three payments made that way arrived with `memo_base64` empty.
 * That rail is not optional here. HashPack reads Blockaid, and Blockaid
 * returns DRAINER / CRITICAL for every `*.vercel.app` subdomain measured —
 * including Vercel's own, and including one invented for the test that has
 * never been registered — so for most visitors the EVM wallets are the only
 * ones that will connect at all.
 *
 * Two other channels were examined against the chain and rejected:
 *
 *   - **The server writing the record on a claim.** The deployment holds no
 *     agent key, deliberately, so it cannot write to the topic at all.
 *   - **EVM calldata.** The mirror node does surface `function_parameters`,
 *     but six pages of mainnet `/contracts/results` yielded fourteen
 *     transactions carrying both value and calldata and every one targets a
 *     real contract. Value-plus-data to a plain account has no precedent to
 *     point at, and Hedera answers `INVALID_CONTRACT_ID` for a call to a
 *     non-contract entity. An unverified channel is not a channel.
 *
 * What is left is the amount, which every rail carries, which the buyer's own
 * wallet shows them before they sign, and which is part of the transaction
 * they signed and so cannot be forged by us or by them. So the watch costs
 * one tinybar more than a reading — a hundred-millionth of an HBAR, the same
 * three cents — and that tinybar is the instruction.
 *
 * The target then has to come from somewhere, and for a memo-less payment it
 * is the payer's own account. That is the overwhelmingly common case, it is
 * derivable from the chain two independent ways, and the page says which
 * account it resolved before the buyer signs rather than after. Watching an
 * account you do not hold still needs the memo, which is a limitation of the
 * EVM rail and is stated as one.
 */

/** One payment that bought a watch, and how it said so. */
export type WatchSale = {
  /** The account to be checked daily. */
  readonly target: string;
  /** The account that paid, which is not necessarily the target. */
  readonly payer: string;
  /** The Hedera transaction id, which is what makes the sale checkable. */
  readonly txId: string;
  /** Consensus second of the payment. A term runs from here. */
  readonly paidAt: number;
  /** Tinybar credited to the agent by this payment. */
  readonly tinybar: bigint;
  /**
   * `"memo"` when the payment named its target itself; `"amount"` when the
   * exact watch price identified the product and the payer named the target.
   */
  readonly boundBy: "memo" | "amount";
};

type Tx = {
  transaction_id?: string;
  result?: string;
  consensus_timestamp?: string;
  memo_base64?: string | null;
  transfers?: { account?: string; amount?: number | string }[];
};

/** What a payment's memo says it bought, when it says anything. */
export type Instruction = {
  readonly product: "scan" | "watch";
  /** The account the purchase is for, which need not be the payer's. */
  readonly target: string;
};

/** `fallow:<product>:<account>`, anchored — a memo that nearly matches does not. */
const INSTRUCTION = /^fallow:(scan|watch):(\d{1,10}\.\d{1,10}\.\d{1,10})$/;

/** A plain Hedera id. Anything else in a memo is a memo the parser will not match. */
const ID = /^\d{1,10}\.\d{1,10}\.\d{1,10}$/;

/**
 * Write the memo a payment should carry.
 *
 * Paired with `readInstruction` and tested as a round trip, because the two
 * used to live in different files — the transaction was built in the web app
 * and parsed in the agent, each with its own string. An id of the wrong shape
 * once produced a memo the anchored parser could not match, so the payment
 * went through and bought nothing with no error anywhere to say why. Building
 * it here means a memo that cannot be read cannot be written either.
 *
 * Hedera caps a memo at 100 bytes, which is checked rather than assumed.
 */
export function writeInstruction(product: "scan" | "watch", target: string): string {
  if (!ID.test(target)) {
    throw new Error(
      `${JSON.stringify(target)} is not a Hedera id, and the memo is what tells Fallow ` +
        "what the payment bought",
    );
  }
  const memo = `fallow:${product}:${target}`;
  if (Buffer.byteLength(memo, "utf8") > 100) {
    throw new Error(`a Hedera memo is capped at 100 bytes and ${JSON.stringify(memo)} is longer`);
  }
  return memo;
}

/**
 * Read what a memo says was bought, or `null` if it says nothing we agreed on.
 *
 * Surrounding whitespace is trimmed, because a wallet may add it and the
 * buyer did not intend it. Nothing else is forgiven: the pattern is anchored,
 * so a memo that merely *contains* an instruction does not carry one. A
 * payment is money, and guessing at a near-miss is how the wrong account gets
 * watched.
 */
export function readInstruction(memo: string | null | undefined): Instruction | null {
  const m = INSTRUCTION.exec((memo ?? "").trim());
  if (!m) return null;
  return { product: m[1] as "scan" | "watch", target: m[2]! };
}

/** A transaction's memo, decoded from the base64 the mirror node returns. */
export function memoOf(t: { memo_base64?: string | null }): string {
  return t.memo_base64 ? Buffer.from(t.memo_base64, "base64").toString("utf8").trim() : "";
}

const tinybar = (v: number | string) => BigInt(Math.trunc(Number(v)));

/** Every account this transaction credited to the agent, netted. */
export function creditTo(t: Tx, agent: string): bigint {
  return (t.transfers ?? [])
    .filter((x) => x.account === agent)
    .reduce((a, x) => a + tinybar(x.amount ?? 0), 0n);
}

/**
 * Who paid: the account debited most, excluding the agent itself.
 *
 * Hedera nets each account once per transfer list, so the payer is the
 * largest negative leg. The node fee and the network fee are also negative
 * legs and are smaller than a price, which is why "most negative" and not
 * "any negative" is the rule.
 */
export function payerOf(t: Tx, agent: string): string | undefined {
  return (t.transfers ?? [])
    .filter((x) => x.account !== agent && tinybar(x.amount ?? 0) < 0n)
    .sort((a, b) => Number(tinybar(a.amount ?? 0) - tinybar(b.amount ?? 0)))[0]?.account;
}

/**
 * Decide what one transaction bought, from the transaction alone.
 *
 * Exported and pure so the rule can be tested without a network, and so the
 * two callers cannot drift: there is nothing here to reimplement.
 *
 * `null` means "not a watch", which covers a payment that bought a reading, a
 * payment of the wrong amount, and a transaction that moved no money.
 */
export function watchSaleFrom(
  t: Tx,
  agent: string,
  watchTinybar: bigint,
): WatchSale | null {
  if (t.result !== "SUCCESS") return null;

  const txId = String(t.transaction_id ?? "");
  if (!txId) return null;

  const credit = creditTo(t, agent);
  if (credit <= 0n) return null;

  const payer = payerOf(t, agent);
  // A payment nobody can be shown to have made cannot be honoured: there
  // would be no account to watch and nobody to attribute it to.
  if (!payer) return null;

  const paidAt = Math.floor(Number(String(t.consensus_timestamp ?? "0").split(".")[0]));
  if (!Number.isFinite(paidAt) || paidAt <= 0) return null;

  const said = readInstruction(memoOf(t));

  /*
   * A memo that names a product is the last word on which product it was.
   *
   * Without this, a reading bought for exactly the watch price — which the
   * memo path can produce, since the memo makes the amount redundant — would
   * also be read as a watch. The buyer said what they bought; that is the
   * answer.
   */
  if (said) {
    if (said.product !== "watch") return null;
    if (credit < watchTinybar) return null;
    return { target: said.target, payer, txId, paidAt, tinybar: credit, boundBy: "memo" };
  }

  /*
   * No memo, so the amount is the instruction — and it has to be the exact
   * amount.
   *
   * `>=` would make every overpayment ambiguous: a generous payment for a
   * reading would clear the watch price too, and there would be no way to
   * say which product it was. An exact match is unambiguous, costs the buyer
   * nothing because the page sets the figure, and leaves an overpayment to
   * the disclosure path that already exists for credits nothing explains.
   */
  if (credit !== watchTinybar) return null;
  return { target: payer, payer, txId, paidAt, tinybar: credit, boundBy: "amount" };
}

/** Transaction ids the topic already carries a WATCH record for. */
export function watchesAlreadyRecorded(records: readonly StampedRecord[]): ReadonlySet<string> {
  const seen = new Set<string>();
  for (const { record } of records) {
    if (record.type === "WATCH") seen.add(record.txId);
  }
  return seen;
}

/**
 * Every watch payment the agent has received, newest first.
 *
 * `exclude` is normally the set of transaction ids the topic has already
 * acknowledged, so what comes back is the backlog — payments that are owed a
 * record. Pass an empty set to see all of them.
 */
export async function findWatchSales(
  mirror: MirrorClient,
  agent: string,
  watchTinybar: bigint,
  exclude: ReadonlySet<string> = new Set(),
  maxPages = 5,
): Promise<WatchSale[]> {
  const { items } = await mirror.paginate<Tx>(
    `/transactions?account.id=${agent}&limit=100&order=desc`,
    "transactions",
    maxPages,
  );

  const out: WatchSale[] = [];
  for (const t of items) {
    const sale = watchSaleFrom(t, agent, watchTinybar);
    if (!sale || exclude.has(sale.txId)) continue;
    out.push(sale);
  }
  return out;
}

/** How long one purchase is owed checks for. */
export const WATCH_TERM_SECONDS = 30 * 86_400;

/** The latest expiry the topic carries for each target. */
export function standingExpiries(
  records: readonly StampedRecord[],
): ReadonlyMap<string, number> {
  const standing = new Map<string, number>();
  for (const { record } of records) {
    if (record.type !== "WATCH") continue;
    const expires = Number(record.expires);
    if (!Number.isFinite(expires)) continue;
    standing.set(record.target, Math.max(standing.get(record.target) ?? 0, expires));
  }
  return standing;
}

/** A purchase with the term it is owed, once stacking is taken into account. */
export type ScheduledWatch = WatchSale & { readonly expires: number };

/**
 * Give each unacknowledged purchase its term, stacking rather than resetting.
 *
 * `expires` used to be `paidAt + thirty days` unconditionally, and
 * `activeWatches` keeps the latest expiry per target — so somebody who bought
 * on Monday and again on Tuesday got thirty-one days of checks for two
 * payments. The buyer is watched either way and has to be counting to notice,
 * which is what made it survive: the same shape as the bug this module exists
 * to fix, only quieter.
 *
 * A term therefore starts where the standing one ends, and starts at the
 * payment only when there is nothing to extend. Both callers read this —
 * the key-holding agent to decide what to write, the website to show what is
 * owed before it is written — because a figure the page predicts and the
 * record then contradicts is the same disagreement in a new place.
 *
 * Oldest purchase first, so consecutive terms are assigned in the order they
 * were bought rather than in whatever order the mirror node returned them.
 */
export function scheduleWatchTerms(
  records: readonly StampedRecord[],
  sales: readonly WatchSale[],
): ScheduledWatch[] {
  const standing = new Map(standingExpiries(records));
  const out: ScheduledWatch[] = [];
  for (const sale of [...sales].sort((a, b) => a.paidAt - b.paidAt)) {
    const expires = Math.max(standing.get(sale.target) ?? 0, sale.paidAt) + WATCH_TERM_SECONDS;
    standing.set(sale.target, expires);
    out.push({ ...sale, expires });
  }
  return out;
}

/** The price of a reading, when nothing has said otherwise. */
export const DEFAULT_SCAN_TINYBAR = 19_158_557n;
/** The price of a watch: one tinybar more, and that tinybar is the instruction. */
export const DEFAULT_WATCH_TINYBAR = 19_158_558n;

/**
 * A tinybar price from the environment, where blank means absent.
 *
 * `process.env.X ?? fallback` looks like it handles a missing variable and
 * does not: a variable that exists and is empty is the empty string, which is
 * neither null nor undefined, so `??` passes it through and `BigInt("")` is
 * `0n`. A price of zero is not an error anywhere downstream — it is a free
 * product, an unsellable watch, and a comparison that always passes.
 *
 * This is not hypothetical. Adding this very variable to the deployment saved
 * it empty on the first two attempts, and the only reason it was caught is
 * that it was read back afterwards. The same shape has already cost this
 * project a WalletConnect project id twice, which is why that one is a
 * constant in the source.
 *
 * So: blank, non-numeric, zero and negative are all "not a price", and the
 * fallback is used instead of a figure nobody meant.
 */
export function tinybarFromEnv(name: string, fallback: bigint): bigint {
  const raw = (process.env[name] ?? "").trim();
  if (!/^\d+$/.test(raw)) return fallback;
  const parsed = BigInt(raw);
  return parsed > 0n ? parsed : fallback;
}
