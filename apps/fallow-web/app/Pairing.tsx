"use client";

import { useState } from "react";

/**
 * Pairing, built for the desktop extension rather than for a phone.
 *
 * The first version led with a QR code, which is useless on the device most
 * Hedera holders are actually sitting at: a browser extension cannot scan
 * one. The second problem was the link beside it. A bare `wc:` href opens
 * nothing unless some native application has registered that protocol, and
 * none of these wallets ships a desktop one — every entry in the
 * WalletConnect registry carries a mobile scheme and a `webapp_link`, and
 * **no `desktop_link` at all**. So on a desktop the button had nothing behind
 * it. `webapp_link` handed `/wc?uri=<encoded>` is WalletConnect's standard
 * shape for a wallet that pairs through a web page, and that page relays to
 * the extension.
 *
 * **Why more than one wallet is offered, and why HashPack is not first.**
 * HashPack reads Blockaid, and Blockaid returns DRAINER / CRITICAL for every
 * `*.vercel.app` subdomain — measured against this host, against a
 * competitor's, against Vercel's own `ai-sdk.vercel.app`, and against a
 * subdomain invented for the test that has never been registered and serves
 * 404. The bare `vercel.app` apex comes back clean, so it is a wildcard over
 * the subdomains and not a judgement about anything on this page. Nothing in
 * this code can answer it.
 *
 * What this code *can* do is not insist on that one wallet. The session
 * request has always been the plain HIP-820 `hedera` namespace, so any wallet
 * implementing it can answer; only this component named a single one. Kabila
 * and Blade are offered first, their links read from the registry rather than
 * guessed, and HashPack is kept because plenty of people have it and the
 * warning is dismissable.
 *
 * **Unverified end to end.** Cloudflare refuses automated requests to these
 * hosts and no extension is installed here, so the handoffs have not been
 * exercised — only the URLs they are built from. The pairing URI is therefore
 * always shown and always copyable, because that path needs nothing to be
 * true about anyone else's website.
 */

/** From each wallet's WalletConnect registry entry, read not guessed. */
const WALLETS = [
  { name: "Kabila", webapp: "https://wallet.kabila.app" },
  { name: "Blade", webapp: "https://welcome.bladewallet.io" },
  { name: "HashPack", webapp: "https://link.hashpack.app" },
] as const;

/*
 * This briefly carried a paragraph explaining that an injected EVM wallet
 * could not sign a fix. That was true when it was written and is not any
 * more: the fix is scheduled now, and `AuthorizeFix` lets exactly those
 * wallets authorise it. A page that tells somebody their wallet cannot do the
 * thing the button beneath it does is worse than saying nothing, so it is
 * gone rather than hedged.
 */
export function Pairing({ uri }: { uri: string; qr?: string }) {
  const [copied, setCopied] = useState(false);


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
        Approve the connection in your wallet. Nothing is signed by connecting.
      </p>


      <div className="fixbar" style={{ borderTop: 0, paddingTop: 0, marginTop: 0, flexWrap: "wrap" }}>
        {WALLETS.map((w, i) => (
          <a
            key={w.name}
            className={i === 0 ? "btn" : "btn btn-ghost"}
            href={`${w.webapp}/wc?uri=${encodeURIComponent(uri)}`}
            target="_blank"
            rel="noreferrer"
          >
            Open {w.name}
          </a>
        ))}
        <button className="btn btn-ghost" onClick={copy} type="button">
          {copied ? "Copied" : "Copy pairing link"}
        </button>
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
        Any wallet implementing HIP-820 can take this link — paste it into the wallet&apos;s
        own Connect field if the extension does not come forward.{" "}
        <strong>HashPack will warn that this site is malicious.</strong> It reads Blockaid,
        which returns that for every <span className="num">*.vercel.app</span> subdomain —
        including Vercel&apos;s own, and including one we invented that has never existed.
      </p>
    </div>
  );
}
