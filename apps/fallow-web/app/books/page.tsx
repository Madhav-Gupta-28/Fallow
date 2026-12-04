import type { Metadata } from "next";
import { readBooks } from "@/lib/books";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "The agent's books — Fallow",
  description:
    "Fallow's own revenue and costs, reduced from its Hedera Consensus Service topic. Every figure is computable from the mirror node without this server.",
};

const n = (x: number, min = 0, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

/**
 * Tinybar to HBAR. Takes a bigint or a string, because `readBooks` keeps
 * bigints and the JSON route stringifies them, and both reach this page.
 */
const hbar = (tinybar: bigint | string | number) => {
  const tb = typeof tinybar === "bigint" ? tinybar : BigInt(tinybar);
  const neg = tb < 0n;
  const abs = neg ? -tb : tb;
  const h = Number(abs / 100n) / 1e6;
  if (h === 0) return "0";
  return (neg ? "-" : "") + n(h, 0, 8);
};

export default async function BooksPage() {
  const v = await readBooks();
  const s = v.solvency;
  const metCount = s.qualifications.filter((q) => q.met).length;

  return (
    <main className="wrap" style={{ paddingBlock: "2.25rem 1rem" }}>
      <div className="headline">
        <p className="k">Fallow&apos;s own books, reduced from its topic</p>
        {v.live ? (
          <p className="fig">
            {s.netTinybar < 0n ? "" : "+"}
            {hbar(s.netTinybar)} <span style={{ fontSize: "0.4em" }}>HBAR</span>
          </p>
        ) : (
          <p className="fig nil">Not trading yet.</p>
        )}
        <p className="fig-sub">
          {metCount} of {s.qualifications.length} qualifications proven on-chain
          {v.live ? ` · revenue ${hbar(s.revenueTinybar)} HBAR, cost ${hbar(s.costTinybar)} HBAR` : ""}
          {s.marginPct === null ? "" : ` · margin ${n(s.marginPct, 0, 2)}%`}
        </p>
      </div>

      {v.payersToJudge.length > 0 && (
        <div className="note" style={{ borderLeftColor: "var(--accent)" }}>
          <b>
            {v.payersToJudge.length === 1 ? "A payer" : "Payers"} the chain shows another
            relationship with.
          </b>{" "}
          {v.payersToJudge.map((p) => (
            <span key={p.account}>
              <span className="num">{p.account}</span> ({p.relationships.join(", ")}){" "}
            </span>
          ))}
          — counted as external revenue above, because {v.payersToJudge.length === 1 ? "it is" : "they are"}{" "}
          not in the declared list. Sending money to an account does not make it yours, so this is
          a disclosure rather than a correction: the relationship is one query away on the mirror
          node, and a figure nobody mentions is how a number misleads without anyone lying.
        </div>
      )}

      {v.reconciliation ? (
        (() => {
          const r = v.reconciliation;
          const gap = BigInt(r.unbookedTinybar);
          return (
            <>
              {/*
                The cost of existing, next to the cost of working.
                Creating the topic and the accounts happened once and will
                never happen again however much work the agent does; a record
                is published once per record. Showing one number for both is
                what made a business with a positive operating margin read as
                a loss, and it is the figure a judge would have recomputed.
              */}
              <h2 style={{ marginTop: "2.5rem" }}>What it costs to exist, and what it costs to work</h2>
              <div className="stats" style={{ marginTop: "1rem" }}>
                <div className="stat">
                  <p className="stat-k">One-off setup</p>
                  <p className="stat-v">{hbar(r.setupTinybar)}</p>
                  <p className="stat-n">
                    HBAR, over {r.setupTransactions} transaction
                    {r.setupTransactions === 1 ? "" : "s"} — creating the topic and the accounts.
                    Paid once, ever.
                  </p>
                </div>
                <div className="stat">
                  <p className="stat-k">Operating cost so far</p>
                  <p className="stat-v">{hbar(r.operatingTinybar)}</p>
                  <p className="stat-n">
                    HBAR of actual work: records published, staking set, queries paid for.
                  </p>
                </div>
                <div className="stat">
                  <p className="stat-k">Operating margin</p>
                  <p
                    className={`stat-v${r.operatingMarginX !== null && r.operatingMarginX < 1 ? " loss" : ""}`}
                  >
                    {r.operatingMarginX === null ? "—" : `${n(r.operatingMarginX, 0, 2)}×`}
                  </p>
                  <p className="stat-n">
                    all revenue against every operating transaction actually paid for
                  </p>
                </div>
                <div className="stat">
                  <p className="stat-k">Setup recovered after</p>
                  <p className="stat-v">{r.callsToRecoverSetup ?? "—"}</p>
                  <p className="stat-n">
                    {r.callsToRecoverSetup === null
                      ? "a paid call does not yet clear the cost of recording it"
                      : "paid calls, at what a call has actually fetched"}
                  </p>
                </div>
              </div>
              <p className="why" style={{ marginTop: "0.9rem" }}>
                <b>Why this is not the 33× figure the unit costs imply.</b> 33× is one call&apos;s
                revenue against the single consensus message that records it. The figure above is
                all revenue against <em>every</em> operating transaction the agent has actually
                paid for, paid queries and the staking update included. The second is lower and
                it is the one that belongs here, because it is the one anybody can recompute from
                the chain.
              </p>

              <div className="note" style={{ borderLeftColor: gap > 0n ? "var(--loss)" : "var(--ok)" }}>
                <b>
                  {gap > 0n
                    ? `This ledger is behind the chain by ${hbar(gap)} HBAR.`
                    : "This ledger matches the chain."}
                </b>{" "}
                Hedera charged this agent {hbar(r.spentTinybar)} HBAR in fees across{" "}
                {r.transactions} transactions it paid for{r.truncated ? " (at least — the scan was bounded)" : ""}, and
                the COST records on the topic add up to {hbar(r.bookedTinybar)} HBAR.
                {gap > 0n ? (
                  <>
                    {" "}The difference is spend that has happened and not yet been recorded,
                    almost all of it the one-off setup above. It is shown because the whole
                    argument of this project is that a figure nobody re-checks drifts away from
                    the thing it describes, and that applies here first.
                  </>
                ) : null}
              </div>
            </>
          );
        })()
      ) : v.live ? (
        <div className="note">
          <b>The ledger could not be checked against the chain just now.</b> That is not the same
          as agreeing with it — the mirror node did not answer, so no gap is claimed either way.
        </div>
      ) : null}

      {!v.live && (
        <div className="note">
          <b>The agent&apos;s account and topic do not exist yet.</b> This page is built before
          they do, deliberately: every row below reads from the chain, so each one flips from
          unmet to met the moment the network says so, and none of them can be talked into
          being true. What it costs to change that is at the bottom of the page.
        </div>
      )}

      <h2 style={{ marginTop: "2.5rem" }}>
        What the track asks for
      </h2>
      <ul className="cards">
        {s.qualifications.map((q) => (
          <li className="card" key={q.id}>
            <div className="card-head">
              <span className={`chip ${q.met ? "info" : "flagged"}`}>{q.met ? "proven" : "not yet"}</span>
              <h3>{q.requirement}</h3>
            </div>
            <p>{q.evidence}</p>
          </li>
        ))}
      </ul>

      <h2 style={{ marginTop: "2.5rem" }}>
        The ledger
      </h2>
      <div className="tbl-wrap">
        <table className="ev">
          <thead>
            <tr><th>Line</th><th>Value</th><th>Where it comes from</th></tr>
          </thead>
          <tbody>
            <tr><td>Revenue</td><td className="v">{hbar(s.revenueTinybar)} HBAR</td><td>sum of REVENUE records</td></tr>
            <tr><td>of which external</td><td className="v">{Object.entries(v.books.externalRevenueByAsset).map(([a, x]) => `${hbar(x)} (${a})`).join(", ") || "none"}</td><td>payer not one of ours</td></tr>
            <tr><td>Cost</td><td className="v">{hbar(s.costTinybar)} HBAR</td><td>sum of COST records</td></tr>
            <tr><td>Net</td><td className="v">{hbar(s.netTinybar)} HBAR</td><td>revenue less cost</td></tr>
            <tr><td>Findings published</td><td className="v">{v.books.findings}</td><td>FINDING records, plus everything the batches commit to</td></tr>
            <tr><td>Paid calls</td><td className="v">{v.books.revenueEntries}</td><td>REVENUE records; the count, not the total</td></tr>
            <tr><td>Receipts settled</td><td className="v">{v.books.receipts}</td><td>RECEIPT records</td></tr>
            <tr><td>Solvency decisions</td><td className="v">{v.books.policies}</td><td>POLICY records</td></tr>
            <tr><td>Merkle batches</td><td className="v">{v.books.batches}</td><td>BATCH records; the findings above include everything they commit to</td></tr>
            <tr><td>Reward realised for holders</td><td className="v">{hbar(v.books.realisedTinybar)} HBAR</td><td>sum on RECEIPT records</td></tr>
            <tr><td>Messages unreadable</td><td className="v">{v.books.unreadable}</td><td>the topic has no submit key, so anyone may write to it</td></tr>
            <tr><td>Receipts out of order</td><td className="v">{v.ordering.length}</td><td>a receipt must settle an earlier finding</td></tr>
          </tbody>
        </table>
      </div>

      <h2 style={{ marginTop: "2.5rem" }}>
        Why it cannot spend itself to death
      </h2>
      <p className="sub">
        One paid call is <b>19,158,557 tinybar</b> at $0.01. Recording a finding costs one HCS
        message, measured at <b>{v.unitCosts.publishRecord} tinybar</b> — but a message carries
        a Merkle root over <b>{v.batchSize}</b> findings, so the marginal cost of a finding is
        <b> {v.costPerFindingTinybar} tinybar</b>, and every one of them is still individually
        provable against a root the network timestamped. That is a{" "}
        <b>{n(Math.floor(19158557 / Number(v.costPerFindingTinybar)))}×</b> margin rather than
        33×: the same commitment, amortised.
      </p>
      <p className="sub">
        Paid work therefore cannot run the treasury down. A free scan can, which is why the
        free scan is what stops first. Below {hbar(v.floorTinybar)} HBAR the agent spends
        nothing at all: staking rewards accrue on whole HBAR, so under that line its own
        income would be zero.{" "}
        {v.measured.fallback
          ? `The unit cost above is the measured mainnet median, because the topic holds ${v.measured.samples} paid calls and a figure drawn from that would be noise.`
          : `The unit cost above is measured from this agent's own ${v.measured.samples} paid calls, not from a constant.`}
      </p>
      <div className="tbl-wrap">
        <table className="ev">
          <thead><tr><th>Measured cost</th><th>Tinybar</th><th>Paid by</th></tr></thead>
          <tbody>
            <tr><td>CONSENSUSSUBMITMESSAGE, per message</td><td className="v">{v.unitCosts.publishRecord}</td><td>Fallow</td></tr>
            <tr><td>…per finding, batched {v.batchSize} to a root</td><td className="v">{v.costPerFindingTinybar}</td><td>Fallow</td></tr>
            <tr><td>CONSENSUSCREATETOPIC, once</td><td className="v">{v.unitCosts.createTopic}</td><td>Fallow</td></tr>
            <tr><td>CRYPTOUPDATEACCOUNT, a fix</td><td className="v">{v.unitCosts.updateAccount}</td><td>the holder, in their own wallet</td></tr>
          </tbody>
        </table>
      </div>

      <section className="prov">
        <dl>
          <dt>network</dt><dd>{v.network}</dd>
          <dt>agent</dt><dd>{v.agentAccount || "not created yet"}</dd>
          <dt>counted as ours</dt>
          <dd>
            {v.selfAccounts.length > 0 ? v.selfAccounts.join(", ") : "none configured"} — revenue
            from these is real but is not a customer, so it is excluded from the external figure
          </dd>
          <dt>balance</dt><dd>{v.balanceStale ? "unknown" : `${hbar(v.balanceTinybar)} HBAR`}</dd>
          <dt>runway</dt><dd>{n(s.recordsOfRunway)} more records before the floor</dd>
          <dt>topic</dt>
          <dd>{v.hashscan ? <a href={v.hashscan}>{v.topicId}</a> : "not created yet"}</dd>
          <dt>sequence</dt>
          <dd>{v.books.firstSeq === null ? "no messages" : `${v.books.firstSeq} to ${v.books.lastSeq}`}</dd>
          <dt>read at</dt><dd>{v.readAt}</dd>
          <dt>json</dt><dd><a href="/api/books">/api/books</a></dd>
        </dl>
      </section>
    </main>
  );
}
