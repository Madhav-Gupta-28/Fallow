/**
 * Fallow as a participant in the market, not just a tool pointed at it.
 *
 * The track is Agentic Markets, and the thing that makes this an agent rather
 * than a website was reachable only as numbers on /books: it is paid by other
 * agents over x402, it spends that income buying its own inputs from another
 * agent, and it writes both sides to a public topic nobody can backdate.
 * Three boxes and a loop say it faster than the books do.
 *
 * Every figure here is real and on mainnet. The inference purchase is one
 * transaction, not a plan.
 */
export function Loop() {
  return (
    <figure style={{ margin: "1.4rem 0 0" }}>
      <div className="sheet" style={{ padding: "1.3rem", overflowX: "auto" }}>
        <svg
          viewBox="0 0 900 260"
          width="100%"
          style={{ minWidth: 600, display: "block" }}
          role="img"
          aria-label="Other agents pay Fallow for scans; Fallow pays another agent for inference; both sides are written to a public Hedera topic."
        >
          <defs>
            <marker id="lar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="#1d3fbf" />
            </marker>
          </defs>

          <rect x="14" y="58" width="196" height="86" fill="none" stroke="#111" strokeWidth="2.5" />
          <text x="112" y="94" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="14" fontWeight="700">OTHER AGENTS</text>
          <text x="112" y="118" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fill="#5f5a51">3 have paid</text>

          <path d="M214 101 L300 101" stroke="#1d3fbf" strokeWidth="2.5" markerEnd="url(#lar)" />
          <text x="257" y="90" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12.5" fill="#1d3fbf">x402</text>

          <rect x="304" y="48" width="200" height="106" fill="#111" />
          <text x="404" y="88" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="15" fontWeight="700" fill="#fbfaf6">FALLOW</text>
          <text x="404" y="112" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fill="#fff15a">sells scans</text>
          <text x="404" y="133" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fill="#fbfaf6">buys its inputs</text>

          <path d="M508 101 L594 101" stroke="#1d3fbf" strokeWidth="2.5" markerEnd="url(#lar)" />
          <text x="551" y="90" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12.5" fill="#1d3fbf">x402</text>

          <rect x="598" y="58" width="196" height="86" fill="none" stroke="#111" strokeWidth="2.5" />
          <text x="696" y="94" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="14" fontWeight="700">ANOTHER AGENT</text>
          <text x="696" y="118" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fill="#5f5a51">inference, in HBAR</text>

          <path d="M404 158 L404 196" stroke="#1d3fbf" strokeWidth="2.5" markerEnd="url(#lar)" />
          <rect x="258" y="200" width="292" height="44" fill="none" stroke="#1d3fbf" strokeWidth="2.5" />
          <text x="404" y="228" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13.5" fontWeight="700" fill="#1d3fbf">
            both sides, on a public topic
          </text>
        </svg>
      </div>
      <figcaption className="typed muted" style={{ fontSize: 13, marginTop: "0.7rem" }}>
        FIG. 2 · it earns, it spends, and it publishes both — all on mainnet
      </figcaption>
    </figure>
  );
}
