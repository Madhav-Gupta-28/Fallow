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
 *   4. it happened recently enough to be this purchase.
 *
 * Only then does it scan. A caller who invents a transaction id gets nothing,
 * and a caller who replays someone else's real payment gets a scan that was
 * genuinely paid for — which is why no attempt is made to bind a payment to a
 * session. The price is three cents and the product is a public read; a
 * replay window measured in minutes is not worth a database.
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
  transfers?: { account?: string; amount?: number | string }[];
};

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
    return json(
      {
        error: "not-paid",
        message:
          best?.result !== "SUCCESS"
            ? `that transaction did not succeed (${best?.result ?? "unknown"})`
            : `that transaction credited ${credit} tinybar to ${AGENT}, and the price is ${PRICE}`,
      },
      402,
    );
  }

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

  try {
    const { blueprint, meta, requests } = await runScan(id);
    return json({
      paid: {
        transaction: normalised,
        payer: payer ?? null,
        tinybar: String(PRICE),
        consensusTimestamp: paid.consensus_timestamp,
        verifiedAgainst: "the mirror node, not this request",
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
