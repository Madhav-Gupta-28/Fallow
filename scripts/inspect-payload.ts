import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";

const url = "https://fallow-hedera.vercel.app/api/v1/scan/0.0.8428337";
const first = await fetch(url);
const required = decodePaymentRequiredHeader(first.headers.get("payment-required")!);
console.log("  quote options:");
for (const a of required.accepts) console.log(`    ${a.scheme} ${a.network} ${a.asset} ${a.amount} -> ${a.payTo}`);

const client = buildBuyer({
  accountId: process.env["FALLOW_BUYER_ACCOUNT"]!,
  privateKey: process.env["FALLOW_BUYER_KEY"]!,
  network: "hedera:mainnet",
});
client.setSpendControls(false);
const payload = await client.createPaymentPayload(required);
console.log();
console.log("  payload shape:", JSON.stringify(payload, (k, v) => typeof v === "string" && v.length > 60 ? `<${v.length} chars>` : v, 2).slice(0, 1200));
