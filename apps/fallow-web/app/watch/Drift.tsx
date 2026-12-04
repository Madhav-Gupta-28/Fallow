/**
 * Why a one-off survey is not enough, drawn rather than argued.
 *
 * The paragraph this replaces took four sentences to say that your wallet's
 * display and your actual income are two different lines, and that they come
 * apart without either of them looking wrong. Two lines on one axis says it
 * at a glance: the flat one is what you are shown, the one that steps down is
 * what you are paid, and the gap between them is what a watch is for.
 *
 * The shape is the argument, so the numbers are deliberately unlabelled —
 * this is not a measurement of any particular account, and putting an axis on
 * it would invite it to be read as one. The real measured figures are in the
 * table directly below it.
 */
export function Drift() {
  return (
    <figure style={{ margin: "1.5rem 0 0" }}>
      <div className="sheet" style={{ padding: "1.3rem", overflowX: "auto" }}>
        <svg
          viewBox="0 0 900 310"
          width="100%"
          style={{ minWidth: 600, display: "block" }}
          role="img"
          aria-label="Two lines over time: what your wallet shows stays flat, while what you actually earn steps down when the node fills up. The gap is what a watch catches."
        >
          <defs>
            <marker id="dar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="#d4161b" />
            </marker>
          </defs>

          {/* the gap, shaded */}
          <path d="M430 96 L832 96 L832 196 L430 196 Z" fill="#d4161b" opacity="0.07" />

          {/* what you are actually paid — leaves the line and stays below it */}
          <path d="M430 96 L430 196 L832 196" stroke="#d4161b" strokeWidth="3" fill="none" />
          <text x="824" y="186" textAnchor="end" fontFamily="var(--font-mono)" fontSize="14" fontWeight="700" fill="#d4161b">
            WHAT YOU ARE ACTUALLY PAID
          </text>

          {/* what the wallet shows — flat the whole way, drawn last so it stays black */}
          <path d="M70 96 L832 96" stroke="#111" strokeWidth="3" fill="none" />
          <text x="70" y="80" fontFamily="var(--font-mono)" fontSize="14" fontWeight="700" fill="#111">
            WHAT YOUR WALLET SHOWS — UNCHANGED
          </text>

          {/* the moment they come apart */}
          <line x1="430" y1="60" x2="430" y2="250" stroke="#5f5a51" strokeWidth="1.5" strokeDasharray="5 5" />
          <circle cx="430" cy="96" r="6" fill="#d4161b" />
          <text x="448" y="140" fontFamily="var(--font-serif)" fontSize="18" fill="#111">
            the node filled up
          </text>
          <text x="448" y="162" fontFamily="var(--font-mono)" fontSize="13" fill="#5f5a51">
            nothing in your wallet changed
          </text>

          {/* what the watch does */}
          <path d="M470 258 L470 212" stroke="#d4161b" strokeWidth="2.5" fill="none" markerEnd="url(#dar)" />
          <text x="484" y="272" fontFamily="var(--font-mono)" fontSize="14" fontWeight="700" fill="#d4161b">
            FALLOW WRITES TO YOU HERE
          </text>

          {/* time */}
          <line x1="70" y1="250" x2="832" y2="250" stroke="#111" strokeWidth="1.5" />
          <text x="70" y="294" fontFamily="var(--font-mono)" fontSize="13" fill="#5f5a51">time →</text>
        </svg>
      </div>
      <figcaption className="typed muted" style={{ fontSize: 13, marginTop: "0.7rem" }}>
        FIG. 1 · the gap a one-off survey cannot see
      </figcaption>
    </figure>
  );
}
