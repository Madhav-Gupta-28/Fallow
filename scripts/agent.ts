/**
 * The agent's own operations, as one command each.
 *
 * Run with `node --env-file=.env.local scripts/agent.ts <command>`, so the key
 * is read from a gitignored file and never appears on a command line, in shell
 * history, or in a process listing.
 */
import { AgentSigner } from "@fallow/agent/signer";
import { Publisher, reconcileCosts, reconcileRevenue } from "@fallow/agent/publish";
import {
  activeWatches, blueprintDigest, decideSpend, findWatchSales, observe, reduceBooks,
  replayTopic, runPass, sustainability, orderingProblems, measuredUnitCost,
  scanForReceipts, scanRelated, tinybarFromEnv, watchesAlreadyRecorded,
  DEFAULT_SCAN_TINYBAR, DEFAULT_WATCH_TINYBAR, WATCH_TERM_SECONDS,
  type Observation, type Record_,
} from "@fallow/agent";
import { MirrorClient, MAINNET_MIRROR, TESTNET_MIRROR, networkFromChain, detect, snapshotFromChain } from "@fallow/mirror";
import { bestNode, buildBlueprint, DEFAULT_POLICY, rewardCap, tinybar, type Finding } from "@fallow/core";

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

/**
 * Refuse to write with a key that does not control the account.
 *
 * A raw 32-byte hex key parses as EITHER curve, and the two give different
 * public keys, so "the key is valid" says nothing about whether it owns the
 * account. Pointing a mainnet run at the wrong account of the two in a wallet
 * would fail with INVALID_SIGNATURE several transactions in, after paying
 * fees. This checks first, against what the account publishes.
 *
 * A hollow account publishes no key at all — it is created by receiving funds
 * at an EVM address and its key is set when it first signs — so for those the
 * check is against the EVM address the key derives.
 */
async function assertKeyControlsAccount(signer: AgentSigner) {
  const id = signer.accountId.toString();
  const a = await mc.get<{ key?: { _type?: string; key?: string }; evm_address?: string | null }>(
    `/accounts/${id}?limit=1`,
  );
  if (!a) throw new Error(`${id} does not exist on ${network}`);
  const published = a.key?.key?.toLowerCase();
  const derived = signer.publicKeyRaw.toLowerCase();
  if (published) {
    if (published !== derived) {
      throw new Error(
        `the key in .env.local does not control ${id}: it publishes ${a.key?._type} ` +
        `${published}, the key derives ${derived}`,
      );
    }
    console.log(`key check      ok — matches the ${a.key?._type} key ${id} publishes`);
    return;
  }
  const evm = (a.evm_address ?? "").toLowerCase().replace(/^0x/, "");
  const mine = signer.evmAddress.toLowerCase().replace(/^0x/, "");
  if (!evm) throw new Error(`${id} publishes neither a key nor an EVM address; cannot verify control`);
  if (evm !== mine) {
    throw new Error(`the key does not control ${id}: its EVM address is 0x${evm}, the key derives 0x${mine}`);
  }
  console.log(`key check      ok — hollow account, EVM address 0x${evm} matches the key`);
}

async function status() {
  const signer = AgentSigner.fromEnv();
  try {
    await assertKeyControlsAccount(signer);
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
    await assertKeyControlsAccount(signer);
    const memo = `fallow:v1:findings-receipts-revenue-costs:${network}`;
    const r = await signer.createTopic(memo);
    console.log(`topic created  ${r.topicId}`);
    console.log(`transaction    ${r.transactionId}`);
    console.log(`fee            read from the mirror node by \`book-costs\`, not by a paid query`);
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
    await assertKeyControlsAccount(signer);
    const net = await networkFromChain(mc);
    const bal = await balanceOf(signer.accountId.toString());
    const choice = bestNode(net, bal, DEFAULT_POLICY);
    console.log(`choosing node  ${choice.nodeId} — ${choice.reason}`);
    const r = await signer.stakeSelf(choice.nodeId);
    console.log(`staked         ${signer.accountId.toString()} -> node ${choice.nodeId}`);
    console.log(`transaction    ${r.transactionId}`);
    console.log(`hashscan       https://hashscan.io/${network}/account/${signer.accountId.toString()}`);
  } finally {
    signer.close();
  }
}

const TOPIC = process.env["FALLOW_TOPIC_ID"] ?? "";
/**
 * Every amount this agent quotes. A credit that is none of them was not a
 * sale — most obviously the operator's own seed funding, which is a transfer
 * in and not income.
 */
const PRICES = new Set<bigint>([
  tinybarFromEnv("FALLOW_PRICE_TINYBAR", DEFAULT_SCAN_TINYBAR),
  tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR),
]);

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
    console.log(`sequence       ${out.result.sequenceNumber}`);
    console.log(`transaction    ${out.result.transactionId}`);
    console.log(`hashscan       https://hashscan.io/${network}/topic/${out.result.topicId}`);
  } finally {
    signer.close();
  }
}

/**
 * Publish ONE finding, so a receipt has something to point at.
 *
 * A batch commits to many findings under a root, which is right for volume but
 * wrong for the prediction-then-outcome proof: `orderingProblems` matches a
 * receipt's `finding_seq` against FINDING records, and a root is not one. So
 * the finding Fallow intends to settle later gets its own message and its own
 * sequence number — published BEFORE the fix, because a prediction made after
 * the outcome is not a prediction.
 */
async function publishFinding() {
  const id = process.argv[3];
  if (!id) throw new Error("usage: publish-finding <id>");
  const signer = AgentSigner.fromEnv();
  try {
    const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
    const net = await networkFromChain(mc);
    const det = await detect(mc, id);
    const { snapshot } = await snapshotFromChain(mc, det, { network: net });
    const bp = buildBlueprint(snapshot);
    const costed = bp.findings.find((f) => f.severity === "costed");
    if (!costed || costed.severity !== "costed") {
      console.log(`${id} has no costed finding to publish; ${bp.counts.flagged} flagged, ${bp.counts.info} info`);
      return;
    }
    const record: Record_ = {
      type: "FINDING",
      ts: String(Math.floor(Date.now() / 1000)),
      target: bp.id,
      findingId: costed.id,
      severity: "costed",
      hbarPerYear: String(costed.hbarPerYear),
      usdPerYear: String(costed.usdPerYear),
      rate: String(bp.rateUsed),
      txHash: blueprintDigest(bp),
    };
    const out = await pub.publish(record, { paid: true });
    if (!out.published) { console.log(`NOT published: ${out.decision.reason}`); return; }
    console.log(`finding        ${costed.id} on ${bp.id}`);
    console.log(`costed at      ${costed.hbarPerYear} HBAR/yr  ($${costed.usdPerYear} at $${bp.rateUsed}/HBAR)`);
    console.log(`digest         ${record.txHash.slice(0, 32)}…`);
    console.log(`sequence       ${out.result.sequenceNumber}`);
    console.log(`hashscan       https://hashscan.io/${network}/topic/${out.result.topicId}`);
    console.log();
    console.log(`A receipt for this must cite finding_seq ${out.result.sequenceNumber}.`);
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
    console.log(`booked         sequence ${out.result.sequenceNumber}`);
    console.log(`note           this COST record's own fee is unbooked until the next reconciliation`);
  } finally {
    signer.close();
  }
}

/**
 * Book revenue the chain shows but the books have not recorded.
 *
 * Lets the deployed resource server hold no key: a settled payment is an
 * ordinary HBAR credit, so the income is readable by anyone and is booked from
 * here rather than written by the server that was paid.
 */
async function bookRevenue() {
  const signer = AgentSigner.fromEnv();
  try {
    const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
    const replay = await replayTopic(mc, requireTopic());
    const books = reduceBooks(replay.records, SELF, replay.unreadable.length);
    const rec = await reconcileRevenue(mc, signer.accountId.toString(), books, SELF, 10, PRICES);
    console.log(`credits on chain ${rec.receivedTinybar} tinybar over ${rec.received.length} payment(s)${rec.truncated ? " (floor)" : ""}`);
    console.log(`of which external ${rec.externalTinybar} tinybar`);
    console.log(`booked in REVENUE ${rec.bookedTinybar} tinybar`);
    console.log(`unbooked          ${rec.unbookedTinybar} tinybar`);
    for (const r of rec.received) {
      console.log(`  ${r.external ? "EXTERNAL" : "ours    "} ${r.payer.padEnd(14)} ${r.amountTinybar} tinybar  ${r.transactionId}`);
    }
    if (rec.unbookedTinybar === 0n) { console.log("nothing to book"); return; }
    /*
     * Book each payment once, identified by name rather than by a total.
     *
     * This used to compute `already` as `rec.bookedTinybar > 0n` and break on
     * it — a fact about the books as a whole, not about the payment in hand.
     * So the moment any revenue existed at all the loop stopped on its first
     * iteration and nothing further could ever be booked. The first genuine
     * third-party payment this agent received sat unbooked because of that,
     * while the command printed how much was unbooked in the line above.
     *
     * A REVENUE record names its settling transaction, so which payments are
     * already on the topic is a question the topic answers.
     */
    const bookedTx = new Set<string>();
    for (const { record } of replay.records) {
      if (record.type !== "REVENUE") continue;
      const m = /settled\s+(\S+)/.exec(record.what);
      if (m?.[1]) bookedTx.add(m[1]);
    }

    let publishedCount = 0;
    for (const r of rec.received) {
      if (bookedTx.has(r.transactionId)) continue;
      const record: Record_ = {
        type: "REVENUE", ts: String(Math.floor(Date.now() / 1000)), payer: r.payer,
        amountTinybar: r.amountTinybar.toString(), asset: "0.0.0",
        what: `paid scan, settled ${r.transactionId}`,
      };
      const out = await pub.publish(record, { paid: true });
      if (!out.published) { console.log(`NOT published: ${out.decision.reason}`); return; }
      publishedCount++;
      console.log(
        `booked           ${r.payer}${r.external ? " (EXTERNAL)" : ""} at sequence ${out.result.sequenceNumber}`,
      );
    }
    if (publishedCount === 0) console.log("every payment on the chain is already on the topic");
  } finally {
    signer.close();
  }
}

/**
 * One pass of the receipt loop: settle any finding whose reward has landed.
 *
 * Idempotent and derived from the chain, so running it twice does nothing the
 * second time and a judge can run it themselves.
 */
async function checkReceipts() {
  const signer = AgentSigner.fromEnv();
  try {
    const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
    const replay = await replayTopic(mc, requireTopic());
    const scan = await scanForReceipts(mc, replay.records);
    console.log(`findings settled already ${scan.settled}`);
    console.log(`waiting for a reward      ${scan.waiting.length}`);
    for (const w of scan.waiting) console.log(`   seq ${w.findingSeq} on ${w.target}`);
    console.log(`settleable now            ${scan.settleable.length}`);
    for (const s of scan.settleable) {
      console.log(`   seq ${s.findingSeq} on ${s.target}: ${s.realisedTinybar} tinybar at ${s.rewardTimestamp}`);
      const record: Record_ = {
        type: "RECEIPT", ts: String(Math.floor(Date.now() / 1000)), target: s.target,
        findingId: s.findingId, fixTxId: s.fixTxId,
        realisedTinybar: s.realisedTinybar.toString(), findingSeq: s.findingSeq,
      };
      const out = await pub.publish(record, { paid: true });
      if (!out.published) { console.log(`      NOT published: ${out.decision.reason}`); continue; }
      console.log(`      receipt at sequence ${out.result.sequenceNumber}, settling finding ${s.findingSeq}`);
    }
    if (scan.settleable.length === 0) console.log("nothing to settle on this pass");
  } finally {
    signer.close();
  }
}

/**
 * What the chain can show about which accounts are ours.
 *
 * Answers the question the declared list only asserts.
 */
async function related() {
  const agent = process.env["FALLOW_AGENT_ACCOUNT"]!;
  const scan = await scanRelated(mc, agent, SELF);
  console.log(`agent          ${scan.agent}`);
  console.log(`declared ours  ${scan.declared.join(", ") || "(none)"}`);
  console.log();
  console.log("what the chain shows:");
  if (scan.found.length === 0) console.log("  no related accounts found");
  for (const f of scan.found) {
    const mark = f.proven ? "PROVEN " : "flag   ";
    const dec = f.declared ? "declared" : "NOT declared";
    console.log(`  [${mark}] ${f.account.padEnd(14)} ${f.relationships.join(", ").padEnd(34)} ${dec}`);
  }
  console.log();
  if (scan.undeclaredProven.length > 0) {
    console.log(`PROBLEM: proven-related but not declared: ${scan.undeclaredProven.join(", ")}`);
    console.log("  these would be counted as external revenue. add them to FALLOW_SELF_ACCOUNTS.");
  } else {
    console.log("ok: every account the chain proves is ours is declared");
  }
  if (scan.payersNotDeclared.length > 0) {
    console.log();
    console.log(`for a human to judge: ${scan.payersNotDeclared.join(", ")}`);
    console.log("  these have paid us, which is NOT evidence of common control — every customer");
    console.log("  does. But the account an operator funds an agent from is usually their own,");
    console.log("  so decide each one rather than letting it default to external.");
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


/**
 * Sell a watch: acknowledge a payment that bought one.
 *
 * The payment is already on the chain by the time this runs — the buyer's
 * wallet submitted it — so nothing here decides whether it happened. It reads
 * the transfer, checks it credited the agent at least the watch price, and
 * writes the subscription to the topic so anybody replaying it, the
 * subscriber included, can see what is owed and until when.
 *
 *   pnpm agent sell-watch <account> <transactionId> [days]
 */
async function sellWatch() {
  const target = process.argv[3];
  const txId = process.argv[4];
  const days = Number(process.argv[5] ?? "30");
  if (!target || !txId) throw new Error("usage: sell-watch <account> <transactionId> [days]");
  if (!Number.isInteger(days) || days < 1) throw new Error("days must be a positive integer");

  const normalised = txId.replace("@", "-").replace(/\.(?=\d+$)/, "-");
  const body = await mc.get<{
    transactions?: {
      result?: string;
      consensus_timestamp?: string;
      transfers?: { account?: string; amount?: number | string }[];
    }[];
  }>(`/transactions/${normalised}`);
  const txs = body?.transactions ?? [];
  if (txs.length === 0) throw new Error(`the chain does not show ${normalised}`);

  const agent = process.env["FALLOW_AGENT_ACCOUNT"];
  if (!agent) throw new Error("FALLOW_AGENT_ACCOUNT is not set");
  const price = tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR);
  const paid = txs.find((t) => {
    if (t.result !== "SUCCESS") return false;
    const credit = (t.transfers ?? [])
      .filter((x) => x.account === agent)
      .reduce((a, x) => a + BigInt(Math.trunc(Number(x.amount ?? 0))), 0n);
    return credit >= price;
  });
  if (!paid) throw new Error(`${normalised} did not credit ${agent} at least ${price} tinybar`);

  const payer =
    (paid.transfers ?? [])
      .filter((x) => x.account !== agent && Number(x.amount ?? 0) < 0)
      .sort((a, b) => Number(a.amount ?? 0) - Number(b.amount ?? 0))[0]?.account ?? "unknown";

  // Expiry runs from CONSENSUS, not from this machine's clock. The payment's
  // timestamp is a fact the network agreed on; Date.now() here is not, and a
  // subscriber should not have to trust the seller's wall clock for the
  // length of the thing they bought.
  const paidAt = Math.floor(Number(String(paid.consensus_timestamp).split(".")[0]));
  const expires = String(paidAt + days * 86_400);

  const signer = AgentSigner.fromEnv();
  try {
    const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
    const out = await pub.publish(
      { type: "WATCH", ts: String(paidAt), target, payer, expires, txId: normalised },
      { paid: true },
    );
    if (!out.published) {
      console.log(`NOT published: ${out.decision.stance} — ${out.decision.reason}`);
      return;
    }
    console.log(`watch sold     ${target}`);
    console.log(`payer          ${payer}`);
    console.log(`paid at        ${paidAt} (consensus)`);
    console.log(`expires        ${expires} (${days} days)`);
    console.log(`sequence       ${out.result.sequenceNumber}`);
    console.log(`hashscan       https://hashscan.io/${network}/topic/${out.result.topicId}`);
  } finally {
    signer.close();
  }
}

/**
 * One watch pass: check everything owed a check, and say only what is new.
 *
 * Stateless by construction. What was true last time is not remembered, it is
 * read back off the topic — a finding already published for an account is one
 * the subscriber has already been told, so it is not told again. The pass is
 * therefore idempotent: run it twice in a minute and the second run publishes
 * nothing, and anybody can run it, the subscriber included.
 *
 * It ends with one BATCH over every observation, whether or not anything was
 * wrong. Without that, "no news" and "nobody looked" are indistinguishable
 * from outside, and a subscription whose silence cannot be told apart from
 * neglect is not worth paying for.
 *
 *   pnpm agent watch-pass [--dry]
 */

async function watchPass() {
  const dry = process.argv.includes("--dry");
  const nowSeconds = Math.floor(Date.now() / 1000);
  const agent = process.env["FALLOW_AGENT_ACCOUNT"];
  if (!agent) throw new Error("FALLOW_AGENT_ACCOUNT is not set");
  let replay = await replayTopic(mc, requireTopic());

  /*
   * Honour payments nobody has acknowledged yet.
   *
   * A buyer's wallet submits the transfer itself, so by the time anyone looks
   * the money has moved and no WATCH record exists for it. Requiring a human
   * to run `sell-watch` afterwards would mean a customer who paid correctly
   * gets nothing until someone notices — which is the same neglect this
   * product is sold to fix, pointed at its own customers.
   *
   * So the pass reads what the agent has been paid and writes the
   * subscriptions itself, using the one definition of a watch purchase in
   * `@fallow/agent/sales` — the same one the web deployment reads to show a
   * payment the topic has not caught up with. Two definitions of what was
   * bought is exactly how a buyer ends up told they are watched by one of
   * them and not watched by the other.
   */
  const unacknowledged = await findWatchSales(
    mc,
    agent,
    tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR),
    watchesAlreadyRecorded(replay.records),
  );
  /*
   * A second purchase adds thirty days; it does not reset them.
   *
   * `expires` was always `paidAt + thirty days`, and `activeWatches` keeps
   * the latest expiry per target, so buying again on day two bought one extra
   * day: two payments, thirty-one days of checks. That is the same shape of
   * fault as the one this change exists to fix — money taken, product not
   * delivered — just quieter, because the buyer is watched either way and has
   * to be counting to notice.
   *
   * So a term starts where the current one ends, and only starts at the
   * payment when there is nothing to extend. The figures are taken from the
   * records in hand rather than from a running total, so running the pass
   * twice cannot stack the same payment twice: a payment already acknowledged
   * is excluded by `watchesAlreadyRecorded` above.
   */
  const standing = new Map<string, number>();
  for (const { record } of replay.records) {
    if (record.type !== "WATCH") continue;
    const expires = Number(record.expires);
    if (!Number.isFinite(expires)) continue;
    standing.set(record.target, Math.max(standing.get(record.target) ?? 0, expires));
  }
  const termFor = (u: { target: string; paidAt: number }) => {
    const from = Math.max(standing.get(u.target) ?? 0, u.paidAt);
    const expires = from + WATCH_TERM_SECONDS;
    standing.set(u.target, expires);
    return expires;
  };

  if (unacknowledged.length > 0 && !dry) {
    const signer = AgentSigner.fromEnv();
    try {
      const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
      // Oldest first, so consecutive terms are written in the order bought.
      for (const u of [...unacknowledged].sort((a, b) => a.paidAt - b.paidAt)) {
        const expires = termFor(u);
        const out = await pub.publish(
          { type: "WATCH", ts: String(u.paidAt), target: u.target, payer: u.payer,
            expires: String(expires), txId: u.txId },
          { paid: true },
        );
        console.log(
          out.published
            ? `activated watch on ${u.target} for ${u.payer}, bound by the ${u.boundBy} (seq ${out.result.sequenceNumber})`
            : `could NOT activate ${u.target}: ${out.decision.reason}`,
        );
      }
    } finally {
      signer.close();
    }
    replay = await replayTopic(mc, requireTopic());
  } else if (unacknowledged.length > 0) {
    for (const u of [...unacknowledged].sort((a, b) => a.paidAt - b.paidAt)) {
      const expires = termFor(u);
      console.log(
        `--dry: would activate a watch on ${u.target} for ${u.payer}, ` +
          `bound by the ${u.boundBy}, until ${new Date(expires * 1000).toISOString().slice(0, 10)}`,
      );
    }
  }

  const live = activeWatches(replay.records, nowSeconds);

  if (live.size === 0) {
    console.log("no live watches; nothing is owed a check");
    return;
  }

  // Everything already said, so nothing is said twice.
  const told = new Set<string>();
  for (const { record } of replay.records) {
    if (record.type === "FINDING") told.add(`${record.target}|${record.findingId}`);
  }

  const net = await networkFromChain(mc);
  const observations: Observation[] = [];
  const due: { target: string; finding: Finding; digest: string }[] = [];

  for (const [target, w] of live) {
    const det = await detect(mc, target);
    const { snapshot } = await snapshotFromChain(mc, det, { network: net });
    const bp = buildBlueprint(snapshot);

    const acct = (snapshot as { account?: { staked_node_id?: number | null } }).account;
    const node = acct?.staked_node_id ?? null;
    const nodeRate =
      node === null
        ? null
        : Number(net.nodes.find((n) => Number(n.node_id) === Number(node))?.reward_rate_start ?? 0);
    const o = observe(bp, { node, rate: nodeRate });
    observations.push(o);

    const digest = blueprintDigest(bp);
    for (const f of bp.findings) {
      if (f.severity !== "costed") continue;
      if (told.has(`${target}|${f.id}`)) continue;
      due.push({ target, finding: f, digest });
    }

    const until = new Date(Number(w.expires) * 1000).toISOString().slice(0, 10);
    console.log(
      `checked ${target.padEnd(14)} node ${String(o.node).padEnd(5)} rate ${o.rate.padEnd(5)}` +
        ` of ${o.cap}  ${bp.counts.costed} costed  (until ${until})`,
    );
  }

  const pass = runPass(observations, new Map());
  console.log();
  console.log(`observations   ${pass.observations.length}`);
  console.log(`root           ${pass.root}`);
  console.log(`new to tell    ${due.length}`);

  if (dry) {
    console.log();
    console.log("--dry: nothing was published");
    for (const d of due) console.log(`  would tell ${d.target}: ${d.finding.id}`);
    return;
  }

  const signer = AgentSigner.fromEnv();
  try {
    const pub = new Publisher({ signer, topicId: requireTopic(), mirror: mc });
    for (const d of due) {
      const f = d.finding;
      if (f.severity !== "costed") continue;
      const out = await pub.publish(
        {
          type: "FINDING",
          ts: String(nowSeconds),
          target: d.target,
          findingId: f.id,
          severity: "costed",
          hbarPerYear: String(f.hbarPerYear),
          usdPerYear: String(f.usdPerYear),
          rate: String(f.rateUsed),
          txHash: d.digest,
        },
        { paid: true },
      );
      console.log(
        out.published
          ? `told ${d.target} about ${f.id} (seq ${out.result.sequenceNumber})`
          : `NOT told ${d.target}: ${out.decision.reason}`,
      );
    }

    if (pass.root) {
      const out = await pub.publishBatch([...pass.leaves], { paid: true });
      console.log(
        out.published
          ? `attested ${pass.leaves.length} observations, seq ${out.result.sequenceNumber}, root ${pass.root.slice(0, 16)}…`
          : `attestation NOT published: ${out.decision.reason}`,
      );
    }
  } finally {
    signer.close();
  }
}

const commands: Record<string, () => Promise<void>> = {
  status, "create-topic": createTopic, stake,
  "sell-watch": sellWatch, "watch-pass": watchPass,
  "publish-findings": publishFindings, "publish-finding": publishFinding,
  "book-costs": bookCosts, "book-revenue": bookRevenue,
  "check-receipts": checkReceipts, related, books,
};
const run = commands[cmd];
if (!run) {
  console.error(`unknown command ${cmd}. one of: ${Object.keys(commands).join(", ")}`);
  process.exit(2);
}
await run();
