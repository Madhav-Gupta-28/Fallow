import type { Metadata } from "next";
import "./globals.css";
import { Nav } from "./Nav";
import { Mark } from "./Mark";

const NETWORK = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";
const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";

export const metadata: Metadata = {
  title: "Fallow — what your Hedera account is losing",
  description:
    "Paste a Hedera id. See what it loses a year, with the field reading behind every figure. No wallet needed to look.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="claude:viewport-fit-sides" content="cover" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,700;0,800;1,400&family=Courier+Prime:wght@400;700&family=Caveat:wght@700&display=swap" />
      </head>
      <body>
        <header className="masthead">
          <div className="doc">
            <a className="wordmark" href="/">
              <Mark size={30} />
              <b>FALLOW.</b>
            </a>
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
