/**
 * The whole mechanism, in one picture.
 *
 * The page it replaced said the same thing in three paragraphs, and three
 * paragraphs is a thing people skim. This is drawn in the register's own
 * hand — black boxes, a blue path for what moves, red for what is refused —
 * and it is one SVG with no library, so it costs nothing to download and
 * scales to a phone without reflowing into nonsense.
 *
 * The left half is free and keyless. The right half needs a signature, and
 * the signature is never ours. The dividing line is the point of the drawing.
 */
export function Diagram() {
  return (
    <figure style={{ margin: "1.6rem 0 0" }}>
      <div className="sheet" style={{ padding: "1.1rem", overflowX: "auto" }}>
        <svg
          viewBox="0 0 980 470"
          width="100%"
          style={{ minWidth: 700, display: "block" }}
          role="img"
          aria-label="Fallow reads Hedera's mirror node, prices what it finds, and hands you an unsigned transaction that only your wallet can sign."
        >
          <defs>
            <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="#1d3fbf" />
            </marker>
            <marker id="arK" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="#111" />
            </marker>
          </defs>

          {/* the divide: everything left of it is a free read */}
          <line x1="658" y1="26" x2="658" y2="400" stroke="#111" strokeWidth="2" strokeDasharray="7 6" opacity="0.5" />
          <text x="646" y="44" textAnchor="end" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700" fill="#5f5a51" letterSpacing="0.06em">
            FREE · NO WALLET · NOTHING SIGNED
          </text>
          <text x="670" y="44" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700" fill="#5f5a51" letterSpacing="0.06em">
            YOUR KEY ONLY
          </text>

          {/* 1 — the chain */}
          <rect x="24" y="86" width="186" height="92" fill="none" stroke="#111" strokeWidth="2.5" />
          <text x="117" y="120" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fontWeight="700" letterSpacing="0.05em">HEDERA</text>
          <text x="117" y="141" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#5f5a51">mirror node</text>
          <text x="117" y="160" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#5f5a51">public, free</text>

          <path d="M214 132 L268 132" stroke="#1d3fbf" strokeWidth="2.5" markerEnd="url(#ar)" />
          <text x="241" y="122" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="11.5" fill="#1d3fbf">reads</text>

          {/* 2 — fallow */}
          <rect x="272" y="76" width="200" height="112" fill="#111" />
          <text x="372" y="112" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fontWeight="700" fill="#fbfaf6" letterSpacing="0.05em">FALLOW</text>
          <text x="372" y="134" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#fff15a">26 questions</text>
          <text x="372" y="153" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#fbfaf6">integer arithmetic</text>
          <text x="372" y="172" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#fbfaf6">holds no key</text>

          <path d="M476 132 L532 132" stroke="#1d3fbf" strokeWidth="2.5" markerEnd="url(#ar)" />

          {/* 3 — the finding */}
          <rect x="536" y="86" width="100" height="92" fill="none" stroke="#111" strokeWidth="2.5" />
          <text x="586" y="118" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700">A FAULT</text>
          <text x="586" y="139" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="11.5" fill="#d4161b">$ / year</text>
          <text x="586" y="157" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="11.5" fill="#5f5a51">+ the field</text>

          {/* across the divide */}
          <path d="M640 132 L716 132" stroke="#111" strokeWidth="2.5" markerEnd="url(#arK)" />
          <text x="690" y="122" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="11.5" fill="#111">unsigned</text>

          {/* 4 — your wallet */}
          <rect x="720" y="76" width="236" height="112" fill="none" stroke="#1d3fbf" strokeWidth="3" />
          <text x="838" y="112" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="13" fontWeight="700" fill="#1d3fbf" letterSpacing="0.05em">YOUR WALLET</text>
          <text x="838" y="134" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#111">you sign, or you do not</text>
          <text x="838" y="156" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#5f5a51">changes one field</text>
          <text x="838" y="175" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12" fill="#5f5a51">costs ~$0.0002</text>

          {/* the return leg */}
          <path d="M838 192 L838 232 L117 232 L117 184" stroke="#1d3fbf" strokeWidth="2.5" fill="none" markerEnd="url(#ar)" />
          <text x="360" y="250" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="11.5" fill="#1d3fbf">your signature goes to the chain — never through us</text>

          {/* the exclusion */}
          <rect x="272" y="292" width="412" height="92" fill="none" stroke="#d4161b" strokeWidth="2.5" />
          <text x="478" y="324" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700" fill="#d4161b" letterSpacing="0.05em">WHAT CANNOT HAPPEN</text>
          <text x="478" y="347" textAnchor="middle" fontFamily="var(--font-serif)" fontSize="16" fill="#111">A staking field is settable only by your own key.</text>
          <text x="478" y="369" textAnchor="middle" fontFamily="var(--font-serif)" fontSize="16" fill="#111">Fallow could not move your HBAR if it tried.</text>

          <path d="M372 192 L372 288" stroke="#d4161b" strokeWidth="2" strokeDasharray="5 5" />

          {/* footer note */}
          <text x="24" y="432" fontFamily="var(--font-mono)" fontSize="12" fill="#5f5a51">
            Everything left of the dashed line is a GET. Nothing is stored, nothing is remembered,
          </text>
          <text x="24" y="452" fontFamily="var(--font-mono)" fontSize="12" fill="#5f5a51">
            and the same id read twice gives the same answer twice.
          </text>
        </svg>
      </div>
      <figcaption className="typed muted" style={{ fontSize: 13, marginTop: "0.7rem" }}>
        FIG. 1 · the whole mechanism — read, price, hand over
      </figcaption>
    </figure>
  );
}
