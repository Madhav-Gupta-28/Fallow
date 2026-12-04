/** Shopper's test, run on ourselves: buy, then repeat with the same key. */
import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";

const base = process.argv[2] ?? "http://127.0.0.1:4200";
const url = `${base}/api/v1/scan/0.0.8428337`;
const KEY = `retry-test-${Date.now()}`;
const accountId = process.env["FALLOW_BUYER_ACCOUNT"]!;
const privateKey = process.env["FALLOW_BUYER_KEY"]!;

async function buy(label: string) {
  const first = await fetch(url, { headers: { "Idempotency-Key": KEY } });
  if (first.status === 200) {
    const b = await first.json();
    console.log(`  ${label}: HTTP 200 WITHOUT paying — charged=${b?.payment?.charged}`);
    return { paid: false, tx: b?.payment?.transaction ?? null };
  }
  const required = decodePaymentRequiredHeader(first.headers.get("payment-required")!);
  const client = buildBuyer({ accountId, privateKey, network: "hedera:mainnet" });
  client.setSpendControls(false);
  const payload = await client.createPaymentPayload(required);
  const paid = await fetch(url, {
    headers: {
      "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload),
      "Idempotency-Key": KEY,
    },
  });
  const b = await paid.json();
  console.log(`  ${label}: HTTP ${paid.status} · charged=${b?.payment?.charged} · tx=${b?.payment?.transaction ?? "—"}`);
  return { paid: paid.status === 200, tx: b?.payment?.transaction ?? null };
}

console.log(`  idempotency-key ${KEY}`);
const a = await buy("first  ");
const b = await buy("retry  ");
console.log();
console.log(`  VERDICT: ${a.tx && !b.tx ? "RETRY-SAFE — the second request was not charged" : b.tx && a.tx !== b.tx ? "DOUBLE CHARGED" : "see above"}`);
