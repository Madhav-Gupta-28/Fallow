/**
 * Create a second testnet account, so the paid route can be proved.
 *
 * A self-payment cannot work: the x402 exact scheme builds one transfer list,
 * and when payer and payee are the same account the debit and the credit
 * collapse into a single entry of zero. The facilitator then correctly refuses
 * it with `invalid_exact_hedera_payload_amount_mismatch`, because it was asked
 * to confirm a credit that the transaction does not make. Verified by decoding
 * the signed transaction: its only transfer was `0.0.10367270 -> 0 tinybar`.
 *
 * This is a TEST FIXTURE, not an agent capability, so it lives here rather
 * than on `AgentSigner` — whose closed list of three operations is a property
 * worth keeping. The buyer it creates stands in for a stranger's agent until a
 * stranger brings their own.
 */
import {
  AccountCreateTransaction, AccountId, Client, Hbar, PrivateKey,
} from "@hiero-ledger/sdk";
import { appendFileSync, readFileSync } from "node:fs";

const network = process.env["HEDERA_NETWORK"] ?? "testnet";
if (network !== "testnet" && process.env["FALLOW_ALLOW_MAINNET_FIXTURE"] !== "yes") {
  throw new Error(
    `refusing to create an account on ${network}. This spends real HBAR on a fixture, so it ` +
    "needs FALLOW_ALLOW_MAINNET_FIXTURE=yes to be a decision rather than a default.",
  );
}
const payerId = process.env["FALLOW_AGENT_ACCOUNT"];
const payerKeyRaw = process.env["FALLOW_AGENT_KEY"];
if (!payerId || !payerKeyRaw) throw new Error("FALLOW_AGENT_ACCOUNT and FALLOW_AGENT_KEY must be set");

const envPath = new URL("../.env.local", import.meta.url).pathname;
if (readFileSync(envPath, "utf8").includes("FALLOW_BUYER_ACCOUNT=")) {
  console.log("a buyer already exists in .env.local; nothing to do");
  process.exit(0);
}

const hex = payerKeyRaw.trim().replace(/^0x/i, "");
const payerKey = hex.toLowerCase().startsWith("302")
  ? PrivateKey.fromStringDer(hex)
  : PrivateKey.fromStringECDSA(hex);

// Pick the network from the environment. This was hardcoded to testnet when
// the script was a testnet-only fixture, and the guard above was the only
// thing hiding it: the first mainnet run submitted a mainnet account's
// transaction to testnet nodes and failed with PAYER_ACCOUNT_NOT_FOUND, which
// reads like a missing account rather than a client pointed at the wrong
// network.
const client = network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
client.setOperator(AccountId.fromString(payerId), payerKey);
client.setDefaultMaxTransactionFee(new Hbar(2));

const buyerKey = PrivateKey.generateECDSA();
const initial = new Hbar(Number(process.env["FALLOW_BUYER_HBAR"] ?? 2));

const tx = await new AccountCreateTransaction()
  .setECDSAKeyWithAlias(buyerKey)
  .setInitialBalance(initial)
  .execute(client);
const receipt = await tx.getReceipt(client);
const record = await tx.getRecord(client);
const buyerId = receipt.accountId;
if (!buyerId) throw new Error("the account was created but the receipt carried no account id");

console.log(`buyer created  ${buyerId.toString()}`);
console.log(`funded with    ${initial.toString()}`);
console.log(`fee charged    ${record.transactionFee.toTinybars().toString()} tinybar`);
console.log(`transaction    ${tx.transactionId.toString()}`);
console.log(`hashscan       https://hashscan.io/${network}/account/${buyerId.toString()}`);

// Written straight to the gitignored env file rather than printed, so the key
// does not end up in a terminal scrollback or a CI log.
appendFileSync(envPath, `FALLOW_BUYER_ACCOUNT=${buyerId.toString()}\nFALLOW_BUYER_KEY=${buyerKey.toStringRaw()}\n`);
console.log(`key written    .env.local (not printed)`);
client.close();
