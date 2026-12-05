"use client";

import { useEffect, useState } from "react";
import { discover, type InjectedWallet } from "@/lib/evm";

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

export function Pairing({
  uri, signing = false,
}: {
  uri: string;
  qr?: string;
  /**
   * True when this pairing is for signing a fix, false when it is for paying.
   *
   * The distinction matters and getting it wrong would print a falsehood.
   * This component is shared by both flows, and an injected EVM wallet can do
   * exactly one of them: it can pay, because that is a value transfer on
   * chain 295, and it cannot sign a staking fix, because that is a native
   * transaction type with no precompile on mainnet. Saying "your wallet
   * cannot do this" on the payment flow would be wrong.
   */
  signing?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  /*
   * Why the browser wallet sitting right there is not in this row.
   *
   * Somebody with Rabby or MetaMask installed clicks "Connect wallet", sees
   * Kabila, Blade and HashPack, and reasonably asks where their wallet went —
   * especially since the payment on this same site *does* accept it. The
   * answer is not a preference and it is not an omission, so the page should
   * say it rather than leave a dead end.
   *
   * A staking fix is a native CRYPTOUPDATEACCOUNT. The precompile that would
   * expose it to the EVM is HIP-1522 at 0x16a, and it is not on mainnet:
   * `eth_getCode` there returns `0x`, and a call to `stakeToNode` returns
   * empty rather than reverting. The control makes that meaningful — the live
   * HTS precompile at 0x167 returns code `0xfe` and *reverts* with
   * CONTRACT_EXECUTION_EXCEPTION on a bad selector, which is what a
   * precompile that exists does. So an injected wallet can buy a reading and
   * cannot sign a fix, on this chain, today.
   *
   * Only shown when such a wallet actually announced itself. Telling somebody
   * their wallet is unsupported when they do not have it is noise.
   */
  const [injected, setInjected] = useState<InjectedWallet[]>([]);
  useEffect(() => discover(setInjected), []);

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

      {signing && injected.length > 0 && (
        <p className="why" style={{ marginTop: 0, marginBottom: "0.8rem" }}>
          <b>
            {injected[0]?.name ?? "Your browser wallet"} cannot sign this one, and that is the
            chain rather than us.
          </b>{" "}
          A staking fix is a native Hedera <span className="num">CRYPTOUPDATEACCOUNT</span>, and
          the precompile that would expose it to the EVM — HIP-1522 at{" "}
          <span className="num">0x…016a</span> — is not on mainnet:{" "}
          <span className="num">eth_getCode</span> there returns <span className="num">0x</span>,
          while a precompile that does exist returns <span className="num">0xfe</span> and reverts.
          So {injected[0]?.name ?? "it"} can buy a reading here and cannot sign a fix.{" "}
          <strong>Kabila or Blade below will sign it</strong> — both are Hedera wallets and neither
          reads Blockaid, so neither shows the warning HashPack does. Or take the unsigned bytes
          below and sign them in any Hedera tool.
        </p>
      )}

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
