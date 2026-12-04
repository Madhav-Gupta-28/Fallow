import { buildBuyer } from "@fallow/x402/client";
import { decodePaymentRequiredHeader } from "@x402/core/http";
import { Transaction } from "@hiero-ledger/sdk";

const url = "https://fallow-hedera.vercel.app/api/v1/scan/0.0.8428337";
const first = await fetch(url);
const required = decodePaymentRequiredHeader(first.headers.get("payment-required")!);

const client = buildBuyer({
  accountId: process.env["FALLOW_BUYER_ACCOUNT"]!,
  privateKey: process.env["FALLOW_BUYER_KEY"]!,
  network: "hedera:mainnet",
});
client.setSpendControls(false);
const payload = await client.createPaymentPayload(required) as { payload: { transaction: string } };
const b64 = payload.payload.transaction;
const bytes = Buffer.from(b64, "base64");
console.log(`  base64 len      : ${b64.length}`);
console.log(`  bytes           : ${bytes.length}`);
console.log(`  first byte      : 0x${bytes[0]!.toString(16)}  (0x0a = TransactionList)`);

const tx = Transaction.fromBytes(bytes);
console.log(`  class           : ${tx.constructor.name}`);
console.log(`  transactionId   : ${tx.transactionId?.toString()}`);
console.log(`  nodeAccountIds  : ${tx.nodeAccountIds?.map(n => n.toString()).join(", ")}`);
console.log(`  maxTxFee        : ${tx.maxTransactionFee?.toString()}`);
console.log(`  memo            : ${JSON.stringify(tx.transactionMemo)}`);
const anyTx = tx as unknown as { _hbarTransfers?: unknown; hbarTransfers?: Map<unknown, unknown> };
const transfers = (anyTx.hbarTransfers ?? anyTx._hbarTransfers) as Map<unknown, unknown> | undefined;
if (transfers) {
  console.log(`  hbar transfers  :`);
  for (const [acct, amt] of transfers) console.log(`      ${String(acct)} ${String(amt)}`);
}
console.log(`  signatures      : ${JSON.stringify([...(tx.getSignatures?.() ?? new Map())].length)} node entries`);
