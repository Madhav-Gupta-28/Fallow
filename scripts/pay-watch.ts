/** Buy a watch, from the buyer account, the way a customer would. */
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
import { tinybarFromEnv, writeInstruction, DEFAULT_WATCH_TINYBAR } from "@fallow/agent";
const target = process.argv[2]!;
const from = process.env["FALLOW_BUYER_ACCOUNT"]!;
const to = process.env["FALLOW_AGENT_ACCOUNT"]!;
const raw = process.env["FALLOW_BUYER_KEY"]!.trim().replace(/^0x/i, "");
const key = raw.toLowerCase().startsWith("302") ? PrivateKey.fromStringDer(raw) : PrivateKey.fromStringECDSA(raw);
const amount = Hbar.fromTinybars(
  Number(tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR)),
);
const client = Client.forMainnet().setOperator(AccountId.fromString(from), key);
try {
  const res = await new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(from), amount.negated())
    .addHbarTransfer(AccountId.fromString(to), amount)
    .setTransactionMemo(writeInstruction("watch", target))
    .execute(client);
  const r = await res.getReceipt(client);
  console.log(`paid ${amount.toString()} for a watch on ${target}: ${r.status.toString()}`);
  console.log(`tx ${res.transactionId.toString()}`);
} finally { client.close(); }
