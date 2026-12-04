/**
 * Where the money went, drawn to scale.
 *
 * The books page used to argue this in prose, and a paragraph cannot show
 * that setup dwarfs operating while revenue sits between them — a bar can,
 * in one glance, and it is the only honest way to make the point that a
 * negative total and a healthy margin are both true at once.
 *
 * The bars are scaled against the largest figure, so the picture cannot
 * flatter: if setup ever shrinks below revenue the drawing says so without
 * anyone editing it.
 */
export function Flow({
  setupTinybar, operatingTinybar, revenueTinybar,
}: {
  setupTinybar: string; operatingTinybar: string; revenueTinybar: string;
}) {
  const setup = Number(setupTinybar) / 1e8;
  const operating = Number(operatingTinybar) / 1e8;
  const revenue = Number(revenueTinybar) / 1e8;
  const max = Math.max(setup, operating, revenue, 1e-9);

  const rows: ReadonlyArray<readonly [string, number, string, string]> = [
    ["REVENUE", revenue, "#1d3fbf", "what people paid"],
    ["OPERATING", operating, "#111111", "what the work cost"],
    ["SETUP", setup, "#d4161b", "paid once, never again"],
  ];

  const W = 760, BAR = 46, GAP = 30, LEFT = 128, TOP = 26;
  const H = TOP + rows.length * (BAR + GAP);

  return (
    <figure style={{ margin: "1.4rem 0 0" }}>
      <div className="sheet" style={{ padding: "1.1rem", overflowX: "auto" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: 560, display: "block" }} role="img"
          aria-label={`Revenue ${revenue} HBAR, operating cost ${operating} HBAR, one-off setup ${setup} HBAR.`}>
          {rows.map(([label, value, colour, note], i) => {
            const y = TOP + i * (BAR + GAP);
            const w = Math.max((value / max) * (W - LEFT - 150), 2);
            return (
              <g key={label}>
                <text x={LEFT - 14} y={y + BAR / 2 + 5} textAnchor="end" fontFamily="var(--font-mono)" fontSize="12.5" fontWeight="700" letterSpacing="0.05em">{label}</text>
                <rect x={LEFT} y={y} width={w} height={BAR} fill={colour} />
                <text x={LEFT + w + 12} y={y + BAR / 2 + 6} fontFamily="var(--font-mono)" fontSize="15" fontWeight="700" fill={colour}>
                  {value.toFixed(4)} ℏ
                </text>
                <text x={LEFT} y={y + BAR + 17} fontFamily="var(--font-mono)" fontSize="11.5" fill="#5f5a51">{note}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <figcaption className="typed muted" style={{ fontSize: 13, marginTop: "0.7rem" }}>
        FIG. 2 · drawn to scale against the largest figure, so it cannot flatter
      </figcaption>
    </figure>
  );
}
