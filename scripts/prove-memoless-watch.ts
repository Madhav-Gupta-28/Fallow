/**
 * Pay for a watch the way an injected EVM wallet does: no memo at all.
 *
 * This is the exact shape that used to take money and deliver nothing. The
 * memo is left empty on purpose; the amount is the whole instruction.
 */
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";

const from = process.env["FALLOW_BUYER_ACCOUNT"]!;
const to = process.env["FALLOW_AGENT_ACCOUNT"]!;
const raw = process.env["FALLOW_BUYER_KEY"]!.trim().replace(/^0x/i, "");
const key = raw.toLowerCase().startsWith("302")
  ? PrivateKey.fromStringDer(raw)
  : PrivateKey.fromStringECDSA(raw);
const tinybar = Number(process.env["FALLOW_WATCH_TINYBAR"] ?? "19158558");

const client = Client.forMainnet().setOperator(AccountId.fromString(from), key);
try {
  const tx = await new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(from), Hbar.fromTinybars(-tinybar))
    .addHbarTransfer(AccountId.fromString(to), Hbar.fromTinybars(tinybar))
    .setTransactionMemo("")
    .execute(client);
  const receipt = await tx.getReceipt(client);
  console.log("payer     ", from);
  console.log("tinybar   ", tinybar);
  console.log("memo      ", JSON.stringify(""));
  console.log("status    ", receipt.status.toString());
  console.log("txId      ", tx.transactionId.toString());
} finally {
  client.close();
}
