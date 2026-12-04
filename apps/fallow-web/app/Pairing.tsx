"use client";

import { useState } from "react";

/**
 * Pairing, built for the desktop extension rather than for a phone.
 *
 * The first version led with a QR code, which is useless on the device most
 * Hedera holders are actually sitting at: a browser extension cannot scan
 * one. The second problem was the link beside it. A bare `wc:` href opens
 * nothing unless some native application has registered that protocol, and
 * HashPack has no desktop application — its entry in the WalletConnect
 * registry carries `mobile_link: hashpack://`, a `chrome_store` URL and a
 * `webapp_link`, and **no `desktop_link` at all**. So on a desktop the button
 * genuinely had nothing behind it.
 *
 * `webapp_link` is the path that exists: `https://link.hashpack.app`, handed
 * the pairing URI as `/wc?uri=<encoded>`, which is WalletConnect's standard
 * shape for a wallet that handles pairing through a web page instead of a
 * protocol handler. That page relays the pairing to the extension.
 *
 * **Unverified end to end.** Cloudflare refuses automated requests to that
 * host, and no extension is installed here, so the handoff itself has not
 * been exercised — only the URL it is built from, which is read from the
 * registry rather than guessed. The pairing URI is therefore always shown and
 * always copyable, because that path needs nothing to be true about anyone
 * else's website.
 */

/** From HashPack's WalletConnect registry entry. */
const HASHPACK_WEBAPP = "https://link.hashpack.app";

export function Pairing({ uri }: { uri: string; qr?: string }) {
  const [copied, setCopied] = useState(false);

  const handoff = `${HASHPACK_WEBAPP}/wc?uri=${encodeURIComponent(uri)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    } catch {
      // Refused in some embedded views. The field below stays selectable, so
      // say nothing rather than claim a copy that did not happen.
    }
  }

  return (
    <div className="pairbox">
      <p className="wstate" style={{ marginBottom: "0.7rem" }}>
        Approve the connection in HashPack. Nothing is signed by connecting.
      </p>

      <div className="fixbar" style={{ borderTop: 0, paddingTop: 0, marginTop: 0 }}>
        <a className="btn" href={handoff} target="_blank" rel="noreferrer">
          Open HashPack
        </a>
        <button className="btn btn-ghost" onClick={copy} type="button">
          {copied ? "Copied" : "Copy pairing link"}
        </button>
        <span className="what">
          If the extension does not come forward, paste the link into HashPack → Connect.
        </span>
      </div>

      <input
        className="num"
        readOnly
        value={uri}
        onClick={(e) => e.currentTarget.select()}
        aria-label="WalletConnect pairing link"
        style={{
          width: "100%",
          marginTop: "0.7rem",
          padding: "0.45rem 0.6rem",
          fontSize: "0.7rem",
          color: "var(--ink-3)",
          background: "var(--bg-sink)",
          border: "1px solid var(--line)",
          borderRadius: "var(--r)",
        }}
      />

      <p className="wstate" style={{ marginTop: "0.6rem" }}>
        On a phone, open the same link in HashPack, Kabila or Blade.
      </p>
    </div>
  );
}
