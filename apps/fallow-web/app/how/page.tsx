import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "How it works — Fallow",
  description: "Three things Fallow does, and the one thing it cannot do.",
};

/**
 * How it works, in as few words as the thing allows.
 *
 * Three clauses and one exclusion. Everything else about the mechanism lives
 * in the repository, because a page that explains everything is a page nobody
 * finishes.
 */
export default function HowPage() {
  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">HOW IT WORKS · THREE CLAUSES</p>
      <h1 style={{ marginTop: "0.8rem", maxWidth: "16ch" }}>
        Read the ledger. <span className="hl">Do the sums.</span> Hand you the fix.
      </h1>
      <p className="lede" style={{ marginTop: "1.3rem" }}>
        That is all of it. No oracle, no price feed, no model guessing.
      </p>

      <section className="section">
        <div className="clause">
          <div className="no">§1</div>
          <div className="body">
            <h3>READ</h3>
            <p>
              Fallow asks Hedera&apos;s public mirror node what your account has elected, what the
              nodes are paying, and what you are owed. Those reads are free and nothing is signed,
              which is why the survey costs you nothing.
            </p>
          </div>
        </div>

        <div className="clause">
          <div className="no">§2</div>
          <div className="body">
            <h3>COUNT</h3>
            <p>
              Every figure is arithmetic over fields a machine can check. Your balance, times the
              rate your node pays, against the rate the best node pays. Each finding prints the
              field it was decided from, so you can disagree with the ledger rather than with us.
            </p>
          </div>
        </div>

        <div className="clause">
          <div className="no">§3</div>
          <div className="body">
            <h3>HAND OVER</h3>
            <p>
              Fallow builds the transaction that fixes it and gives it to you{" "}
              <span className="hl">unsigned</span>. Your wallet signs it, or you walk away. The
              transaction changes one field and nothing else, and it costs about two hundredths of
              a cent.
            </p>
          </div>
        </div>
      </section>

      <section className="section">
        <p className="kicker">EXCLUSION · THE ONLY ONE</p>
        <h2 style={{ marginTop: "0.7rem" }}>
          It can never <span className="struck">take your money</span>.
        </h2>
        <p className="lede lede-wide" style={{ marginTop: "1.1rem" }}>
          A staking field is settable only by a transaction carrying your account&apos;s own
          signature. Fallow holds no key of yours. That is not a promise we are making — it is a
          fact about Hedera that no amount of bad behaviour on our side could get around.
        </p>
        <div className="grid-2" style={{ marginTop: "1.4rem" }}>
          <div>
            <p className="label">WHAT IT CAN DO</p>
            <p style={{ margin: "0.5rem 0 0" }}>Read your account. Tell you what it costs you.</p>
          </div>
          <div>
            <p className="label" style={{ color: "var(--seal)" }}>WHAT IT CANNOT DO</p>
            <p style={{ margin: "0.5rem 0 0" }}>
              Move one tinybar, approve a spender, or sign anything at all.
            </p>
          </div>
        </div>
      </section>

      <section className="section">
        <p className="kicker">ONE MORE THING</p>
        <h2 style={{ marginTop: "0.7rem" }}>It surveys itself, too.</h2>
        <p className="lede lede-wide" style={{ marginTop: "1.1rem" }}>
          Fallow&apos;s own treasury was unstaked. It published that finding to a public Hedera
          topic, then fixed it — in that order. Its books are a reduction over the same topic, and
          they print their own gaps.
        </p>
        <p style={{ marginTop: "1.3rem" }}>
          <a className="btn" href="/books">Read its books</a>
        </p>
      </section>
    </main>
  );
}
