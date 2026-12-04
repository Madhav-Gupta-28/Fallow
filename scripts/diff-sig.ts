import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { PrivateKey, Transaction } from "@hiero-ledger/sdk";

const base = "http://127.0.0.1:3985";
const id = "0.0.8428337";
const buyer = process.env["FALLOW_BUYER_ACCOUNT"]!;
const required = decodePaymentRequiredHeader((await fetch(`${base}/api/v1/scan/${id}`)).headers.get("payment-required")!);

const client = buildBuyer({ accountId: buyer, privateKey: process.env["FALLOW_BUYER_KEY"]!, network: "hedera:mainnet" });
client.setSpendControls(false);
const libPayload = await client.createPaymentPayload(required) as { payload: { transaction: string } };
const libTx = Transaction.fromBytes(Buffer.from(libPayload.payload.transaction, "base64"));

const prep = await (await fetch(`${base}/api/pay/prepare`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ id, buyer }),
})).json();
const raw = process.env["FALLOW_BUYER_KEY"]!.trim().replace(/^0x/i, "");
const key = raw.toLowerCase().startsWith("302") ? PrivateKey.fromStringDer(raw) : PrivateKey.fromStringECDSA(raw);
const ourTx = await Transaction.fromBytes(Buffer.from(prep.transactionList, "base64")).sign(key);

const describe = (t: Transaction, label: string) => {
  const sigs = t.getSignatures();
  let nodeCount = 0, keyCount = 0, keys: string[] = [];
  for (const [, byKey] of sigs) {
    nodeCount++;
    for (const [pk] of byKey as Map<unknown, unknown>) { keyCount++; keys.push(String(pk).slice(0, 26)); }
  }
  console.log(`  ${label}`);
  console.log(`    validDuration : ${(t as unknown as {_transactionValidDuration?:unknown})._transactionValidDuration ?? "?"}`);
  console.log(`    txId          : ${t.transactionId?.toString()}`);
  console.log(`    sig node sets : ${nodeCount}`);
  console.log(`    total sigs    : ${keyCount}`);
  console.log(`    signer keys   : ${[...new Set(keys)].join(" | ")}`);
};
describe(libTx, "LIBRARY (works)");
describe(ourTx, "OURS (rejected)");
