/**
 * Buying inference, and refusing to let it touch the numbers.
 *
 * Fallow's figures are arithmetic over mirror-node fields, and that is the
 * whole reason to believe them. A language model cannot improve a figure; it
 * can only put it at risk. So inference is bought for exactly one job —
 * turning findings a holder does not understand into a paragraph they do —
 * and the output is checked, before anybody sees it, for any number that is
 * not already in the evidence.
 *
 * That check is the point. "We told the model not to invent figures" is a
 * hope. Reading its answer and rejecting it when a figure appears that the
 * chain did not produce is a guarantee, and it is cheap: the set of
 * permissible numbers is known exactly, because Fallow computed all of them.
 *
 * The seller is any OpenAI-compatible endpoint that answers 402 with x402
 * payment requirements. Nothing here names a provider or a network: both are
 * configuration, because the agent that sells inference on Hedera today is on
 * testnet and the one that sells it tomorrow may not be.
 */

import type { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";

export type InferenceSeller = {
  /** An OpenAI-compatible `/v1/chat/completions` URL. */
  readonly url: string;
  readonly model: string;
  /** Hard ceiling on one purchase, in the asset's own smallest unit. */
  readonly maxAmount: bigint;
  /**
   * Extra request headers the seller needs.
   *
   * Rhizo picks its network from a header rather than a path, so a buyer that
   * can only send content-type is stuck on whichever network the seller
   * defaults to. Which network a payment settles on is not a detail to leave
   * to somebody else's default.
   */
  readonly headers?: Readonly<Record<string, string>>;
};

export type Purchased = {
  readonly text: string;
  /** What was actually paid, in the asset's smallest unit. */
  readonly amount: bigint;
  readonly asset: string;
  readonly network: string;
  readonly payTo: string;
  /** Present once the seller reports settlement. */
  readonly transactionId: string | null;
};

/** A purchase that did not happen, with the reason kept for the ledger. */
export class InferenceRefused extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super(detail);
    this.name = "InferenceRefused";
    this.detail = detail;
  }
}

/**
 * Every number the model is allowed to say.
 *
 * Built from the evidence rather than from the prose, so it is the same set
 * the figures were computed from. Numbers are compared as digit strings with
 * separators and trailing zeros removed, because "19,158,557", "19158557" and
 * "19158557.00" are one number and a naive string match would miss two of
 * them.
 */
export function permittedNumbers(evidence: readonly string[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const line of evidence) {
    for (const m of line.matchAll(/\d[\d,_]*(?:\.\d+)?/g)) out.add(normaliseNumber(m[0]));
  }
  return out;
}

function normaliseNumber(raw: string): string {
  let s = raw.replace(/[,_]/g, "");
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s.replace(/^0+(?=\d)/, "");
}

/**
 * Numbers in the prose that the evidence does not contain.
 *
 * Ordinals and small counts — "first", "3 findings" — are not the hazard; a
 * fabricated balance is. Anything below `floor` is ignored, because a model
 * writing "two things are wrong" is not making a claim about money.
 */
export function inventedNumbers(
  text: string,
  permitted: ReadonlySet<string>,
  floor = 100,
): readonly string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(/\d[\d,_]*(?:\.\d+)?/g)) {
    const n = normaliseNumber(m[0]);
    if (permitted.has(n)) continue;
    if (Number(n) < floor) continue;
    bad.push(m[0]);
  }
  return [...new Set(bad)];
}

/**
 * Pay for one completion and return it, or refuse.
 *
 * The 402 is answered rather than retried blindly: the quote is read, checked
 * against `maxAmount`, and only then signed. An agent that pays whatever it
 * is asked is not managing a treasury, and the one thing this agent must
 * never do is spend without a ceiling it chose in advance.
 */
export async function buyCompletion(opts: {
  readonly client: x402Client;
  readonly seller: InferenceSeller;
  readonly system: string;
  readonly user: string;
  readonly fetchImpl?: typeof fetch;
  readonly maxTokens?: number;
  /** The asset id this agent intends to pay in — "0.0.0" is HBAR. */
  readonly preferAsset?: string;
}): Promise<Purchased> {
  const f = opts.fetchImpl ?? fetch;
  const body = JSON.stringify({
    model: opts.seller.model,
    max_tokens: opts.maxTokens ?? 400,
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content: opts.user },
    ],
  });
  const headers = { "content-type": "application/json", ...(opts.seller.headers ?? {}) };

  const first = await f(opts.seller.url, { method: "POST", headers, body });
  if (first.status !== 402) {
    if (!first.ok) throw new InferenceRefused(`the seller answered ${first.status}, not 402`);
    // A seller that does not charge is still a seller; there is simply no
    // cost to book, and a zero cost must not be recorded as a purchase.
    throw new InferenceRefused("the seller did not ask to be paid, so nothing was bought");
  }

  const header = first.headers.get("payment-required") ?? first.headers.get("PAYMENT-REQUIRED");
  if (!header) throw new InferenceRefused("the 402 carried no PAYMENT-REQUIRED header");

  const quoted = decodePaymentRequiredHeader(header);

  /*
   * Choose the asset, rather than taking whichever the seller listed first.
   *
   * Rhizo quotes USDC before HBAR, and the x402 client builds its payment
   * from the requirement it is handed — so the first attempt at this signed a
   * USDC transfer from an account holding no mainnet USDC, and the seller
   * answered 402 a second time with nothing to say about why.
   *
   * `prefer` names what this agent actually holds, and the requirement is
   * narrowed to it before the client ever sees it. A buyer that cannot say
   * which of its balances to spend is not managing a treasury.
   */
  const prefer = opts.preferAsset;
  const accept = prefer
    ? (quoted.accepts.find((a) => String(a.asset) === prefer) ?? quoted.accepts[0])
    : quoted.accepts[0];
  if (!accept) throw new InferenceRefused("the 402 quoted no payment option");
  if (prefer && String(accept.asset) !== prefer) {
    throw new InferenceRefused(
      `the seller does not take ${prefer}; it quoted ${quoted.accepts.map((a) => a.asset).join(", ")}`,
    );
  }
  const required = { ...quoted, accepts: [accept] };

  const amount = BigInt(String(accept.amount ?? "0"));
  if (amount <= 0n) throw new InferenceRefused(`the quote was ${amount}, which is not a price`);
  if (amount > opts.seller.maxAmount) {
    throw new InferenceRefused(
      `the seller quoted ${amount} and this agent's ceiling for one completion is ` +
        `${opts.seller.maxAmount}; refusing rather than paying what it is asked`,
    );
  }

  // `createPaymentPayload` takes the whole requirement and chooses within it;
  // the quote was read above to check the ceiling, not to pick for it.
  const payment = await opts.client.createPaymentPayload(required);
  const paid = await f(opts.seller.url, {
    method: "POST",
    headers: { ...headers, "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payment) },
    body,
  });
  if (!paid.ok) {
    throw new InferenceRefused(`paid, and the seller still answered ${paid.status}`);
  }

  const json = (await paid.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = json.choices?.[0]?.message?.content?.trim() ?? "";
  if (text.length === 0) throw new InferenceRefused("paid, and the completion was empty");

  const settle = paid.headers.get("payment-response") ?? paid.headers.get("PAYMENT-RESPONSE");

  return {
    text,
    amount,
    asset: String(accept.asset ?? ""),
    network: String(accept.network ?? ""),
    payTo: String(accept.payTo ?? ""),
    transactionId: settle ? transactionIdFrom(settle) : null,
  };
}

/** Pull a Hedera transaction id out of the settlement header, if it carries one. */
function transactionIdFrom(header: string): string | null {
  try {
    const decoded = JSON.parse(
      typeof atob === "function" ? atob(header) : Buffer.from(header, "base64").toString("utf8"),
    ) as { transaction?: string; transactionId?: string };
    return decoded.transaction ?? decoded.transactionId ?? null;
  } catch {
    // Some facilitators send the id unwrapped. A Hedera transaction id is
    // shard.realm.num-seconds-nanos, which is distinctive enough to accept.
    return /^\d+\.\d+\.\d+-\d+-\d+$/.test(header.trim()) ? header.trim() : null;
  }
}

/** The instruction the seller is paid to follow. Deliberately narrow. */
export const EXPLAIN_SYSTEM =
  "You explain Hedera account findings to someone who does not know what a staking " +
  "election is. You are given findings that have already been computed from the ledger. " +
  "Write at most three short sentences in plain English about what is wrong and what it " +
  "costs them. Never state a number, amount, date or account id that does not appear " +
  "verbatim in the findings you were given. Do not speculate about causes. Do not give " +
  "financial advice.";
