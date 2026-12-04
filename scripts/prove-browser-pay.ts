/**
 * The browser flow, with the wallet step done by a key instead of a wallet.
 *
 * Every other step is exactly what the page will do: ask /api/pay/prepare for
 * unsigned bytes, get a signature over them, assemble the payload, send it.
 * If this buys a scan, the only unproven part left is the wallet itself.
 */
import { PrivateKey, Transaction } from "@hiero-ledger/sdk";
import { encodePaymentSignatureHeader } from "@x402/core/http";

const base = process.argv[2] ?? "http://127.0.0.1:3980";
const id = "0.0.8428337";
const buyer = process.env["FALLOW_BUYER_ACCOUNT"]!;

console.log(`  1. asking the server to build the payment…`);
const prep = await fetch(`${base}/api/pay/prepare`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ id, buyer }),
});
const p = await prep.json();
if (!prep.ok) { console.log("     FAILED:", JSON.stringify(p).slice(0, 300)); process.exit(1); }
console.log(`     ${p.human.amountHbar} from ${p.human.buyer} -> ${p.human.payTo}`);
console.log(`     fee paid by ${p.human.feePaidBy}, ${p.human.nodes} node variants, signed=${p.human.signed}`);
console.log(`     unsigned bytes: ${Buffer.from(p.transactionList, "base64").length}`);

console.log(`  2. signing (a wallet would do this)…`);
const raw = process.env["FALLOW_BUYER_KEY"]!.trim().replace(/^0x/i, "");
const key = raw.toLowerCase().startsWith("302") ? PrivateKey.fromStringDer(raw) : PrivateKey.fromStringECDSA(raw);
const tx = Transaction.fromBytes(Buffer.from(p.transactionList, "base64"));
const signed = await tx.sign(key);
const signedB64 = Buffer.from(signed.toBytes()).toString("base64");
console.log(`     signed bytes: ${Buffer.from(signedB64, "base64").length}`);

console.log(`  3. assembling the x402 payload and paying…`);
const payload = {
  x402Version: p.x402Version,
  payload: { transaction: signedB64 },
  resource: p.resource,
  accepted: p.accepted,
};
const paid = await fetch(p.resourceUrl, {
  headers: { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload as never) },
});
console.log(`     HTTP ${paid.status}`);
const body = await paid.json();
if (paid.status !== 200) { console.log("     " + JSON.stringify(body).slice(0, 400)); process.exit(1); }
console.log(`     scanned ${body.blueprint.id} — ${body.blueprint.annualHbar} HBAR/yr`);
console.log(`     payer   ${body.payment?.payer}`);
console.log(`     tx      ${body.payment?.transaction}`);
console.log();
console.log(`  THE BROWSER FLOW WORKS. Only the wallet signature is unproven.`);
