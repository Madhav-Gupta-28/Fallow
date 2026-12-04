/**
 * Buy a plain-English explanation of a scan, from another agent.
 *
 * Run: node --env-file=.env.local scripts/buy-inference.ts [url] [model]
 *
 * This is the agent paying for one of its own inputs — inference — rather
 * than only paying Hedera for consensus. The seller is configuration: today
 * the only x402 inference on Hedera is on testnet, so this names no provider
 * and no network of its own.
 */
import { buildBuyer } from "@fallow/x402/client";
import { buyCompletion, inventedNumbers, permittedNumbers, EXPLAIN_SYSTEM, InferenceRefused } from "@fallow/agent";

const url = process.argv[2] ?? process.env["FALLOW_INFERENCE_URL"] ?? "";
const model = process.argv[3] ?? process.env["FALLOW_INFERENCE_MODEL"] ?? "";
if (!url || !model) {
  console.error("usage: buy-inference.ts <completions-url> <model>");
  process.exit(2);
}

const network = (process.env["FALLOW_INFERENCE_NETWORK"] ?? "hedera:testnet") as
  | "hedera:mainnet" | "hedera:testnet";
const accountId = process.env["FALLOW_BUYER_ACCOUNT"] ?? process.env["FALLOW_AGENT_ACCOUNT"]!;
const privateKey = process.env["FALLOW_BUYER_KEY"] ?? process.env["FALLOW_AGENT_KEY"]!;
const ceiling = BigInt(process.env["FALLOW_INFERENCE_MAX"] ?? "10000");

// Real findings, from a real mainnet scan. The model is given these and
// nothing else, and may not state a figure that is not among them.
const EVIDENCE = [
  "account 0.0.8428337",
  "staked_node_id = 2, and node 2 is not in Hedera's address book",
  "311052.632255 HBAR a year is being forgone",
  "that is 15290.2 US dollars a year at 0.049156 per HBAR",
  "pending_reward 1374230720 tinybar, last payout 499 days ago",
];

console.log(`seller     ${url}`);
console.log(`model      ${model}`);
console.log(`buyer      ${accountId} on ${network}`);
console.log(`ceiling    ${ceiling} (smallest units) for one completion`);
console.log();

const client = buildBuyer({ accountId, privateKey, network });
// Stock spendControls permit only "default assets", which on Hedera means
// USDC. Paying in HBAR means switching off the control that refuses it.
client.setSpendControls(false);

try {
  const bought = await buyCompletion({
    client,
    seller: {
      url, model, maxAmount: ceiling,
      // Rhizo selects its network from a header; say which one rather than
      // taking whatever it defaults to.
      headers: { "x-network": network === "hedera:mainnet" ? "mainnet" : "testnet" },
    },
    system: EXPLAIN_SYSTEM,
    user: EVIDENCE.join("\n"),
    // This agent holds HBAR and no mainnet USDC. Say so.
    preferAsset: process.env["FALLOW_INFERENCE_ASSET"] ?? "0.0.0",
  });

  console.log(`paid       ${bought.amount} of ${bought.asset} to ${bought.payTo} on ${bought.network}`);
  console.log(`settled    ${bought.transactionId ?? "(no transaction id in the response)"}`);
  console.log();
  console.log("--- what the seller wrote ---");
  console.log(bought.text);
  console.log("-----------------------------");

  const invented = inventedNumbers(bought.text, permittedNumbers(EVIDENCE));
  if (invented.length > 0) {
    console.log(`REJECTED   the model stated figures the ledger never produced: ${invented.join(", ")}`);
    console.log(`           the purchase still happened and is still a cost; the text is not used.`);
    process.exit(1);
  }
  console.log(`accepted   every figure in that paragraph is one Fallow computed`);
} catch (err) {
  if (err instanceof InferenceRefused) {
    console.log(`refused    ${err.detail}`);
    process.exit(1);
  }
  throw err;
}
