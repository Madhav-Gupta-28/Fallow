/**
 * The mark: a plot of ground with one strip left unworked.
 *
 * "Fallow" is farmland that is sound, owned, and growing nothing — which is
 * exactly the condition the product finds. So the mark is four furrows and a
 * fifth that stops short: the field looks worked until you count the rows.
 *
 * Drawn rather than lettered, so it survives being 18 pixels tall in a
 * masthead, and stroked in currentColor so it takes the ink of whatever it
 * sits in.
 */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label="Fallow"
      style={{ flexShrink: 0, display: "block" }}
    >
      <rect x="1.4" y="1.4" width="29.2" height="29.2" fill="none" stroke="currentColor" strokeWidth="2.6" />
      <g stroke="currentColor" strokeWidth="2.4" strokeLinecap="square">
        <line x1="6" y1="9" x2="26" y2="9" />
        <line x1="6" y1="14.3" x2="26" y2="14.3" />
        {/* the unworked strip — short, and the only thing out of rhythm */}
        <line x1="6" y1="19.6" x2="13.5" y2="19.6" opacity="0.28" />
        <line x1="6" y1="24.9" x2="26" y2="24.9" />
      </g>
    </svg>
  );
}
