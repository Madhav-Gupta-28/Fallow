import { Id } from "@/app/Hashscan";

/**
 * Every transaction behind the totals, as the chain shows them.
 *
 * A total is the one kind of figure a reader cannot check. This page argues
 * that an unchecked number drifts from the thing it describes, and then asked
 * to be believed about its own arithmetic — the sums were there and the rows
 * that make them up were not.
 *
 * Collapsed, because it is the appendix and not the argument, and because at
 * forty rows and growing it would otherwise be most of the page. Open it and
 * every row links to the transaction on HashScan, so a row is checked against
 * Hedera rather than against this table.
 *
 * `treatedAs` is the part worth reading. It says what the reconciliation did
 * with each row, including the two cases a naive sum gets wrong: `moved` is
 * money that left the account and landed in another of ours, which is not a
 * cost, and `in` is money that arrived, which is reconciled as revenue
 * separately. Both used to be invisible, and the first of them had the books
 * overstating spend by about an HBAR.
 */

type Line = {
  transactionId: string;
  consensusTimestamp: string;
  kind: string;
  netTinybar: string;
  countedTinybar: string;
  counterparty: string | null;
  counterpartyIsSelf: boolean;
  treatedAs: "in" | "setup" | "operating" | "moved" | "none";
};

const HOW: Record<Line["treatedAs"], { label: string; title: string; colour?: string }> = {
  in: {
    label: "arrived",
    title: "money came in — reconciled as revenue, not cost",
    colour: "var(--sign)",
  },
  operating: { label: "operating", title: "recurring cost: the work of publishing and transacting" },
  setup: { label: "setup", title: "one-off cost of coming into existence — paid once, ever" },
  moved: {
    label: "moved",
    title: "it left this account and landed in another of ours, so it is not a cost",
  },
  none: { label: "net zero", title: "nothing moved on balance" },
};

/** Tinybar as HBAR, with an explicit sign, because direction is the point. */
const hbar = (tinybar: string) => {
  const n = Number(tinybar) / 1e8;
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(8).replace(/0+$/, "").replace(/\.$/, "")}`;
};

/**
 * The same figure with no sign, for prose.
 *
 * "+2.1 HBAR left this account" and "-2.1 HBAR left this account" are both
 * wrong in a sentence that already says which way it went; the sign belongs
 * in a column, where there is nothing else to say it.
 */
const plain = (tinybar: string) => {
  const n = Math.abs(Number(tinybar)) / 1e8;
  return n.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
};

const when = (consensus: string) => {
  const secs = Number(String(consensus).split(".")[0]);
  if (!Number.isFinite(secs)) return String(consensus);
  return new Date(secs * 1000).toISOString().replace("T", " ").slice(0, 16);
};

/** `0.0.X-1796470554-579430379` is what HashScan wants in a URL. */
const txUrl = (id: string) =>
  `https://hashscan.io/mainnet/transaction/${encodeURIComponent(id)}`;

export function Ledger({
  lines, truncated, spentTinybar,
}: {
  lines: readonly Line[];
  truncated: boolean;
  /** The total the page prints, so the column can be shown to reach it. */
  spentTinybar: string;
}) {
  if (lines.length === 0) return null;

  const arrived = lines.filter((l) => l.treatedAs === "in").length;
  const out = lines.length - arrived;

  /*
   * The footer is the whole reason this table exists.
   *
   * It was built with one amount column — net movement — under a heading that
   * says "add it up yourself", and the column did not add up: 400,910,033
   * tinybar against the 190,910,033 the page reports as spend. The 2.1 HBAR
   * difference is real and correct, and it is the netting the books do for
   * money that left this account and landed in another of ours. Showing one
   * column and inviting the arithmetic was the bug; showing both columns, and
   * proving the second reaches the total, is the fix.
   */
  const countedSum = lines.reduce((a, l) => a + BigInt(l.countedTinybar), 0n);
  const netOut = lines.reduce(
    (a, l) => (BigInt(l.netTinybar) < 0n ? a - BigInt(l.netTinybar) : a),
    0n,
  );
  const netted = netOut - countedSum;
  const reaches = countedSum === BigInt(spentTinybar);

  return (
    <details className="ev" style={{ marginTop: "1.6rem" }}>
      <summary>
        every transaction behind these figures — {lines.length} of them, {arrived} in and {out} out
      </summary>

      <p className="typed muted" style={{ fontSize: 13, margin: "0.8rem 0 0.9rem" }}>
        Newest first. The amount is this account&apos;s <strong>net movement</strong> in the
        transaction&apos;s transfer list, not the fee it was charged — when this agent buys
        something over x402 the facilitator is the payer of record, so the fee field names
        somebody else and three real purchases would read as nothing at all.
        {truncated && " The history was long enough to hit the page bound, so this is the most recent part of it."}
      </p>

      <div className="table-wrap">
        <table className="ledger">
          <thead>
            <tr>
              <th>When (UTC)</th>
              <th>Type</th>
              <th>Counterparty</th>
              <th className="num">Moved</th>
              <th className="num">Counted</th>
              <th>Treated as</th>
              <th>Record</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const how = HOW[l.treatedAs];
              const negative = Number(l.netTinybar) < 0;
              return (
                <tr key={l.transactionId + l.consensusTimestamp}>
                  <td className="typed" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                    {when(l.consensusTimestamp)}
                  </td>
                  <td className="typed muted" style={{ fontSize: 12 }}>
                    {l.kind.replace(/^CRYPTO/, "").toLowerCase()}
                  </td>
                  <td className="typed" style={{ fontSize: 12 }}>
                    {l.counterparty ? (
                      <>
                        <Id id={l.counterparty} />
                        {l.counterpartyIsSelf && (
                          <span className="muted" title="an account we have declared as ours">
                            {" "}
                            · ours
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="muted" title="only network fees moved — no other party">
                        network only
                      </span>
                    )}
                  </td>
                  <td
                    className="num"
                    style={{ whiteSpace: "nowrap", color: negative ? undefined : "var(--sign)" }}
                  >
                    {hbar(l.netTinybar)}
                  </td>
                  <td className="num muted" style={{ whiteSpace: "nowrap" }}>
                    {l.countedTinybar === "0" ? (
                      <span
                        title={
                          l.treatedAs === "in"
                            ? "money arrived — counted as revenue, not as cost"
                            : "not counted as cost: it landed in another account of ours"
                        }
                      >
                        —
                      </span>
                    ) : (
                      hbar("-" + l.countedTinybar)
                    )}
                  </td>
                  <td className="typed" style={{ fontSize: 12 }}>
                    <span title={how.title} style={how.colour ? { color: how.colour } : undefined}>
                      {how.label}
                    </span>
                  </td>
                  <td className="typed" style={{ fontSize: 12 }}>
                    {l.transactionId ? (
                      <a
                        className="lnk"
                        href={txUrl(l.transactionId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={l.transactionId}
                      >
                        HashScan ↗
                      </a>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: "3px double var(--ink)" }}>
              <td colSpan={3} className="typed" style={{ fontSize: 12 }}>
                <strong>total</strong>
              </td>
              <td className="num" style={{ whiteSpace: "nowrap" }}>
                {hbar("-" + netOut.toString())}
              </td>
              <td className="num" style={{ whiteSpace: "nowrap", fontWeight: 700 }}>
                {hbar("-" + countedSum.toString())}
              </td>
              <td colSpan={2} className="typed muted" style={{ fontSize: 12 }}>
                {reaches ? "= the spend above" : "does NOT match the spend above"}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="typed muted" style={{ fontSize: 13, marginTop: "0.9rem" }}>
        <strong>Why the two columns differ.</strong> {plain(netted.toString())} HBAR left this
        account and landed in another account we have{" "}
        <a className="lnk" href="#declared">declared as ours</a> — funding its own test buyer. That
        is money moved, not money spent, so it is netted out of the cost and shown here rather
        than quietly dropped. The <strong>Counted</strong> column adds to{" "}
        <span className="num">{countedSum.toString()}</span> tinybar, which is the spend figure
        this page reports{reaches ? "" : " — and it currently does not match, which is a fault"}.
      </p>
    </details>
  );
}
