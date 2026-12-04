import type { Metadata } from "next";
import "./globals.css";

const NETWORK = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";

export const metadata: Metadata = {
  title: "Fallow — what your Hedera account is losing",
  description:
    "Paste a Hedera id and see, in dollars a year, what it is losing. Every figure shows the mirror-node field it came from, and the transaction that fixes it is yours to sign. No wallet needed to look.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="claude:viewport-fit-sides" content="cover" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;650&family=JetBrains+Mono:wght@400;500&display=swap"
        />
      </head>
      <body>
        <header className="topbar">
          <div className="wrap topbar-in">
            <a className="mark" href="/">
              Fall<b>ow</b>
            </a>
            <span className="net">{NETWORK}</span>
            <nav>
              <a href="/scan/0.0.8428337">Example</a>
              <a href="/watch">Watch</a>
              <a href="/books">Its own books</a>
              <a href="https://github.com/Madhav-Gupta-28/Fallow">Source</a>
            </nav>
          </div>
        </header>
        {children}
        <footer className="foot">
          <div className="wrap">
            Read-only to look. Fallow never asks for a key or a seed phrase, and the free scan
            touches nothing. Figures come from Hedera&apos;s public mirror node and each one is
            shown with the field it was read from. A fix is handed to you as{" "}
            <strong>unsigned</strong> transaction bytes that your own wallet signs — Fallow holds
            no key of yours and submits nothing on your behalf.
          </div>
        </footer>
      </body>
    </html>
  );
}
