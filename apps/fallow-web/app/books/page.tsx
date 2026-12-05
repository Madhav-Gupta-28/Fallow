import type { Metadata } from "next";
import { readBooks } from "@/lib/books";
import { Flow } from "./Flow";

/*
 * Rendered at most once every 45 seconds, not once per visitor.
 *
 * `force-dynamic` meant every single request re-rendered this page and
 * re-read Hedera's mirror node. The in-process memo helped only within one
 * warm instance, and serverless keeps handing you new ones, so most visitors
 * paid the full read. Measured against production: a fresh render costs
 * roughly half a second, and every visitor was paying it.
 *
 * The topic does not change between two people opening this a second apart,
 * and the page prints the moment it read, so what is shown stays checkable
 * either way.
 */
export const revalidate = 45;

export const metadata: Metadata = {
  title: "Its own books — Fallow",
  description:
    "Fallow's revenue and costs, reduced from its public Hedera topic and checked against the chain, gaps included.",
};

const n = (x: number, min = 0, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

/** Tinybar to HBAR. Takes a bigint or a string: readBooks keeps bigints, the JSON route stringifies. */
const hbar = (tinybar: bigint | string | number) => {
  const tb = typeof tinybar === "bigint" ? tinybar : BigInt(tinybar);
  const neg = tb < 0n;
  const abs = neg ? -tb : tb;
  const h = Number(abs / 100n) / 1e6;
  if (h === 0) return "0";
  return (neg ? "−" : "") + n(h, 0, 6);
};

export default async function BooksPage() {
  const v = await readBooks();
  const s = v.solvency;
  const r = v.reconciliation;
  const met = s.qualifications.filter((q) => q.met).length;
  const gap = r ? BigInt(r.unbookedTinybar) : 0n;
  const over = r ? BigInt(r.overbookedTinybar) : 0n;
  // What the headline's own label describes: revenue against the recurring
  // cost of doing the work, with the one-off cost of existing kept out of it.
  const workNet = r
    ? BigInt(s.revenueTinybar) - BigInt(r.operatingTinybar)
    : BigInt(s.netTinybar);

  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">ITS OWN BOOKS · REDUCED FROM THE TOPIC</p>

      <h1 style={{ marginTop: "0.8rem", maxWidth: "17ch" }}>
        The surveyor <span className="hl">surveys itself</span>.
      </h1>

      <p className="lede lede-wide" style={{ marginTop: "1.3rem" }}>
        An agent that cannot pay for itself is a tool. Every figure below is replayed from a
        public Hedera topic and checked against the chain — including the parts that do not
        flatter us.
      </p>

      {v.live ? (
        <div className="sheet sheet-pad" style={{ marginTop: "1.8rem", display: "flex", gap: "2rem", flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ flex: "1 1 18rem" }}>
            {/*
              * The headline said "revenue, less what it cost to work" over a
              * number that also subtracted the one-off cost of existing. The
              * label described one figure and the figure was another, which is
              * the fault this whole site is about. It now shows what it says,
              * and the all-in total — the less flattering one — sits beside it
              * rather than being dropped.
              */}
            <p className="label muted">REVENUE, LESS WHAT IT COST TO WORK</p>
            <p className="num" style={{ fontSize: "clamp(2.2rem,6vw,3.6rem)", lineHeight: 1, fontWeight: 700, margin: "0.4rem 0", color: workNet < 0n ? "var(--seal)" : "var(--sign)" }}>
              {workNet < 0n ? "" : "+"}{hbar(workNet)} ℏ
            </p>
            <p className="typed muted" style={{ fontSize: 14, margin: 0 }}>
              {hbar(s.revenueTinybar)} earned · {r ? hbar(r.operatingTinybar) : "0"} spent working
            </p>
            {r && (
              <p className="typed muted" style={{ fontSize: 14, margin: "0.7rem 0 0" }}>
                All in, including the {hbar(r.setupTinybar)} ℏ it cost to exist at all:{" "}
                <strong style={{ color: "var(--seal)" }}>{hbar(s.netTinybar)} ℏ</strong>
              </p>
            )}
          </div>
          <div className={`seal ${met === s.qualifications.length ? "blue" : ""}`} style={{ ["--s" as string]: "142px" }}>
            {met} of {s.qualifications.length}
            <big>met</big>
            proven on chain
          </div>
        </div>
      ) : (
        <div className="sheet sheet-pad" style={{ marginTop: "1.6rem" }}>
          <p style={{ margin: 0 }}>
            <strong>The agent&apos;s account and topic do not exist yet.</strong> Every row below
            reads from the chain, so each flips the moment the network says so.
          </p>
        </div>
      )}

      {r && (
        <section className="section">
          <p className="kicker">SCHEDULE C · WHAT IT COSTS TO EXIST, AND TO WORK</p>
          <h2 style={{ marginTop: "0.7rem" }}>
            Setting up is paid once. <span className="hl">Working is paid per job.</span>
          </h2>

          <Flow
            setupTinybar={r.setupTinybar}
            operatingTinybar={r.operatingTinybar}
            revenueTinybar={String(s.revenueTinybar)}
          />

          <div className="grid-2" style={{ marginTop: "1.6rem" }}>
            <div>
              <p className="label muted">ONE-OFF SETUP</p>
              <p className="num" style={{ fontSize: "1.6rem", fontWeight: 700, margin: "0.4rem 0 0.3rem" }}>{hbar(r.setupTinybar)} ℏ</p>
              <p className="typed muted" style={{ fontSize: 13, margin: 0 }}>
                {r.setupTransactions} transaction{r.setupTransactions === 1 ? "" : "s"} — the topic and the accounts
              </p>
            </div>
            <div>
              <p className="label muted">OPERATING, SO FAR</p>
              <p className="num" style={{ fontSize: "1.6rem", fontWeight: 700, margin: "0.4rem 0 0.3rem" }}>{hbar(r.operatingTinybar)} ℏ</p>
              <p className="typed muted" style={{ fontSize: 13, margin: 0 }}>records published, data bought, staking set</p>
            </div>
            <div>
              <p className="label muted">OPERATING MARGIN</p>
              <p className="num" style={{ fontSize: "1.6rem", fontWeight: 700, margin: "0.4rem 0 0.3rem", color: (r.operatingMarginX ?? 0) >= 1 ? "var(--sign)" : "var(--seal)" }}>
                {r.operatingMarginX === null ? "—" : `${n(r.operatingMarginX, 0, 2)}×`}
              </p>
              <p className="typed muted" style={{ fontSize: 13, margin: 0 }}>all revenue over every operating transaction</p>
            </div>
            <div>
              <p className="label muted">SETUP RECOVERED AFTER</p>
              <p className="num" style={{ fontSize: "1.6rem", fontWeight: 700, margin: "0.4rem 0 0.3rem" }}>{r.callsToRecoverSetup ?? "—"}</p>
              <p className="typed muted" style={{ fontSize: 13, margin: 0 }}>paid calls, at what one has actually fetched</p>
            </div>
          </div>

          <p className="why" style={{ marginTop: "1.2rem" }}>
            <b>Not the 53.8× the unit costs imply.</b> 53.8× is one call&apos;s revenue against
            the single message recording it. This is all revenue against <em>every</em> operating
            transaction actually paid for — lower, and the one anybody can recompute. The figure
            here said 33× until today, which was that same division done with the median fee
            across <em>every</em> submitter on the topic rather than with what Fallow is charged.
          </p>
        </section>
      )}

      {r && (
        <section className="section">
          <p className="kicker">THE RECONCILIATION</p>
          <h2 style={{ marginTop: "0.7rem" }}>
            {/*
              * Three states, not two. The heading used to read "matches the
              * chain" whenever the ledger was not behind it, which included
              * the case it was actually in: ahead of it, claiming spend the
              * chain never charged. Saying "matches" above a row showing a
              * whole HBAR of disagreement is the exact failure this page is
              * supposed to catch.
              */}
            {gap > 0n ? (
              <>This ledger is <span className="hl">behind the chain</span>.</>
            ) : over > 0n ? (
              <>This ledger claims <span className="hl">more than the chain shows</span>.</>
            ) : (
              <>This ledger matches the chain.</>
            )}
          </h2>
          <div className="table-wrap" style={{ marginTop: "1.2rem" }}>
            <table className="ledger">
              <tbody>
                <tr>
                  <td>Hedera charged the agent, over {r.transactions} transactions</td>
                  <td className="num">{hbar(r.spentTinybar)} ℏ</td>
                </tr>
                <tr>
                  <td>The COST records on the topic add up to</td>
                  <td className="num">{hbar(r.bookedTinybar)} ℏ</td>
                </tr>
                <tr>
                  <td><strong>Spend not yet recorded</strong></td>
                  <td className="num" style={{ color: gap > 0n ? "var(--seal)" : "inherit", fontWeight: 700 }}>
                    {hbar(r.unbookedTinybar)} ℏ
                  </td>
                </tr>
                <tr>
                  <td><strong>Recorded that the chain does not show</strong></td>
                  <td className="num" style={{ color: BigInt(r.overbookedTinybar) > 0n ? "var(--seal)" : "inherit", fontWeight: 700 }}>
                    {hbar(r.overbookedTinybar)} ℏ
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="typed muted" style={{ fontSize: 13, marginTop: "0.8rem" }}>
            shown because a figure nobody re-checks drifts away from the thing it describes — the
            whole argument of this project, applied here first. The second row existed only after
            this page was audited: the check ran one way, asking whether the ledger had missed
            anything and never whether it claimed too much, so books that overstated by nearly a
            whole HBAR reported a clean zero under a heading that said they matched.
          </p>
        
          {r.unconvertible.length > 0 && (
            <p className="why" style={{ marginTop: "1.2rem", borderLeftColor: "var(--seal)" }}>
              <b>Booked in an asset with no published price.</b>{" "}
              {r.unconvertible.join("; ")} — left out of the tinybar total above rather than added
              to it, because a total that absorbs units it cannot convert is wrong by however many
              decimal places separate them.
            </p>
          )}

          {r.uncounted.length > 0 && (
            <div style={{ marginTop: "1.4rem" }}>
              <p className="kicker">ARRIVED, NOT COUNTED AS A SALE</p>
              <div className="table-wrap" style={{ marginTop: "0.7rem" }}>
                <table className="ledger">
                  <tbody>
                    {r.uncounted.map((u, i) => (
                      <tr key={`${u.payer}:${i}`}>
                        <td className="typed" style={{ fontSize: 14 }}>{u.payer}</td>
                        <td className="num">
                          {/* In the asset it arrived in. A token credit reported
                              in HBAR would be a second, quieter misstatement, and
                              a scale this page cannot know is not invented. */}
                          {u.token === undefined
                            ? `${hbar(u.amountTinybar)} ℏ`
                            : u.token.decimals === null
                              ? `${u.token.units} units · token ${u.token.id}`
                              : `${(Number(u.token.units) / 10 ** u.token.decimals).toFixed(u.token.decimals)} · token ${u.token.id}`}
                        </td>
                        <td className="muted" style={{ fontSize: 14 }}>{u.why}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="typed muted" style={{ fontSize: 13, marginTop: "0.7rem" }}>
                money that reached this account and is in none of the figures above. Dropping it is
                right — seed capital is not income — but dropping it in silence is how every other
                fault on this page stayed hidden, so it is listed instead.
              </p>
            </div>
          )}
        </section>
      )}

      {v.payersToJudge.length > 0 && (
        <section className="section">
          <p className="kicker" style={{ color: "var(--seal)" }}>DISCLOSURE</p>
          <h2 style={{ marginTop: "0.7rem" }}>
            A payer the chain shows <span className="hl">another tie to</span>.
          </h2>
          <div className="table-wrap" style={{ marginTop: "1.1rem" }}>
            <table className="ledger">
              <thead><tr><th>Account</th><th>What the chain also shows</th></tr></thead>
              <tbody>
                {v.payersToJudge.map((p) => (
                  <tr key={p.account}>
                    <td className="typed">{p.account}</td>
                    <td className="typed">{p.relationships.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="why" style={{ marginTop: "1rem" }}>
            Counted as external revenue above, because it is not in the declared list. Sending
            money to an account does not make it yours — every customer does that. So this is a
            disclosure, not a correction: the tie is one query away, and a figure nobody mentions
            is how a number misleads without anyone lying.
          </p>
        </section>
      )}

      <section className="section">
        <p className="kicker">THE QUALIFICATIONS</p>
        <h2 style={{ marginTop: "0.7rem" }}>What the track asks for.</h2>
        <div style={{ marginTop: "1.2rem" }}>
          {s.qualifications.map((q, i) => (
            <div className="clause" key={q.id}>
              <div className="no">§{i + 1}</div>
              <div className="body">
                <div style={{ display: "flex", gap: "0.8rem", alignItems: "baseline", flexWrap: "wrap" }}>
                  <h3 style={{ flex: "1 1 18rem", fontFamily: "var(--font-serif)", fontSize: "1.12rem", textTransform: "none", letterSpacing: 0 }}>
                    {q.requirement}
                  </h3>
                  <span className={`stamp ${q.met ? "blue" : ""}`}>{q.met ? "met" : "not yet"}</span>
                </div>
                <p className="typed muted" style={{ fontSize: 13.5, marginTop: "0.4rem" }}>{q.evidence}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <p className="kicker">DECLARED</p>
        <h2 style={{ marginTop: "0.7rem" }}>Accounts we say are ours.</h2>
        <p className="lede lede-wide" style={{ marginTop: "1rem" }}>
          Revenue from any of these is not external and is never counted as such. Published here
          so the claim can be checked rather than believed.
        </p>
        <p className="typed" style={{ marginTop: "0.9rem" }}>
          {v.selfAccounts.join(" · ") || "none declared"}
        </p>
        <p style={{ marginTop: "1.3rem" }}>
          <a className="btn" href={`https://hashscan.io/mainnet/topic/${v.topicId}`}>
            Read the topic yourself
          </a>
        </p>
      </section>
    </main>
  );
}
