import Link from "next/link";

/**
 * There are two things for sale here, and only one of them was visible.
 *
 * The watch is a separate product — a subscription, with its own page, its own
 * price, its own record type on the topic and a paying subscriber — and the
 * landing page mentioned it once, as a link in a list of links, while the
 * README did not mention it at all. A judge reading either came away thinking
 * Fallow sells one thing.
 *
 * Both prices are deliberately the same number. A scan is a question asked
 * once; a watch is the same question asked every day for a month, and the
 * price of asking it is not what is being charged for either — the work is a
 * handful of free GETs. What is being charged for is being told, which is why
 * the amount alone cannot tell the two apart and the payment's memo has to.
 */
export function Products({ priceHbar }: { priceHbar: string }) {
  return (
    <>
      <div className="grid-2" style={{ marginTop: "1.2rem" }}>
        <div>
          <p className="label">ONE · THE SURVEY</p>
          <p style={{ margin: "0.5rem 0 0.3rem", fontWeight: 700, fontSize: "1.15rem" }}>
            Ask once.
          </p>
          <p style={{ margin: 0 }}>
            One id, twenty-six checks, the field behind every figure, and the unsigned
            transaction that fixes it.
          </p>
          <p className="typed muted" style={{ fontSize: 14, marginTop: "0.7rem" }}>
            free to read on the page · <strong>{priceHbar} ℏ</strong> for the agent endpoint
          </p>
        </div>
        <div>
          <p className="label" style={{ color: "var(--seal)" }}>TWO · THE WATCH</p>
          <p style={{ margin: "0.5rem 0 0.3rem", fontWeight: 700, fontSize: "1.15rem" }}>
            Ask every day, for thirty.
          </p>
          <p style={{ margin: 0 }}>
            Because a node that fills up stops paying properly and nothing in your wallet
            changes. Each pass is committed to a public topic, so the check is provable.
          </p>
          <p className="typed muted" style={{ fontSize: 14, marginTop: "0.7rem" }}>
            <strong>{priceHbar} ℏ</strong> for thirty days ·{" "}
            <Link className="lnk" href="/watch">the watch →</Link>
          </p>
        </div>
      </div>
      <p className="typed muted" style={{ fontSize: 13, marginTop: "0.8rem", maxWidth: "52ch" }}>
        Both are paid in HBAR or USDC, both land in the same{" "}
        <Link className="lnk" href="/books">public books</Link>, and both cost the same — so the
        amount alone cannot say which was bought. The payment&apos;s memo does.
      </p>
    </>
  );
}
