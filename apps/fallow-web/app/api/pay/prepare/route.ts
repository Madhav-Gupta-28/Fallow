import {
  AccountId, Client, Hbar, TransactionId, TransferTransaction,
} from "@hiero-ledger/sdk";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { tinybarFromEnv, writeInstruction, DEFAULT_WATCH_TINYBAR } from "@fallow/agent";

export const dynamic = "force-dynamic";

/**
 * The payment transaction a browser wallet can sign.
 *
 * Paying for a scan over x402 means signing a Hedera transfer. Doing that in
 * the browser the obvious way needs the Hedera SDK there, which is megabytes
 * and pulls in the dependency conflict this project has been avoiding all
 * along. So the transaction is built here, where the SDK already lives, and
 * the browser only ever handles base64 bytes and hands them to a wallet.
 *
 * The shape is not guessed. A payload built by `@x402/hedera` with a real key
 * was decoded field by field and this reproduces it exactly: the transaction
 * id's payer is the **facilitator**, not the buyer, because the facilitator
 * pays the Hedera fee and submits; every node account gets its own signed
 * variant, so the facilitator may submit to whichever answers; and the fee
 * ceiling is one HBAR. Comparing the two, every field matched.
 *
 * Nothing here is signed and no key is held. What comes back is worth nothing
 * until the holder's wallet signs it, and it can only ever move the amount it
 * names, to the account it names.
 */

const json = (b: unknown, status = 200) =>
  Response.json(b, { status, headers: { "cache-control": "no-store" } });

const ID = /^\d{1,10}\.\d{1,10}\.\d{1,10}$/;

export async function POST(req: Request) {
  let body: { id?: string; buyer?: string; mode?: string; product?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ error: "bad-request", message: "expected a JSON body" }, 400);
  }

  const id = String(body.id ?? "").trim();
  const buyer = String(body.buyer ?? "").trim();
  if (!id) return json({ error: "bad-request", message: "which id should be scanned?" }, 400);
  /*
   * The id goes into the transaction memo, so it is validated here and not
   * merely used.
   *
   * `buyer` was checked and `id` was not, and the two end up in the same
   * place. An id of the wrong shape produced a memo the agent's parser cannot
   * match — the pattern is anchored — so the payment went through and bought
   * nothing, with no error anywhere to say why. A memo is also capped at 100
   * bytes, which a long enough id would simply have blown up on.
   */
  if (!ID.test(id)) {
    return json(
      {
        error: "bad-id",
        message:
          `${JSON.stringify(id)} is not a Hedera id. The id is written into the payment's memo, ` +
          "which is what tells Fallow what the payment bought, so it has to be a plain " +
          "shard.realm.num like 0.0.8428337.",
      },
      400,
    );
  }
  if (!ID.test(buyer)) {
    return json(
      { error: "bad-buyer", message: `${JSON.stringify(buyer)} is not a Hedera account id` },
      400,
    );
  }

  // Ask our own paid route what it wants, rather than restating the price
  // here. A price written in two places is a price that will disagree with
  // itself, and the quote the buyer signs must be the one the server checks.
  const origin = new URL(req.url).origin;
  const resourceUrl = `${origin}/api/v1/scan/${encodeURIComponent(id)}`;
  const probe = await fetch(resourceUrl, { cache: "no-store" });
  if (probe.status !== 402) {
    return json(
      { error: "not-payable", message: `the scan route answered ${probe.status}, not 402` },
      502,
    );
  }
  const header = probe.headers.get("payment-required") ?? probe.headers.get("PAYMENT-REQUIRED");
  if (!header) return json({ error: "no-quote", message: "the 402 carried no quote" }, 502);

  const required = decodePaymentRequiredHeader(header);
  // HBAR, deliberately. A browser wallet holds HBAR; expecting a stranger to
  // hold an associated USDC balance before they can pay three cents is how a
  // payment flow gets abandoned.
  const accept =
    required.accepts.find((a) => String(a.asset) === "0.0.0" && String(a.network).startsWith("hedera")) ??
    required.accepts[0];
  if (!accept) return json({ error: "no-quote", message: "the 402 quoted nothing payable" }, 502);

  const feePayer = String((accept.extra as { feePayer?: string } | undefined)?.feePayer ?? "");
  if (!ID.test(feePayer)) {
    return json({ error: "no-fee-payer", message: "the quote named no facilitator fee payer" }, 502);
  }

  let nodes: AccountId[];
  try {
    nodes = await nodeAccounts();
  } catch (err) {
    return json(
      { error: "upstream", message: err instanceof Error ? err.message : String(err) },
      502,
    );
  }

  /*
   * Who pays the Hedera fee decides which wallet method can be used, and
   * therefore who can buy this.
   *
   * An agent paying over x402 lets the facilitator pay the fee and submit, so
   * the transaction id names the facilitator and the buyer's signature is
   * partial. A browser wallet cannot produce that: HIP-820's
   * `hedera_signTransaction` takes a single TransactionBody and hands back
   * only a SignatureMap, which is no use for the thirty node variants a
   * facilitator-submitted payment carries.
   *
   * What a browser wallet can do is `hedera_signAndExecuteTransaction` — sign
   * and submit in one step — and that works if the buyer is the payer of
   * record. The payment then lands as an ordinary HBAR credit.
   *
   * Which is all Fallow ever needed. Its revenue is reconciled from the
   * mirror node rather than from a settlement callback, so a transfer a
   * wallet submitted and a transfer a facilitator settled are the same thing
   * in the books: a credit with an identifiable payer. Agents keep x402;
   * people get their wallet. Neither is a lesser path.
   */
  const walletMode = String(body.mode ?? "") === "wallet";
  const product = String(body.product ?? "scan") === "watch" ? "watch" : "scan";
  const payerOfRecord = walletMode ? buyer : feePayer;

  /*
   * A watch costs one tinybar more than a reading, and that tinybar is the
   * instruction.
   *
   * The two products used to cost exactly the same, which made the amount
   * useless for telling them apart and left the memo as the only binding —
   * and the memo does not exist on the EVM rail, so an EVM buyer's watch
   * payment was indistinguishable from a reading and no subscription was ever
   * written for it. Money taken, product not delivered.
   *
   * The price is asked of the paid route rather than restated, so the scan
   * price cannot drift from the quote the buyer signs. The watch's delta is
   * applied to that, which keeps one source for the figure.
   */
  /*
   * A watch is a wallet purchase only.
   *
   * The x402 path is settled by a facilitator against the quote the scan
   * route published, which is the reading's price. Handing that path a
   * different amount would produce a payment the facilitator will not settle,
   * so the combination is refused here rather than built and failed later.
   */
  if (product === "watch" && !walletMode) {
    return json(
      {
        error: "watch-needs-wallet",
        message:
          "a watch is bought from a wallet, not over x402 — the facilitator settles against " +
          "the reading's quote, and a watch does not cost the reading's price",
      },
      400,
    );
  }

  const quoted = BigInt(String(accept.amount));
  const watchTinybar = tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR);
  if (product === "watch" && watchTinybar <= quoted) {
    return json(
      {
        error: "indistinguishable-price",
        message:
          `a watch is quoted at ${watchTinybar} tinybar and a reading at ${quoted}. ` +
          "The watch must cost more, because with no memo the amount is the only thing " +
          "that says which product was bought. Set FALLOW_WATCH_TINYBAR above " +
          "FALLOW_PRICE_TINYBAR.",
      },
      503,
    );
  }
  const tinybarDue = product === "watch" ? watchTinybar : quoted;

  const amount = Hbar.fromTinybars(Number(tinybarDue));
  const tx = new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(buyer), amount.negated())
    .addHbarTransfer(AccountId.fromString(String(accept.payTo)), amount)
    .setTransactionId(TransactionId.generate(AccountId.fromString(payerOfRecord)))
    .setNodeAccountIds(nodes)
    .setMaxTransactionFee(new Hbar(1))
    /*
     * The memo is the instruction where the rail can carry one.
     *
     * It is the stronger of the two bindings, because it names the target as
     * well as the product and the buyer signed it, so a watch on an account
     * the buyer does not hold is possible only this way. An injected EVM
     * wallet cannot set it — a value transfer on chain 295 has nowhere to put
     * a Hedera memo — and for those the amount carries the product instead;
     * see `@fallow/agent/sales` for the one definition of both.
     */
    .setTransactionMemo(walletMode ? writeInstruction(product, id) : "")
    .freeze();

  /*
   * The payee's EVM address, for a buyer paying through an injected wallet.
   *
   * It is read from the mirror node rather than derived. An account with an
   * ECDSA key has an alias, and its EVM address is that alias — not the
   * long-zero form of its id. Paying the long-zero address of an alias-bearing
   * account is a known way to lose a transfer, so the address is asked for
   * rather than computed.
   */
  let payToEvm: string | null = null;
  try {
    const base = process.env["FALLOW_MIRROR"] ?? "https://mainnet-public.mirrornode.hedera.com/api/v1";
    const r = await fetch(`${base}/accounts/${accept.payTo}?limit=1`, { cache: "no-store" });
    if (r.ok) payToEvm = ((await r.json()) as { evm_address?: string }).evm_address ?? null;
  } catch {
    payToEvm = null;
  }

  return json({
    /** base64 TransactionList, unsigned — hand straight to hedera_signTransaction. */
    transactionList: Buffer.from(tx.toBytes()).toString("base64"),
    /** For an injected EVM wallet: pay this address, in weibar, on chain 295. */
    evm: payToEvm
      ? { chainId: 295, payTo: payToEvm, tinybar: String(tinybarDue) }
      : null,
    /** Echoed back so the browser can assemble the payload without restating it. */
    x402Version: required.x402Version ?? 2,
    accepted: accept,
    resource: required.resource,
    resourceUrl,
    human: {
      amountTinybar: String(tinybarDue),
      amountHbar: amount.toString(),
      payTo: String(accept.payTo),
      buyer,
      feePaidBy: payerOfRecord,
      mode: walletMode ? "wallet" : "x402",
      product,
      nodes: nodes.length,
      signed: false,
    },
  });
}

/**
 * Every node account the facilitator might submit to, and no others.
 *
 * The buyer signs one variant per node, so a node missing here is a node the
 * payment cannot go through. Erring wide looked free and is not: signing for
 * 0.0.52 — node 49, Apex in Strasbourg, live and fully staked in the mirror
 * node's address book — made the facilitator reject the whole payload with
 * `invalid_exact_hedera_payload_preflight_failed`. The Hedera SDK's built-in
 * mainnet map carries 30 node accounts and has not caught up with that one,
 * and the facilitator validates against the same map.
 *
 * So this is the intersection: live according to the chain, and known to the
 * SDK the counterparty is running. Taking the SDK's list alone would pin a
 * constant that silently rots, which is the failure this whole project is
 * about; taking the chain's alone breaks the payment. The intersection is
 * both current and acceptable, and when the two disagree the chain decides
 * what is live while the SDK decides what can be addressed.
 */
async function nodeAccounts(): Promise<AccountId[]> {
  const client = Client.forName(
    (process.env["HEDERA_NETWORK"] ?? "mainnet") === "testnet" ? "testnet" : "mainnet",
  );
  const addressable = new Set(Object.values(client.network as Record<string, unknown>).map(String));
  client.close();

  const base =
    process.env["FALLOW_MIRROR"] ?? "https://mainnet-public.mirrornode.hedera.com/api/v1";
  const out: string[] = [];
  let path: string | null = "/network/nodes?limit=25";
  for (let page = 0; path && page < 4; page++) {
    const res: Response = await fetch(`${base}${path}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`the mirror node answered ${res.status} for the address book`);
    const b = (await res.json()) as {
      nodes?: { node_account_id?: string; deleted?: boolean }[];
      links?: { next?: string | null };
    };
    const batch = b.nodes ?? [];
    if (batch.length === 0) break;
    for (const n of batch) {
      if (n.deleted) continue;
      if (n.node_account_id) out.push(n.node_account_id);
    }
    const next = b.links?.next ?? null;
    path = next ? next.replace(/^\/api\/v1/, "") : null;
  }
  if (out.length === 0) throw new Error("the address book came back empty");
  const usable = out.filter((a) => addressable.has(a));
  if (usable.length === 0) {
    throw new Error(
      `none of the ${out.length} live nodes is in the SDK's network map, so nothing could be signed for`,
    );
  }
  return usable.map((a) => AccountId.fromString(a));
}
