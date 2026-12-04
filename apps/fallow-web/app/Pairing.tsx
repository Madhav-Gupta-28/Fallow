"use client";

import { useState } from "react";

/**
 * The pairing step, for a desktop browser as well as a phone.
 *
 * The first version showed a QR code and a `wc:` link and nothing else, which
 * works on a phone and fails silently on a desktop: a browser extension
 * cannot scan a QR, and a `wc:` href opens nothing unless some native
 * application has registered that protocol — which a browser extension does
 * not. So the one path most Hedera holders actually have, HashPack's desktop
 * extension, had no affordance at all and the button simply appeared to do
 * nothing.
 *
 * Copying the URI is what that path needs: the extension takes a pairing
 * string pasted into it. It is offered first here, with the QR beside it for
 * phones, because a control that does nothing on the reader's device is worse
 * than one that is absent.
 */
export function Pairing({ uri, qr }: { uri: string; qr: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    } catch {
      // Refused in some embedded views. The field below is still selectable,
      // so say nothing rather than claim a copy that did not happen.
    }
  }

  return (
    <div className="pairing">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="WalletConnect pairing QR code" width={190} height={190} />
      <div>
        <p className="wstate" style={{ marginBottom: "0.5rem" }}>
          <strong style={{ color: "var(--ink)" }}>On this computer</strong> — copy the pairing
          link and paste it into HashPack&apos;s extension. A QR cannot be scanned by an
          extension, and a <span className="num">wc:</span> link opens nothing without a desktop
          wallet app installed.
        </p>
        <div className="fixbar" style={{ borderTop: 0, paddingTop: 0, marginTop: 0 }}>
          <button className="btn" onClick={copy} type="button">
            {copied ? "Copied" : "Copy pairing link"}
          </button>
          <a className="btn btn-ghost" href={uri}>Open a wallet app</a>
        </div>
        <input
          className="num"
          readOnly
          value={uri}
          onClick={(e) => e.currentTarget.select()}
          aria-label="WalletConnect pairing URI"
          style={{
            width: "100%", marginTop: "0.6rem", padding: "0.45rem 0.6rem",
            fontSize: "0.7rem", color: "var(--ink-3)", background: "var(--bg-sink)",
            border: "1px solid var(--line)", borderRadius: "var(--r)",
          }}
        />
        <p className="wstate" style={{ marginTop: "0.5rem" }}>
          <strong style={{ color: "var(--ink)" }}>On a phone</strong> — scan the code with
          HashPack, Kabila or Blade.
        </p>
      </div>
    </div>
  );
}
