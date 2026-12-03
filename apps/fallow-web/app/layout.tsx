import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Fallow",
  description:
    "Paste a Hedera id and see, in dollars, what it is losing. Read-only, no wallet, every figure shown with the field it came from.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap"
        />
      </head>
      <body>
        <div className="wrap">
          <header className="masthead">
            <a className="mark" href="/">
              Fall<span>ow</span>
            </a>
            <p>Capital that is deployed and producing nothing.</p>
          </header>
          {children}
          <footer className="foot">
            Read-only. Fallow never asks for a key, a seed phrase or a signature, and the
            free scan touches nothing. Figures come from Hedera&apos;s public mirror node and
            every one is shown with the field it was read from.
          </footer>
        </div>
      </body>
    </html>
  );
}
