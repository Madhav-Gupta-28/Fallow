/** Parse the bytes /api/fix hands a wallet, and confirm Fallow signed nothing. */
import { Transaction } from "@hiero-ledger/sdk";
import { readFileSync } from "node:fs";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const tx = Transaction.fromBytes(Buffer.from(d.transaction.transactionList, "base64"));
console.log("  parsed as      ", tx.constructor.name);
console.log("  account        ", tx.accountId?.toString?.() ?? "(none)");
console.log("  stakedNodeId   ", tx.stakedNodeId?.toString?.() ?? "(none)");
console.log("  declineRewards ", String(tx.declineStakingRewards));
console.log("  memo           ", JSON.stringify(tx.transactionMemo));
console.log("  nodeAccountIds ", tx.nodeAccountIds?.map(String).join(", "));
const sigs = tx._signerPublicKeys?.size ?? 0;
console.log("  signatures     ", sigs, sigs === 0 ? "(Fallow signed nothing — correct)" : "(SIGNED — wrong)");
