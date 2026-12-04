import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hiero-ledger/sdk";
const from = process.env["FALLOW_AGENT_ACCOUNT"]!;
const to = process.env["FALLOW_BUYER_ACCOUNT"]!;
const raw = process.env["FALLOW_AGENT_KEY"]!.trim().replace(/^0x/i, "");
const key = raw.toLowerCase().startsWith("302") ? PrivateKey.fromStringDer(raw) : PrivateKey.fromStringECDSA(raw);
const amount = new Hbar(Number(process.argv[2] ?? "0.5"));
const client = Client.forMainnet().setOperator(AccountId.fromString(from), key);
try {
  const res = await new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(from), amount.negated())
    .addHbarTransfer(AccountId.fromString(to), amount)
    .setTransactionMemo("fallow:fund-test-buyer")
    .execute(client);
  const receipt = await res.getReceipt(client);
  console.log(`  ${amount.toString()} ${from} -> ${to}: ${receipt.status.toString()}`);
  console.log(`  tx ${res.transactionId.toString()}`);
} finally { client.close(); }
