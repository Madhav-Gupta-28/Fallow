#!/usr/bin/env node
/**
 * Pay Fallow $0.01 for a scan. One file, no repository, no build step.
 *
 *   mkdir fallow-pay && cd fallow-pay && npm init -y
 *   npm i @x402/core@2.33.0 @x402/hedera@2.33.0 @hiero-ledger/sdk@2.90.1
 *   curl -O https://fallow-hedera.vercel.app/pay.mjs
 *   HEDERA_ACCOUNT=0.0.xxxxx HEDERA_KEY=0x... node pay.mjs 0.0.8428337
 *
 * Fallow never sees your key. The payment is signed on your machine and
 * settled by the Blocky402 facilitator, which also pays the Hedera fee — so
 * the $0.01 is the whole cost to you.
 *
 * Set HEDERA_NETWORK=testnet to try it without real money.
 */
import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";

const BASE = process.env.FALLOW_URL ?? "https://fallow-hedera.vercel.app";
const NETWORK = process.env.HEDERA_NETWORK === "testnet" ? "hedera:testnet" : "hedera:mainnet";
const id = process.argv[2] ?? "0.0.8428337";
const account = process.env.HEDERA_ACCOUNT;
const keyRaw = process.env.HEDERA_KEY;

if (!account || !keyRaw) {
  console.error("Set HEDERA_ACCOUNT and HEDERA_KEY, then: node pay.mjs <hedera-id>");
  process.exit(2);
}

/** A DER key is hex starting 302; a raw key is 64 hex characters. */
function parseKey(raw) {
  const s = raw.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]+$/.test(s)) throw new Error("HEDERA_KEY must be hex-encoded");
  if (s.toLowerCase().startsWith("302")) return PrivateKey.fromStringDer(s);
  if (s.length !== 64) throw new Error(`a raw key is 64 hex characters, got ${s.length}`);
  try {
    return PrivateKey.fromStringECDSA(s);
  } catch {
    return PrivateKey.fromStringED25519(s);
  }
}

const url = `${BASE}/api/v1/scan/${id}`;
const unpaid = await fetch(url);
if (unpaid.status !== 402) {
  console.error(`expected 402, got ${unpaid.status}: ${(await unpaid.text()).slice(0, 200)}`);
  process.exit(1);
}
const header = unpaid.headers.get("payment-required") ?? unpaid.headers.get("PAYMENT-REQUIRED");
if (!header) {
  console.error("the 402 carried no PAYMENT-REQUIRED header");
  process.exit(1);
}
const required = decodePaymentRequiredHeader(header);

console.log(`Fallow quotes ${required.accepts.length} way(s) to pay for ${id}:`);
for (const a of required.accepts) {
  console.log(`  ${a.amount} of ${a.asset === "0.0.0" ? "HBAR (tinybar)" : a.asset} to ${a.payTo}`);
}

const signer = createClientHederaSigner(account, parseKey(keyRaw), { network: NETWORK });
const client = new x402Client().register("hedera:*", new ExactHederaScheme(signer));

// The default spend controls permit only the network's DEFAULT asset, which on
// Hedera is USDC — so paying the HBAR quote needs them turned off. Leave
// PAY_WITH=usdc to use stock settings and the USDC quote instead.
if ((process.env.PAY_WITH ?? "hbar") === "hbar") {
  client.setSpendControls(false);
  console.log("paying in HBAR (spend controls off; they refuse any non-default asset)");
} else {
  console.log("paying in USDC (stock spend controls)");
}

const payload = await client.createPaymentPayload(required);
const paid = await fetch(url, {
  headers: { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload) },
});
const body = await paid.json();

if (paid.status !== 200) {
  console.error(`payment failed (${paid.status}):`);
  console.error(JSON.stringify(body, null, 2).slice(0, 700));
  process.exit(1);
}

const bp = body.blueprint;
console.log();
console.log(
  `${bp.id} (${bp.kind}) is losing ${bp.annualHbar} HBAR a year` +
    (bp.annualUsd === null ? "" : ` — $${bp.annualUsd}`),
);
for (const f of bp.findings) console.log(`  [${f.severity}] ${f.id} — ${f.title}`);
console.log();
console.log(`settled by ${body.payment.payer}, transaction ${body.payment.transaction}`);
console.log(`your payment appears in Fallow's own books: ${BASE}/books`);
