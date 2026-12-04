import type { Metadata } from "next";
import { Caveat, Courier_Prime, EB_Garamond } from "next/font/google";
import "./globals.css";

/*
 * The fonts are fetched at build time and served from this origin.
 *
 * They were pulled in by an @import inside globals.css, which cannot be
 * discovered until that stylesheet has itself been fetched and parsed: HTML,
 * then our CSS, then Google's CSS, then the font files. Moving it to a <link>
 * in the head was the obvious repair and silently did not work — Next does
 * not render a stylesheet link written into a layout's <head>, so the tag
 * vanished from the output and the site quietly fell back to Georgia. The
 * served HTML said so; the source looked right.
 *
 * Self-hosting removes the question. No DNS, no TLS handshake and no
 * round trip to a third party before the first glyph, and nothing about
 * whether a <link> survives rendering. Only the faces the site actually sets
 * are requested: 400, 700 and 800, plus one italic for the single <em> on
 * /books. The old request also asked for 500, 600 and a 600 italic.
 */
const serif = EB_Garamond({
  subsets: ["latin"],
  weight: ["400", "700", "800"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--f-serif",
});
const mono = Courier_Prime({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  variable: "--f-mono",
});
const hand = Caveat({
  subsets: ["latin"],
  weight: ["700"],
  display: "swap",
  variable: "--f-hand",
});
import { Nav } from "./Nav";
import { Mark } from "./Mark";
import Link from "next/link";

const NETWORK = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";
const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";

export const metadata: Metadata = {
  title: "Fallow — what your Hedera account is losing",
  description:
    "Paste a Hedera id. See what it loses a year, with the field reading behind every figure. No wallet needed to look.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${mono.variable} ${hand.variable}`}>
      <head>
        <meta name="claude:viewport-fit-sides" content="cover" />
      </head>
      <body>
        <header className="masthead">
          <div className="doc">
            <Link className="wordmark" href="/">
              <Mark size={30} />
              <b>FALLOW.</b>
            </Link>
            <Nav />
            <div className="double-rule" />
          </div>
        </header>

        {children}

        <footer className="colophon">
          <div className="doc">
            <div className="double-rule" style={{ marginBottom: "1.6rem" }} />
            <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", marginBottom: "1.4rem" }}>
              <Mark size={22} />
              <span className="label muted">FALLOW · A SURVEY OF GROUND LYING IDLE</span>
            </div>
            <div className="sigs">
              <div>
                <div className="hand">the holder</div>
                <div className="sigline">Signs the fix, or does not. Keeps the key</div>
              </div>
              <div>
                <div className="hand">fallow</div>
                <div className="sigline">Reads the ledger, publishes what it finds</div>
              </div>
              <div>
                <div className="hand">nobody</div>
                <div className="sigline">Holds your HBAR at any point — there is no custody</div>
              </div>
            </div>
            <p className="fineprint">
              Every figure is a free read of Hedera&apos;s public mirror node, shown with the field
              it came from. A fix is handed to you <strong>unsigned</strong>; your wallet signs it
              or you decline. Running on {NETWORK}. MIT licence ·{" "}
              <a className="lnk" href="https://github.com/Madhav-Gupta-28/Fallow">source ↗</a>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
