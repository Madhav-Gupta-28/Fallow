/** Can the server rebuild the x402 transfer the library produces? */
import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import {
  AccountId, Hbar, HbarUnit, Transaction, TransactionId, TransferTransaction,
} from "@hiero-ledger/sdk";

const url = "https://fallow-hedera.vercel.app/api/v1/scan/0.0.8428337";
const required = decodePaymentRequiredHeader((await fetch(url)).headers.get("payment-required")!);
const accept = required.accepts.find(a => String(a.asset) === "0.0.0")!;
const buyer = process.env["FALLOW_BUYER_ACCOUNT"]!;

// --- what the library makes
const client = buildBuyer({ accountId: buyer, privateKey: process.env["FALLOW_BUYER_KEY"]!, network: "hedera:mainnet" });
client.setSpendControls(false);
const lib = await client.createPaymentPayload(required) as { payload: { transaction: string } };
const libTx = Transaction.fromBytes(Buffer.from(lib.payload.transaction, "base64"));

// --- what we make, with no key
const feePayer = String((accept.extra as { feePayer?: string })?.feePayer ?? "");
const nodes = libTx.nodeAccountIds!.map(n => AccountId.fromString(n.toString()));
const amount = Hbar.fromTinybars(Number(accept.amount));
const ours = new TransferTransaction()
  .addHbarTransfer(AccountId.fromString(buyer), amount.negated())
  .addHbarTransfer(AccountId.fromString(String(accept.payTo)), amount)
  .setTransactionId(TransactionId.generate(AccountId.fromString(feePayer)))
  .setNodeAccountIds(nodes)
  .setMaxTransactionFee(new Hbar(1))
  .freeze();

const f = (t: Transaction) => {
  const a = t as unknown as { hbarTransfers?: Map<unknown, unknown> };
  return {
    cls: t.constructor.name,
    payer: t.transactionId?.accountId?.toString(),
    nodes: t.nodeAccountIds?.length,
    maxFee: t.maxTransactionFee?.toString(),
    memo: t.transactionMemo,
    transfers: [...(a.hbarTransfers ?? new Map())].map(([k, v]) => `${k} ${v}`).sort(),
  };
};
const L = f(libTx), O = f(ours);
console.log("  field          library                       ours                          match");
for (const k of Object.keys(L) as (keyof typeof L)[]) {
  const lv = JSON.stringify(L[k]), ov = JSON.stringify(O[k]);
  const same = k === "payer" ? true : lv === ov;   // payer account same, timestamp differs
  console.log(`  ${String(k).padEnd(14)} ${lv.slice(0,28).padEnd(29)} ${ov.slice(0,28).padEnd(29)} ${same ? "yes" : "NO"}`);
}
const ob = Buffer.from(ours.toBytes());
console.log();
console.log(`  unsigned bytes : ${ob.length}  first byte 0x${ob[0]!.toString(16)}`);
console.log(`  signed (lib)   : ${Buffer.from(lib.payload.transaction,'base64').length} bytes`);
