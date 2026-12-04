"use client";

import { useCallback, useEffect, useState } from "react";
import { connect, qrDataUrl, restore, signAndExecute, WC_PROJECT_ID, type Session } from "@/lib/wallet";

/**
 * Buy this scan from your own wallet, the way an agent does.
 *
 * Three steps and one signature. The server builds the transfer, because the
 * Hedera SDK is megabytes and belongs nowhere near a browser; the wallet
 * signs and submits it, because only the holder can move their own HBAR; and
 * the claim is then checked against the mirror node rather than against
 * anything this page says. If the money did not move, no scan comes back.
 *
 * The payment is an ordinary HBAR credit, which is the whole reason this
 * works: Fallow reconciles revenue from the chain rather than from a
 * settlement callback, so a transfer a wallet submitted and one a facilitator
 * settled are the same entry in its books.
 */

type Phase =
  | { readonly s: "idle" }
  | { readonly s: "pairing"; readonly uri: string; readonly qr: string }
  | { readonly s: "preparing" }
  | { readonly s: "signing"; readonly amount: string }
  | { readonly s: "settling"; readonly tx: string }
  | { readonly s: "done"; readonly tx: string; readonly payer: string | null }
  | { readonly s: "error"; readonly why: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function PayAndScan({ id }: { id: string }) {
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    let live = true;
    restore().then((s) => { if (live && s) setSession(s); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const run = useCallback(async () => {
    try {
      let s = session;
      if (!s) {
        s = await connect(async (uri) => setPhase({ s: "pairing", uri, qr: await qrDataUrl(uri) }));
        setSession(s);
      }

      setPhase({ s: "preparing" });
      const prep = await fetch("/api/pay/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, buyer: s.accountId, mode: "wallet" }),
      });
      const p = await prep.json();
      if (!prep.ok) {
        setPhase({ s: "error", why: p?.message ?? `the server answered ${prep.status}` });
        return;
      }

      setPhase({ s: "signing", amount: p.human.amountHbar });
      const out = await signAndExecute(s, p.transactionList);
      const tx = out.transactionId;
      if (!tx) {
        setPhase({
          s: "error",
          why: "your wallet reported success but returned no transaction id, so the payment cannot be claimed",
        });
        return;
      }

      // The mirror node trails consensus by a second or two, so "not there
      // yet" is expected at first and is not the same as "not paid".
      setPhase({ s: "settling", tx });
      for (let attempt = 0; attempt < 12; attempt++) {
        const res = await fetch(
          `/api/pay/claim?id=${encodeURIComponent(id)}&tx=${encodeURIComponent(tx)}`,
        );
        const body = await res.json();
        if (res.ok) {
          setPhase({ s: "done", tx, payer: body?.paid?.payer ?? null });
          return;
        }
        if (!body?.retry) {
          setPhase({ s: "error", why: `${body?.message ?? "the claim was refused"} (paid: ${tx})` });
          return;
        }
        await sleep(1500);
      }
      setPhase({
        s: "error",
        why: `your payment ${tx} went through and the chain has not shown it yet — it will; the claim link keeps working for thirty minutes`,
      });
    } catch (err) {
      const e = err as { code?: number; message?: string };
      setPhase({
        s: "error",
        why: e?.code === 4001 || /reject/i.test(e?.message ?? "")
          ? "You declined it in your wallet, so nothing was paid."
          : (e?.message ?? "the wallet could not complete that"),
      });
    }
  }, [id, session]);

  if (!WC_PROJECT_ID) return null;

  return (
    <div className="paybox">
      <div className="fixbar" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
        <span className="what">
          <strong style={{ color: "var(--ink)" }}>Buy this scan the way an agent does.</strong>
          <br />
          0.19158557 HBAR, about three cents, from your own wallet. It is recorded as revenue on
          Fallow&apos;s public topic.
        </span>
        {phase.s === "idle" || phase.s === "error" ? (
          <button className="btn" onClick={run} type="button">
            {session ? `Pay from ${session.accountId}` : "Connect wallet and pay"}
          </button>
        ) : (
          <span className="wstate">
            {phase.s === "pairing" && "waiting for your wallet to pair…"}
            {phase.s === "preparing" && "building the transfer…"}
            {phase.s === "signing" && `approve ${phase.amount} in your wallet…`}
            {phase.s === "settling" && "submitted — waiting for the chain…"}
            {phase.s === "done" && "paid"}
          </span>
        )}
      </div>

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
          <b>Paid, and verified against the chain rather than against this page.</b>{" "}
          {phase.payer ? <>The payer the mirror node names is <span className="num">{phase.payer}</span>. </> : null}
          <a href={`https://hashscan.io/mainnet/transaction/${encodeURIComponent(phase.tx)}`}>
            See it on HashScan →
          </a>{" "}
          It will appear in <a href="/books">Fallow&apos;s books</a> once the agent reconciles,
          and it counts as external revenue only if you are not one of Fallow&apos;s own accounts
          — which the books declare.
        </p>
      )}

      {phase.s === "error" && (
        <p className="why" style={{ borderLeftColor: "var(--loss)" }}>{phase.why}</p>
      )}
    </div>
  );
}
