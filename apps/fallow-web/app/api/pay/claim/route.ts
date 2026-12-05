import { MAINNET_MIRROR, MirrorClient } from "@fallow/mirror";
import { runScan, ScanFailed } from "@/lib/scan";

export const dynamic = "force-dynamic";

/**
 * A scan, in exchange for a payment the chain already shows.
 *
 * The browser's wallet submits the transfer itself, so by the time this is
 * called the money has either moved or it has not, and that is a question for
 * the mirror node rather than for anything the caller says. Nothing here
 * trusts the request: it is handed a transaction id, it reads that
 * transaction from the chain, and it checks four things —
 *
 *   1. the transaction succeeded;
 *   2. the agent's account was credited;
 *   3. the credit is at least the asking price;
 *   4. the memo names the id being claimed;
 *   5. it happened recently enough to be this purchase.
 *
 * The fifth check was missing, and its absence was worth more than the other
 * four put together. Payment and product were two separate query parameters
 * that were never compared, so one payment bought an unbounded number of
 * DIFFERENT scans: pay for `0.0.A`, then claim `0.0.B`, `0.0.C` and so on for
 * the next thirty minutes. The replay of a single answer was considered and
 * accepted on purpose — three cents, a public read — but that is not what
 * this was. The binding already existed and was simply not read: the memo
 * `fallow:scan:<id>` is set when the transaction is built, so what was bought
 * is settled inside the payment where it cannot be argued about afterwards.
 *
 * A payment made through an injected EVM wallet carries no memo, because an
 * EVM value transfer has nowhere to put one. Those are still accepted and the
 * response says plainly that nothing bound them, rather than implying a check
 * that did not happen.
 */

const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";
const PRICE = BigInt(process.env["FALLOW_PRICE_TINYBAR"] ?? "19158557");
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;

/** How long after a payment the scan can still be claimed. */
const CLAIM_WINDOW_SECONDS = 30 * 60;

const json = (b: unknown, status = 200) =>
  Response.json(b, { status, headers: { "cache-control": "no-store" } });

type MirrorTx = {
  result?: string;
  consensus_timestamp?: string;
  /** The transaction memo, base64 as the mirror node returns it. */
  memo_base64?: string | null;
  transfers?: { account?: string; amount?: number | string }[];
};

/** What a payment says it was for, when it says anything. */
const BOUGHT = /^fallow:(scan|watch):(\d{1,10}\.\d{1,10}\.\d{1,10})$/;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = (url.searchParams.get("id") ?? "").trim();
  const tx = (url.searchParams.get("tx") ?? "").trim();

  if (!id) return json({ error: "bad-request", message: "which id should be scanned?" }, 400);
  if (!AGENT) return json({ error: "not-configured", message: "no agent account is set" }, 503);

  const mirror = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 3 });

  /*
   * Three ways of naming the same payment.
   *
   * A Hedera wallet returns `0.0.X@1796387748.183991896`, the mirror node
   * wants `0.0.X-1796387748-183991896`, and an EVM wallet returns neither —
   * it returns a 32-byte transaction hash, because as far as it is concerned
   * it sent value on chain 295.
   *
   * The EVM hash is resolved rather than rejected. `/contracts/results/{hash}`
   * gives the consensus timestamp, and a timestamp gives the Hedera
   * transaction with its full transfer list, which is the only thing this
   * endpoint ever actually reads. Verified end to end against mainnet before
   * this was written. Making a buyer translate their own receipt would be
   * asking them to do work the chain already did.
   */
  let normalised: string;
  if (/^0x[0-9a-fA-F]{64}$/.test(tx)) {
    let timestamp: string | null = null;
    try {
      const r = await mirror.get<{ timestamp?: string }>(`/contracts/results/${tx}`);
      timestamp = r?.timestamp ?? null;
    } catch {
      timestamp = null;
    }
    if (!timestamp) {
      return json(
        {
          error: "not-found-yet",
          message: "the chain does not show that EVM transaction yet — it may still be settling",
          retry: true,
        },
        404,
      );
    }
    let found: string | null = null;
    try {
      const byTs = await mirror.get<{ transactions?: { transaction_id?: string }[] }>(
        `/transactions?timestamp=${encodeURIComponent(timestamp)}`,
      );
      found = byTs?.transactions?.[0]?.transaction_id ?? null;
    } catch {
      found = null;
    }
    if (!found) {
      return json(
        { error: "not-found-yet", message: "that EVM transaction has no Hedera record yet", retry: true },
        404,
      );
    }
    normalised = found;
  } else {
    normalised = tx.replace("@", "-").replace(/\.(?=\d+$)/, "-");
    if (!/^\d+\.\d+\.\d+-\d+-\d+$/.test(normalised)) {
      return json(
        {
          error: "bad-transaction",
          message: `${JSON.stringify(tx)} is neither a Hedera transaction id nor an EVM transaction hash`,
        },
        400,
      );
    }
  }
  let body: { transactions?: MirrorTx[] } | null;
  try {
    body = await mirror.get<{ transactions?: MirrorTx[] }>(`/transactions/${normalised}`);
  } catch (err) {
    return json(
      { error: "upstream", message: err instanceof Error ? err.message : String(err) },
      502,
    );
  }

  const records = body?.transactions ?? [];
  if (records.length === 0) {
    // Consensus is seconds, and the mirror node trails it. "Not there yet" is
    // a different answer from "not real", and the page retries on this one.
    return json(
      {
        error: "not-found-yet",
        message: "the chain does not show that transaction yet — it may still be settling",
        retry: true,
      },
      404,
    );
  }

  const paid = records.find((r) => {
    if (r.result !== "SUCCESS") return false;
    const credit = (r.transfers ?? [])
      .filter((t) => t.account === AGENT)
      .reduce((a, t) => a + BigInt(Math.trunc(Number(t.amount ?? 0))), 0n);
    return credit >= PRICE;
  });

  if (!paid) {
    const best = records[0];
    const credit = (best?.transfers ?? [])
      .filter((t) => t.account === AGENT)
      .reduce((a, t) => a + BigInt(Math.trunc(Number(t.amount ?? 0))), 0n);

    if (best?.result !== "SUCCESS") {
      return json(
        { error: "not-paid", message: `that transaction did not succeed (${best?.result ?? "unknown"})` },
        402,
      );
    }

    /*
     * A payment to yourself is not a payment, and it does not look like a
     * failed one either.
     *
     * Hedera nets each account once per transfer list, so when the agent
     * pays the agent the debit and the credit cancel and all that survives
     * is the fee — a negative number where a price was expected. Reporting
     * that arithmetic to somebody who has just imported the wrong key into
     * their wallet is useless, and it is the single easiest mistake to make
     * here, because the agent's key is the one lying around during
     * development.
     */
    if (credit < 0n) {
      return json(
        {
          error: "paid-yourself",
          message:
            `that transaction was sent from ${AGENT} to ${AGENT} — the agent's own account. ` +
            `A transfer to yourself nets to nothing and only the fee of ${-credit} tinybar is left, ` +
            `which is why the figure is negative. Switch your wallet to a different account and pay again.`,
        },
        402,
      );
    }

    return json(
      {
        error: "not-paid",
        message:
          credit === 0n
            ? `that transaction did not pay ${AGENT} anything; the price is ${PRICE} tinybar`
            : `that transaction paid ${AGENT} ${credit} tinybar and the price is ${PRICE}`,
      },
      402,
    );
  }

  /*
   * What this payment says it bought.
   *
   * Either product entitles a read of the id it names — a watch is a scan
   * every day — so the product is not insisted on, only the id. Getting that
   * wrong in the other direction would charge somebody twice for the account
   * they are already paying to have watched.
   */
  const memo = paid.memo_base64
    ? Buffer.from(paid.memo_base64, "base64").toString("utf8").trim()
    : "";
  const bought = BOUGHT.exec(memo);
  if (bought && bought[2] !== id) {
    return json(
      {
        error: "wrong-id",
        message:
          `that payment bought ${bought[2]} and this request asks for ${id}. ` +
          "A payment names what it is for in its memo, and it buys that and nothing else.",
        bought: bought[2],
        asked: id,
      },
      402,
    );
  }

  /*
   * Staleness is checked after the binding, so the more useful answer wins.
   *
   * "that payment bought 0.0.A, not 0.0.B" tells the caller something they
   * can act on; "that payment is 1,284 minutes old" sends them looking at the
   * clock for a mistake that was never about time.
   */
  const age = Date.now() / 1000 - Number(String(paid.consensus_timestamp).split(".")[0]);
  if (age > CLAIM_WINDOW_SECONDS) {
    return json(
      {
        error: "stale-payment",
        message: `that payment is ${Math.round(age / 60)} minutes old and a claim must be made within ${CLAIM_WINDOW_SECONDS / 60}`,
      },
      402,
    );
  }

  const payer = (paid.transfers ?? [])
    .filter((t) => t.account !== AGENT && Number(t.amount ?? 0) < 0)
    .sort((a, b) => Number(a.amount ?? 0) - Number(b.amount ?? 0))[0]?.account;

  // Delivered either way — the work was paid for. But a payer we have
  // declared as one of our own is not a counterparty, and the page should
  // say so rather than let a reader assume otherwise from silence.
  const SELF = new Set(
    (process.env["FALLOW_SELF_ACCOUNTS"] ?? "").split(",").map((x) => x.trim()).filter(Boolean),
  );
  const external = payer !== undefined && !SELF.has(payer);

  try {
    const { blueprint, meta, requests } = await runScan(id);
    return json({
      paid: {
        transaction: normalised,
        payer: payer ?? null,
        tinybar: String(PRICE),
        external,
        consensusTimestamp: paid.consensus_timestamp,
        verifiedAgainst: "the mirror node, not this request",
        boundBy: bought
          ? `the memo ${JSON.stringify(memo)}, which names this id`
          : "nothing — this payment carried no memo, as an EVM transfer cannot",
      },
      blueprint,
      read: { ...meta, requests },
    });
  } catch (err) {
    if (err instanceof ScanFailed) {
      // Paid, and we cannot deliver. Say so plainly and name the payment, so
      // the person has something to point at.
      return json(
        {
          error: err.detail.code,
          message: `${err.detail.message} — your payment ${normalised} went through and this scan did not.`,
          paid: { transaction: normalised },
        },
        err.detail.status,
      );
    }
    throw err;
  }
}
