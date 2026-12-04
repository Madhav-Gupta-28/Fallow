import type { Metadata } from "next";
import { GROUPS, TOTAL } from "@/lib/catalogue";
import Link from "next/link";

export const metadata: Metadata = {
  title: "What it checks — Fallow",
  description: "The twenty-six questions Fallow asks of a Hedera id, and why each one costs money.",
};

/**
 * The whole catalogue, in one table.
 *
 * The site claimed "staking is six of the twenty-six" and then never said
 * what the other twenty were. A number nobody can check is a boast; the list
 * is the only version of that sentence worth printing.
 *
 * Grouped by what it costs the reader rather than by which endpoint it came
 * from, because nobody opens this wondering which mirror route was called.
 */

export default function Checks() {
  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">THE CATALOGUE</p>
      <h1 style={{ marginTop: "0.8rem", maxWidth: "15ch" }}>
        All <span className="hl">{TOTAL} questions</span>, in full.
      </h1>
      <p className="lede lede-wide" style={{ marginTop: "1.3rem" }}>
        Every one is a free read of a public field. Paste an id and only the ones that apply
        to it are asked.
      </p>

      {GROUPS.map((g) => (
        <section className="section" key={g.head}>
          <p className="kicker">{g.of} · {g.rows.length} OF {TOTAL}</p>
          <h2 style={{ marginTop: "0.6rem" }}>{g.head}</h2>
          <div className="table-wrap" style={{ marginTop: "1rem" }}>
            <table className="ledger">
              <thead>
                <tr><th>It asks</th><th>Because</th></tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.asks}</td>
                    <td className="muted">{r.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section className="section">
        <div className="double-rule" style={{ marginBottom: "1.2rem" }} />
        <p>
          <Link className="btn btn-ink" href="/">Survey an id →</Link>
        </p>
      </section>
    </main>
  );
}
