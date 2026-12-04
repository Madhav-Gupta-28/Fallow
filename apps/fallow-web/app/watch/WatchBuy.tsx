"use client";

import { useCallback, useEffect, useState } from "react";
import { connect, qrDataUrl, restore, signAndExecute, WC_PROJECT_ID, type Session } from "@/lib/wallet";

/**
 * Buy a watch on an account, from your own wallet.
 *
 * The memo carries the instruction — `fallow:watch:<account>` — so what was
 * bought is settled inside the payment itself rather than in a request that
 * could be disputed later. A watch and a scan cost the same, and the amount
 * alone cannot tell them apart.
 *
 * Nothing is activated by this page. The payment goes on chain and the next
 * pass reads it, matches the memo and writes the subscription to the topic.
 * That is slower than flipping a row in a database, and it is the point: the
 * record of what you bought is not kept by the party you bought it from.
 */

type Phase =
  | { readonly s: "idle" }
  | { readonly s: "pairing"; readonly uri: string; readonly qr: string }
  | { readonly s: "preparing" }
  | { readonly s: "signing" }
  | { readonly s: "done"; readonly tx: string; readonly target: string }
  | { readonly s: "error"; readonly why: string };

const ID = /^\d{1,10}\.\d{1,10}\.\d{1,10}$/;

export function WatchBuy({ priceHbar }: { priceHbar: string }) {
  const [target, setTarget] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [phase, setPhase] = useState<Phase>({ s: "idle" });

  useEffect(() => {
    let live = true;
    restore()
      .then((s) => { if (live && s) { setSession(s); setTarget((t) => t || s.accountId); } })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  const buy = useCallback(async () => {
    const id = target.trim();
    if (!ID.test(id)) {
      setPhase({ s: "error", why: `${JSON.stringify(id)} is not a Hedera account id` });
      return;
    }
    try {
      let s = session;
      if (!s) {
        s = await connect(async (uri) => setPhase({ s: "pairing", uri, qr: await qrDataUrl(uri) }));
        setSession(s);
      }

      setPhase({ s: "preparing" });
      const res = await fetch("/api/pay/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, buyer: s.accountId, mode: "wallet", product: "watch" }),
      });
      const p = await res.json();
      if (!res.ok) {
        setPhase({ s: "error", why: p?.message ?? `the server answered ${res.status}` });
        return;
      }

      setPhase({ s: "signing" });
      const out = await signAndExecute(s, p.transactionList);
      if (!out.transactionId) {
        setPhase({ s: "error", why: "your wallet reported success but returned no transaction id" });
        return;
      }
      setPhase({ s: "done", tx: out.transactionId, target: id });
    } catch (err) {
      const e = err as { code?: number; message?: string };
      setPhase({
        s: "error",
        why:
          e?.code === 4001 || /reject/i.test(e?.message ?? "")
            ? "You declined it in your wallet, so nothing was paid."
            : (e?.message ?? "the wallet could not complete that"),
      });
    }
  }, [target, session]);

  if (!WC_PROJECT_ID) {
    return (
      <p className="wstate">
        This deployment has no WalletConnect project id, so there is no buy button. A watch can
        still be bought by sending {priceHbar} HBAR to the agent with the memo{" "}
        <span className="num">fallow:watch:&lt;account&gt;</span>.
      </p>
    );
  }

  return (
    <div className="paybox">
      <form
        className="ask"
        onSubmit={(e) => { e.preventDefault(); void buy(); }}
        style={{ maxWidth: "38rem" }}
      >
        <input
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="0.0.8428337"
          spellCheck={false}
          autoComplete="off"
          aria-label="the account to watch"
        />
        <button
          className="btn"
          type="submit"
          disabled={phase.s === "preparing" || phase.s === "signing"}
        >
          {phase.s === "preparing"
            ? "building…"
            : phase.s === "signing"
              ? "approve in wallet…"
              : session
                ? `Watch for ${priceHbar} HBAR`
                : "Connect wallet"}
        </button>
      </form>
      <p className="wstate" style={{ marginTop: "0.6rem" }}>
        {session
          ? `paying from ${session.accountId} · 30 days · checked daily`
          : "you can watch any account, not only one you hold"}
      </p>

      {phase.s === "pairing" && (
        <div className="pairing">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={phase.qr} alt="WalletConnect pairing QR code" width={210} height={210} />
          <div>
            <p className="wstate">Scan with HashPack, Kabila or Blade.</p>
            <p style={{ margin: "0.5rem 0 0" }}>
              <a className="btn btn-ghost" href={phase.uri}>Open a wallet on this device</a>
            </p>
          </div>
        </div>
      )}

      {phase.s === "done" && (
        <p className="why" style={{ borderLeftColor: "var(--ok)" }}>
          <b>Paid.</b> The payment for <span className="num">{phase.target}</span> is on the chain —{" "}
          <a href={`https://hashscan.io/mainnet/transaction/${encodeURIComponent(phase.tx)}`}>
            see it on HashScan →
          </a>{" "}
          The next pass reads the memo and writes the subscription to the topic, after which it
          appears in the list above and anybody can verify it without asking us.
        </p>
      )}

      {phase.s === "error" && (
        <p className="why" style={{ borderLeftColor: "var(--loss)" }}>{phase.why}</p>
      )}
    </div>
  );
}
