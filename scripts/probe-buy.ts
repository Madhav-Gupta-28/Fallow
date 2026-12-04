import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";

const url = process.argv[2]!;
const accountId = process.env["FALLOW_AGENT_ACCOUNT"]!;
const privateKey = process.env["FALLOW_AGENT_KEY"]!;

console.log(`buyer    ${accountId} on hedera:mainnet`);
console.log(`seller   ${url}`);

const first = await fetch(url);
console.log(`unpaid   HTTP ${first.status}`);
if (first.status !== 402) { console.log(await first.text()); process.exit(1); }

const header = first.headers.get("payment-required")!;
const required = decodePaymentRequiredHeader(header);
const hbar = required.accepts.find(a => String(a.network) === "hedera:mainnet" && String(a.asset) === "0.0.0");
console.log(`quote    ${hbar?.amount} tinybar of HBAR to ${hbar?.payTo}`);

const client = buildBuyer({ accountId, privateKey, network: "hedera:mainnet" });
// Stock spendControls allow only "default assets" (USDC). Paying in HBAR
// means disabling the control that refuses it — the same lesson as scripts/buy.ts.
client.setSpendControls(false);

const payload = await client.createPaymentPayload(required);
const sig = encodePaymentSignatureHeader(payload);
console.log(`header   PAYMENT-SIGNATURE is ${sig.length} bytes`);
const paid = await fetch(url, { headers: { "PAYMENT-SIGNATURE": sig } });
console.log(`paid     HTTP ${paid.status}`);
const settle = paid.headers.get("payment-response") ?? paid.headers.get("x-payment-response");
if (settle) {
  try { console.log(`settle   ${JSON.stringify(JSON.parse(Buffer.from(settle,"base64").toString()))}`.slice(0,300)); }
  catch { console.log(`settle   ${settle.slice(0,200)}`); }
}
const body = await paid.text();
console.log(`--- body (first 900 chars) ---`);
console.log(body.slice(0, 900));
