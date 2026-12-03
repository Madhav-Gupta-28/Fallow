/**
 * Pay for a scan, the way another agent would.
 *
 * Run with `node --env-file=.env.local scripts/buy.ts <url> [id]`.
 *
 * The buyer here is the agent's own account, which is how the plumbing gets
 * proved before a stranger is asked to try it. Revenue from an account Fallow
 * controls is flagged `external: false` in the books and excluded from the
 * headline, so proving the mechanism does not inflate the qualification.
 */
import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";

const base = process.argv[2] ?? "http://127.0.0.1:3400";
const id = process.argv[3] ?? "0.0.8428337";
const url = `${base}/api/v1/scan/${id}`;

const accountId = process.env["FALLOW_BUYER_ACCOUNT"] ?? process.env["FALLOW_AGENT_ACCOUNT"]!;
const privateKey = process.env["FALLOW_BUYER_KEY"] ?? process.env["FALLOW_AGENT_KEY"]!;
const network = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet"
  ? "hedera:mainnet" as const
  : "hedera:testnet" as const;

console.log(`buyer          ${accountId} on ${network}`);
console.log(`resource       ${url}`);

const first = await fetch(url);
console.log(`unpaid         HTTP ${first.status}`);
if (first.status !== 402) {
  console.log(await first.text());
  process.exit(1);
}

const header = first.headers.get("payment-required") ?? first.headers.get("PAYMENT-REQUIRED");
if (!header) throw new Error("the 402 carried no PAYMENT-REQUIRED header");
const required = decodePaymentRequiredHeader(header);
console.log(`quoted         ${required.accepts.length} option(s):`);
for (const a of required.accepts) console.log(`                 ${a.amount} of ${a.asset} to ${a.payTo}`);
const accept = required.accepts[0]!;
console.log(`fee payer      ${JSON.stringify(accept.extra ?? {})}`);

// Pay in HBAR specifically. The client's default spendControls allow only
// "default assets", which on Hedera means USDC, so an HBAR payment has to be
// opted into. A buyer who does nothing gets the USDC quote instead, which is
// why the route offers both.
const wantAsset = process.argv[4] ?? "hbar";
const client = buildBuyer({ accountId, privateKey, network });
if (wantAsset === "hbar") {
  // `spendControls: false` rather than an allowedAssets list: the list is an
  // ARRAY of entries, not a per-network map, and a cast hid that mistake until
  // it threw at runtime. A buyer who wants HBAR disables the control it trips.
  client.setSpendControls(false);
  console.log(`paying in      HBAR (spendControls off; they refuse any non-default asset)`);
} else {
  console.log(`paying in      the default asset (USDC), stock spendControls`);
}
const payload = await client.createPaymentPayload(required);
console.log(`signed         payment payload built`);

const paid = await fetch(url, { headers: { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload) } });
console.log(`paid           HTTP ${paid.status}`);
const body = await paid.json() as Record<string, unknown>;
if (paid.status !== 200) {
  console.log(JSON.stringify(body, null, 2).slice(0, 900));
  process.exit(1);
}
const bp = body["blueprint"] as Record<string, unknown>;
const pay = body["payment"] as Record<string, unknown>;
console.log(`scanned        ${bp["id"]} (${bp["kind"]}) — ${bp["annualHbar"]} HBAR/yr`);
console.log(`payer          ${pay["payer"]}`);
console.log(`transaction    ${pay["transaction"]}`);
console.log(`booked         ${JSON.stringify(body["booked"])}`);
