/** Buy one scan from production, the way a stranger's agent would. */
import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";

const url = "https://fallow-hedera.vercel.app/api/v1/scan/0.0.8428337";
const first = await fetch(url);
console.log(`  unpaid request      HTTP ${first.status}`);
if (first.status !== 402) throw new Error("expected a 402 quote");

const required = decodePaymentRequiredHeader(first.headers.get("payment-required")!);
for (const a of required.accepts) {
  console.log(`  quoted              ${a.network}  asset=${a.asset}  amount=${a.amount}`);
}

const client = buildBuyer({
  accountId: process.env["FALLOW_BUYER_ACCOUNT"]!,
  privateKey: process.env["FALLOW_BUYER_KEY"]!,
  network: "hedera:mainnet",
});
client.setSpendControls(false);
const payload = await client.createPaymentPayload(required);
const paid = await fetch(url, { headers: { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload) } });
const body = await paid.json();
console.log(`  paid request        HTTP ${paid.status}`);
console.log(`  payer               ${body?.payment?.payer}`);
console.log(`  settled tx          ${body?.payment?.transaction}`);
console.log(`  charged             ${body?.payment?.charged}`);
console.log(`  booked              ${JSON.stringify(body?.booked ?? null).slice(0,80)}`);
console.log(`  findings delivered  ${body?.blueprint?.findings?.length} (${body?.blueprint?.counts?.costed} costed)`);
console.log(`  annual loss         ${body?.blueprint?.annualHbar} HBAR`);
