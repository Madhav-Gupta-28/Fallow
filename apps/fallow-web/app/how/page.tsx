import type { Metadata } from "next";
import { Diagram } from "./Diagram";

export const metadata: Metadata = {
  title: "How it works — Fallow",
  description: "One picture: Fallow reads your account, prices what it finds, and hands you an unsigned transaction.",
};

/**
 * One diagram, and almost nothing else.
 *
 * The version this replaced said the same thing in three paragraphs, and
 * three paragraphs is a thing people skim. What survives it is the table of
 * what cannot happen, because an exclusion is the one claim a drawing cannot
 * make on its own.
 */
export default function HowPage() {
  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <h1 style={{ marginTop: "0.4rem", maxWidth: "15ch" }}>
        Read the account. Price it. <span className="hl">Hand it over.</span>
      </h1>

      <p className="lede lede-wide" style={{ marginTop: "1.3rem" }}>
        No oracle, no price feed, no model. Public fields, integer arithmetic, and one
        transaction at the end that is yours to sign or refuse.
      </p>

      <Diagram />

      <section className="section">
        {/*
          * This was a three-row table of full sentences sitting directly
          * under a diagram that already says the same thing in three boxes.
          * Three words and a price each is the whole content of it.
          */}
        <div className="grid-2" style={{ marginTop: "1.1rem" }}>
          <div>
            <p className="label">ONE · READ</p>
            <p style={{ margin: "0.5rem 0 0.3rem" }}>Hedera&apos;s mirror node, 26 questions.</p>
            <p className="typed muted" style={{ fontSize: 13, margin: 0 }}>costs you nothing</p>
          </div>
          <div>
            <p className="label">TWO · PRICE</p>
            <p style={{ margin: "0.5rem 0 0.3rem" }}>Each fault, in dollars a year.</p>
            <p className="typed muted" style={{ fontSize: 13, margin: 0 }}>costs you nothing</p>
          </div>
          <div>
            <p className="label">THREE · HAND OVER</p>
            <p style={{ margin: "0.5rem 0 0.3rem" }}>One unsigned transaction, one field.</p>
            <p className="typed muted" style={{ fontSize: 13, margin: 0 }}>~$0.0002, your key</p>
          </div>
        </div>
      </section>

      <section className="section">
        <p className="kicker" style={{ color: "var(--seal)" }}>EXCLUSIONS · ALL OF THEM</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "18ch" }}>
          Four things it <span className="struck">does not do</span>.
        </h2>
        <div className="grid-2" style={{ marginTop: "1.3rem" }}>
          <div>
            <span className="stamp">excluded</span>
            <p style={{ marginTop: "0.7rem" }}><strong>Custody.</strong> It holds no key of yours.</p>
          </div>
          <div>
            <span className="stamp">excluded</span>
            <p style={{ marginTop: "0.7rem" }}><strong>Advice.</strong> It prices; you decide.</p>
          </div>
          <div>
            <span className="stamp">excluded</span>
            <p style={{ marginTop: "0.7rem" }}><strong>The future.</strong> Today&apos;s rate, today&apos;s balance.</p>
          </div>
          <div>
            <span className="stamp">excluded</span>
            <p style={{ marginTop: "0.7rem" }}><strong>Completeness.</strong> Costed faults only, so it understates.</p>
          </div>
        </div>
      </section>

      <section className="section">
        <p className="kicker">DECISIONS</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "22ch" }}>
          What it refuses, and what that buys.
        </h2>
        {/*
          * The differentiators were paragraphs, and a paragraph is a thing
          * people skim. Each row is a capability deliberately not taken and
          * the property that refusing it produces — which is the only reason
          * any of them is worth refusing.
          */}
        <div className="table-wrap" style={{ marginTop: "1.1rem" }}>
          <table className="ledger">
            <thead>
              <tr><th>Refused</th><th>What that buys</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>An oracle</td>
                <td className="muted">the network publishes its own rate — no feed to trust, or to break</td>
              </tr>
              <tr>
                <td>A model in the scan path</td>
                <td className="muted">the same id twice gives the same answer twice</td>
              </tr>
              <tr>
                <td>Floating-point money</td>
                <td className="muted">integers throughout — no figure drifts by a rounding mode</td>
              </tr>
              <tr>
                <td>Your signature</td>
                <td className="muted">only your own key can set your staking field</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2 style={{ marginTop: "0.4rem", maxWidth: "20ch" }}>
          Four claims, four commands.
        </h2>
        <div className="table-wrap" style={{ marginTop: "1.1rem" }}>
          <table className="ledger">
            <thead>
              <tr><th>The claim</th><th>What proves it</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>A retry is not charged twice</td>
                <td className="typed" style={{ fontSize: 13 }}>pnpm prove:retry</td>
              </tr>
              <tr>
                <td>The fix is handed over unsigned</td>
                <td className="typed" style={{ fontSize: 13 }}>pnpm prove:unsigned</td>
              </tr>
              <tr>
                <td>The browser payment path works</td>
                <td className="typed" style={{ fontSize: 13 }}>pnpm prove:browser</td>
              </tr>
              <tr>
                <td>The figures match the chain</td>
                <td className="typed" style={{ fontSize: 13 }}>pnpm verify</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="typed muted" style={{ fontSize: 13, marginTop: "0.8rem" }}>
          each one runs against mainnet and prints what it found, including when that is nothing
        </p>
      </section>

    </main>
  );
}
