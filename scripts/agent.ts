/**
 * The agent's own operations, as one command each.
 *
 * Run with `node --env-file=.env.local scripts/agent.ts <command>`, so the key
 * is read from a gitignored file and never appears on a command line, in shell
 * history, or in a process listing.
 */
import { AgentSigner } from "@fallow/agent/signer";
import { Publisher, reconcileCosts } from "@fallow/agent/publish";
import {
  blueprintDigest, decideSpend, reduceBooks, replayTopic, sustainability,
  orderingProblems, measuredUnitCost, type Record_,
} from "@fallow/agent";
import { MirrorClient, MAINNET_MIRROR, TESTNET_MIRROR, networkFromChain, detect, snapshotFromChain } from "@fallow/mirror";
import { bestNode, buildBlueprint, DEFAULT_POLICY, rewardCap, tinybar } from "@fallow/core";

const cmd = process.argv[2] ?? "status";
const network = (process.env["HEDERA_NETWORK"] ?? "testnet") as "mainnet" | "testnet";
const mirrorBase = network === "mainnet" ? MAINNET_MIRROR : TESTNET_MIRROR;
const mc = new MirrorClient({ base: mirrorBase, timeoutMs: 40_000, retries: 2 });

const hbar = (tb: bigint) => (Number(tb / 100n) / 1e6).toFixed(8);

/** The balance comes from the mirror node; the signer does not read. */
async function balanceOf(id: string): Promise<bigint> {
  const a = await mc.get<{ balance?: { balance: number | string } }>(`/accounts/${id}?limit=1`);
  const raw = a?.balance?.balance;
  if (raw === undefined || raw === null) throw new Error(`no balance for ${id} on ${network}`);
  return tinybar(raw);
}

async function status() {
  const signer = AgentSigner.fromEnv();
  try {
    const bal = await balanceOf(signer.accountId.toString());
    const net = await networkFromChain(mc);
    console.log(`network        ${network}`);
    console.log(`agent          ${signer.accountId.toString()}`);
    console.log(`balance        ${hbar(bal)} HBAR  (${bal} tinybar)`);
    console.log(`nodes          ${net.nodes.length} over ${net.nodePages} page(s), truncated=${net.nodesTruncated}`);
    console.log(`reward cap     ${rewardCap(net)} tinybar/hbar/day`);
    console.log(`topic          ${process.env["FALLOW_TOPIC_ID"] ?? "(not created)"}`);

    const det = await detect(mc, signer.accountId.toString());
    const { snapshot } = await snapshotFromChain(mc, det, { network: net });
    const bp = buildBlueprint(snapshot);
    console.log(`self scan      ${bp.counts.costed} costed, ${bp.counts.flagged} flagged, ${bp.annualHbar} HBAR/yr`);
    for (const f of bp.findings) console.log(`               [${f.severity}] ${f.id}`);
  } finally {
    signer.close();
  }
}

async function createTopic() {
  const signer = AgentSigner.fromEnv();
  try {
    const memo = `fallow:v1:findings-receipts-revenue-costs:${network}`;
    const r = await signer.createTopic(memo);
    console.log(`topic created  ${r.topicId}`);
    console.log(`fee charged    ${r.feeTinybar} tinybar (${hbar(r.feeTinybar)} HBAR)`);
    console.log(`transaction    ${r.transactionId}`);
    console.log(`hashscan       https://hashscan.io/${network}/topic/${r.topicId}`);
    console.log();
    console.log(`Add to .env.local:   FALLOW_TOPIC_ID=${r.topicId}`);
  } finally {
    signer.close();
  }
}

async function stake() {
  const signer = AgentSigner.fromEnv();
  try {
    const net = await networkFromChain(mc);
    const bal = await balanceOf(signer.accountId.toString());
    const choice = bestNode(net, bal, DEFAULT_POLICY);
    console.log(`choosing node  ${choice.nodeId} — ${choice.reason}`);
    const r = await signer.stakeSelf(choice.nodeId);
    console.log(`staked         ${signer.accountId.toString()} -> node ${choice.nodeId}`);
    console.log(`fee charged    ${r.feeTinybar} tinybar (${hbar(r.feeTinybar)} HBAR)`);
    console.log(`transaction    ${r.transactionId}`);
    console.log(`hashscan       https://hashscan.io/${network}/account/${signer.accountId.toString()}`);
  } finally {
    signer.close();
  }
}

const TOPIC = process.env["FALLOW_TOPIC_ID"] ?? "";
const SELF = new Set((process.env["FALLOW_SELF_ACCOUNTS"] ?? "").split(",").map((x) => x.trim()).filter(Boolean));

function requireTopic(): string {
  if (!TOPIC) throw new Error("FALLOW_TOPIC_ID is not set; run `pnpm agent create-topic` first");
  return TOPIC;
}

/** Scan a set of ids and commit to every finding with one message. */
async function publishFindings() {
  const ids = process.argv.slice(3);
  if (ids.length === 0) throw new Error("usage: publish-findings <id> [id...]");
  const signer = AgentSigner.fromEnv();
  try {
    const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
    const net = await networkFromChain(mc);
    const digests: string[] = [];
    for (const id of ids) {
      const det = await detect(mc, id);
      const { snapshot } = await snapshotFromChain(mc, det, { network: net });
      const bp = buildBlueprint(snapshot);
      const d = blueprintDigest(bp);
      digests.push(d);
      console.log(`scanned ${id.padEnd(14)} ${bp.counts.costed} costed  ${bp.annualHbar} HBAR/yr  digest ${d.slice(0, 16)}…`);
    }
    const out = await pub.publishBatch(digests, { paid: false });
    if (!out.published) {
      console.log(`NOT published: ${out.decision.stance} — ${out.decision.reason}`);
      return;
    }
    console.log();
    console.log(`batch root     ${out.root}`);
    console.log(`findings       ${digests.length} committed to by one message`);
    console.log(`sequence       ${out.result.sequenceNumber}  at ${out.result.consensusTimestamp}`);
    console.log(`fee charged    ${out.result.feeTinybar} tinybar  (${hbar(out.result.feeTinybar)} HBAR)`);
    console.log(`per finding    ${out.result.feeTinybar / BigInt(digests.length)} tinybar`);
    console.log(`hashscan       https://hashscan.io/${network}/topic/${out.result.topicId}`);
  } finally {
    signer.close();
  }
}

/** Book the spend the chain shows but the books have not accounted for. */
async function bookCosts() {
  const signer = AgentSigner.fromEnv();
  try {
    const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
    const replay = await replayTopic(mc, requireTopic());
    const books = reduceBooks(replay.records, SELF, replay.unreadable.length);
    const rec = await reconcileCosts(mc, signer.accountId.toString(), books);
    console.log(`spent on chain ${rec.spentTinybar} tinybar over ${rec.transactions} transactions${rec.truncated ? " (floor; history truncated)" : ""}`);
    console.log(`booked in COST ${rec.bookedTinybar} tinybar`);
    console.log(`unbooked       ${rec.unbookedTinybar} tinybar`);
    if (rec.unbookedTinybar === 0n) { console.log("nothing to book"); return; }
    const record: Record_ = {
      type: "COST", ts: String(Math.floor(Date.now() / 1000)), payee: "0.0.98",
      amountTinybar: rec.unbookedTinybar.toString(), asset: "0.0.0",
      what: `network fees for ${rec.transactions} transactions, reconciled from the chain`,
    };
    const out = await pub.publish(record, { paid: true });
    if (!out.published) { console.log(`NOT published: ${out.decision.reason}`); return; }
    console.log(`booked         sequence ${out.result.sequenceNumber}, fee ${out.result.feeTinybar} tinybar`);
    console.log(`note           this COST record's own fee is unbooked until the next reconciliation`);
  } finally {
    signer.close();
  }
}

/** Replay the topic and print the books, exactly as /books does. */
async function books() {
  const topic = requireTopic();
  const replay = await replayTopic(mc, topic);
  const b = reduceBooks(replay.records, SELF, replay.unreadable.length);
  const bal = await balanceOf(process.env["FALLOW_AGENT_ACCOUNT"]!);
  const s = sustainability(b, bal);
  const rec = await reconcileCosts(mc, process.env["FALLOW_AGENT_ACCOUNT"]!, b);
  console.log(`topic          ${topic}  (${replay.records.length} records, ${replay.unreadable.length} unreadable, ${replay.pages} page(s))`);
  console.log(`findings       ${b.findings}   batches ${b.batches}   receipts ${b.receipts}   policies ${b.policies}`);
  console.log(`paid calls     ${b.revenueEntries}   cost records ${b.costEntries}`);
  console.log(`revenue        ${JSON.stringify(Object.fromEntries(Object.entries(b.revenueByAsset).map(([k,v])=>[k,v.toString()])))}`);
  console.log(`cost           ${JSON.stringify(Object.fromEntries(Object.entries(b.costByAsset).map(([k,v])=>[k,v.toString()])))}`);
  console.log(`net            ${s.netTinybar} tinybar   self-funding ${s.selfFunding}`);
  console.log(`unit cost      ${measuredUnitCost(b).unitTinybar} tinybar  (fallback ${measuredUnitCost(b).fallback})`);
  console.log(`reconcile      chain ${rec.spentTinybar}  booked ${rec.bookedTinybar}  unbooked ${rec.unbookedTinybar}`);
  console.log(`ordering       ${orderingProblems(replay.records).length} problem(s)`);
  console.log(`qualifications`);
  for (const q of s.qualifications) console.log(`  [${q.met ? "PROVEN " : "not yet"}] ${q.requirement}`);
  for (const q of s.qualifications) if (!q.met) console.log(`      ${q.id}: ${q.evidence}`);
}

const commands: Record<string, () => Promise<void>> = {
  status, "create-topic": createTopic, stake,
  "publish-findings": publishFindings, "book-costs": bookCosts, books,
};
const run = commands[cmd];
if (!run) {
  console.error(`unknown command ${cmd}. one of: ${Object.keys(commands).join(", ")}`);
  process.exit(2);
}
await run();
