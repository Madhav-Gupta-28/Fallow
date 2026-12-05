import type { Metadata } from "next";
import { Diagram } from "./Diagram";
import Link from "next/link";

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
      <p className="kicker">HOW IT WORKS</p>

      <h1 style={{ marginTop: "0.8rem", maxWidth: "15ch" }}>
        Read the account. Price it. <span className="hl">Hand it over.</span>
      </h1>

      <p className="lede lede-wide" style={{ marginTop: "1.3rem" }}>
        No oracle, no price feed, no model guessing. Integer arithmetic over fields anyone can
        fetch — and the one transaction at the end is yours to sign or refuse.
      </p>

      <Diagram />

      <section className="section">
        <p className="kicker">THE THREE READINGS</p>
        <div className="table-wrap" style={{ marginTop: "1.1rem" }}>
          <table className="ledger">
            <thead>
              <tr>
                <th>Step</th>
                <th>What happens</th>
                <th className="num">Costs you</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="typed">READ</td>
                <td>Hedera&apos;s mirror node is asked what your account has elected, what the nodes pay, and what you are owed.</td>
                <td className="num">nothing</td>
              </tr>
              <tr>
                <td className="typed">PRICE</td>
                <td>Each fault becomes a figure in dollars a year, printed beside the field it was decided from.</td>
                <td className="num">nothing</td>
              </tr>
              <tr>
                <td className="typed">HAND OVER</td>
                <td>The fix is built and given to you unsigned. It changes one field and nothing else.</td>
                <td className="num">~$0.0002</td>
              </tr>
            </tbody>
          </table>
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
            <p style={{ marginTop: "0.8rem" }}><strong>Custody.</strong> It holds no key of yours. A staking field is settable only by your own signature.</p>
          </div>
          <div>
            <span className="stamp">excluded</span>
            <p style={{ marginTop: "0.8rem" }}><strong>Advice.</strong> It prices what the chain says. What you do about it is yours.</p>
          </div>
          <div>
            <span className="stamp">excluded</span>
            <p style={{ marginTop: "0.8rem" }}><strong>A view of the future.</strong> Every figure is today&apos;s rate on today&apos;s balance.</p>
          </div>
          <div>
            <span className="stamp">excluded</span>
            <p style={{ marginTop: "0.8rem" }}><strong>Completeness.</strong> The total sums costed faults only, so it understates.</p>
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
                <td className="muted">the network publishes its own reward rate, so there is no feed to trust or to break</td>
              </tr>
              <tr>
                <td>A model in the scan path</td>
                <td className="muted">the same id read twice gives the same answer twice, and a judge can recompute it</td>
              </tr>
              <tr>
                <td>Floating-point money</td>
                <td className="muted">integer arithmetic throughout, so a figure cannot drift by a rounding mode</td>
              </tr>
              <tr>
                <td>Your signature</td>
                <td className="muted">the fix is handed over unsigned; a staking field is settable only by your own key</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <p className="kicker">CHECK IT YOURSELF</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "20ch" }}>
          Three claims, three commands.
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

      <section className="section">
        <p className="kicker">AND ON ITSELF</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "19ch" }}>It ran the survey on its own treasury first.</h2>
        <p className="lede lede-wide" style={{ marginTop: "1rem" }}>
          Fallow&apos;s account was unstaked. It published that finding to a public Hedera topic,
          then fixed it — in that order, so the prediction is timestamped before the outcome.
        </p>
        <p style={{ marginTop: "1.3rem" }}>
          <Link className="btn" href="/books">Read its books</Link>
        </p>
      </section>
    </main>
  );
}
