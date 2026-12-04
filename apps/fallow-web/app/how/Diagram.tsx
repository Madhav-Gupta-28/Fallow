/**
 * The whole mechanism, in one picture.
 *
 * This replaced three paragraphs, and then accumulated about twenty labels of
 * its own — a diagram you have to read is just prose in boxes. It carries
 * four nouns and two verbs now. Everything that was a caption inside the
 * drawing is either on the page around it or was not load-bearing.
 *
 * The dividing line is the whole point: left of it is a free read with no
 * wallet and no signature, right of it is your key and nothing else. Drawn in
 * the register's own hand as one SVG with no library, so it costs nothing to
 * download and scales to a phone without reflowing into nonsense.
 */
export function Diagram() {
  return (
    <figure style={{ margin: "1.6rem 0 0" }}>
      <div className="sheet" style={{ padding: "1.3rem", overflowX: "auto" }}>
        <svg
          viewBox="0 0 900 330"
          width="100%"
          style={{ minWidth: 620, display: "block" }}
          role="img"
          aria-label="Fallow reads Hedera, finds a fault priced in dollars a year, and hands you an unsigned transaction only your wallet can sign."
        >
          <defs>
            <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="#1d3fbf" />
            </marker>
          </defs>

          {/* the divide */}
          <line x1="612" y1="30" x2="612" y2="214" stroke="#111" strokeWidth="2" strokeDasharray="7 6" opacity="0.45" />
          <text x="598" y="44" textAnchor="end" fontFamily="var(--font-mono)" fontSize="13" fontWeight="700" fill="#5f5a51" letterSpacing="0.07em">
            NOTHING SIGNED
          </text>
          <text x="626" y="44" fontFamily="var(--font-mono)" fontSize="13" fontWeight="700" fill="#1d3fbf" letterSpacing="0.07em">
            YOUR KEY
          </text>

          {/* 1 — the chain */}
          <rect x="20" y="88" width="168" height="80" fill="none" stroke="#111" strokeWidth="2.5" />
          <text x="104" y="136" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="16" fontWeight="700" letterSpacing="0.05em">HEDERA</text>

          <path d="M192 128 L250 128" stroke="#1d3fbf" strokeWidth="2.5" markerEnd="url(#ar)" />
          <text x="221" y="117" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12.5" fill="#1d3fbf">reads</text>

          {/* 2 — fallow */}
          <rect x="254" y="80" width="190" height="96" fill="#111" />
          <text x="349" y="122" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="16" fontWeight="700" fill="#fbfaf6" letterSpacing="0.05em">FALLOW</text>
          <text x="349" y="150" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="15" fill="#fff15a">26 questions</text>

          <path d="M448 128 L498 128" stroke="#1d3fbf" strokeWidth="2.5" markerEnd="url(#ar)" />

          {/* 3 — the finding */}
          <rect x="502" y="88" width="94" height="80" fill="none" stroke="#d4161b" strokeWidth="2.5" />
          <text x="549" y="124" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="14" fontWeight="700" fill="#d4161b">A FAULT</text>
          <text x="549" y="148" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="14" fill="#d4161b">$ / year</text>

          {/* across the divide */}
          <path d="M600 128 L664 128" stroke="#111" strokeWidth="2.5" markerEnd="url(#ar)" />
          <text x="632" y="117" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12.5" fill="#111">unsigned</text>

          {/* 4 — your wallet */}
          <rect x="668" y="80" width="212" height="96" fill="none" stroke="#1d3fbf" strokeWidth="3" />
          <text x="774" y="122" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="16" fontWeight="700" fill="#1d3fbf" letterSpacing="0.05em">YOUR WALLET</text>
          <text x="774" y="150" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="14" fill="#5f5a51">signs, or does not</text>

          {/* the return leg */}
          <path d="M774 180 L774 224 L104 224 L104 172" stroke="#1d3fbf" strokeWidth="2.5" fill="none" markerEnd="url(#ar)" />
          <text x="440" y="244" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12.5" fill="#1d3fbf">
            your signature goes straight to the chain
          </text>

          {/* the one exclusion worth drawing */}
          <text x="440" y="296" textAnchor="middle" fontFamily="var(--font-serif)" fontSize="19" fill="#111">
            Fallow could not move your HBAR if it tried.
          </text>
          <line x1="246" y1="306" x2="634" y2="306" stroke="#d4161b" strokeWidth="2" />
        </svg>
      </div>
      <figcaption className="typed muted" style={{ fontSize: 13, marginTop: "0.7rem" }}>
        FIG. 1 · read · price · hand over
      </figcaption>
    </figure>
  );
}
