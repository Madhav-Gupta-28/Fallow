"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CHAIN, NoProjectId, WC_PROJECT_ID,
  connect, disconnect, qrDataUrl, restore, signAndExecute, type Session,
} from "@/lib/wallet";

/**
 * The fix, from bytes to a signed transaction.
 *
 * Fallow builds the transaction and never signs it. The wallet signs and
 * submits; this page only ever holds unsigned bytes, which is not a policy
 * but a fact about Hedera — a staking field is settable only by a transaction
 * carrying the account's own signature, so custody here is impossible rather
 * than merely declined.
 *
 * Two ways to take it. The wallet path needs a WalletConnect project id,
 * which belongs to whoever runs the deployment; without one the button is not
 * shown, because a button that cannot work is worse than none. The bytes are
 * always offered either way, and any Hedera tool can sign them.
 */

type FixResponse = {
  readonly target: string;
  readonly finding: { readonly id: string; readonly title: string };
  readonly transaction: {
    readonly transactionList: string;
    readonly bytes: number;
    readonly summary: string;
    readonly fieldsTouched: readonly string[];
    readonly memo: string;
    readonly nodeAccountIds: readonly string[];
    readonly network: string;
    readonly signed: boolean;
  };
  readonly note: string;
};

type Phase =
  | { readonly s: "idle" }
  | { readonly s: "loading" }
  | { readonly s: "ready" }
  | { readonly s: "pairing"; readonly uri: string; readonly qr: string }
  | { readonly s: "signing" }
  | { readonly s: "done"; readonly transactionId?: string }
  | { readonly s: "error"; readonly why: string };

const hashscanTx = (id: string, network: string) =>
  `https://hashscan.io/${network}/transaction/${encodeURIComponent(id)}`;

export function FixAction({ id, findingId }: { id: string; findingId: string }) {
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  const [fix, setFix] = useState<FixResponse | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [copied, setCopied] = useState(false);

  // A wallet paired on an earlier visit is still paired. Picking that up means
  // the second fix of a session does not ask for the QR again.
  useEffect(() => {
    let live = true;
    restore().then((s) => { if (live && s) setSession(s); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const build = useCallback(async () => {
    setPhase({ s: "loading" });
    try {
      const res = await fetch(
        `/api/fix/${encodeURIComponent(id)}?finding=${encodeURIComponent(findingId)}`,
      );
      const body = await res.json();
      if (!res.ok) {
        setPhase({ s: "error", why: body?.message ?? `the server answered ${res.status}` });
        return;
      }
      setFix(body as FixResponse);
      setPhase({ s: "ready" });
    } catch (err) {
      setPhase({ s: "error", why: err instanceof Error ? err.message : String(err) });
    }
  }, [id, findingId]);

  const pair = useCallback(async () => {
    try {
      const s = await connect(async (uri) => {
        setPhase({ s: "pairing", uri, qr: await qrDataUrl(uri) });
      });
      setSession(s);
      setPhase({ s: "ready" });
    } catch (err) {
      if (err instanceof NoProjectId) {
        setPhase({ s: "error", why: err.message });
        return;
      }
      setPhase({
        s: "error",
        why: err instanceof Error ? err.message : "the wallet did not approve the connection",
      });
    }
  }, []);

  const sign = useCallback(async () => {
    if (!fix || !session) return;
    setPhase({ s: "signing" });
    try {
      const out = await signAndExecute(session, fix.transaction.transactionList);
      setPhase(out.transactionId ? { s: "done", transactionId: out.transactionId } : { s: "done" });
    } catch (err) {
      setPhase({
        s: "error",
        why: err instanceof Error ? err.message : "the wallet rejected or failed the transaction",
      });
    }
  }, [fix, session]);

  const copy = useCallback(async () => {
    if (!fix) return;
    try {
      await navigator.clipboard.writeText(fix.transaction.transactionList);
      setCopied(true);
    } catch {
      // Refused in some embedded views. The textarea is still selectable, so
      // say nothing rather than claim a copy that did not happen.
    }
  }, [fix]);

  if (phase.s === "idle") {
    return (
      <div className="fixbar">
        <span className="what">Fallow can build the transaction that fixes this.</span>
        <button className="btn btn-ghost" onClick={build} type="button">Build the fix</button>
      </div>
    );
  }

  if (phase.s === "loading") {
    return <div className="fixbar"><span className="wstate">reading the address book and encoding…</span></div>;
  }

  if (phase.s === "error" && !fix) {
    return (
      <div className="fixbar">
        <span className="wstate bad">{phase.why}</span>
        <button className="btn btn-ghost" onClick={build} type="button">Try again</button>
      </div>
    );
  }

  if (!fix) return null;
  const t = fix.transaction;
  const wrongAccount = session !== null && session.accountId !== fix.target;

  return (
    <div className="fixpanel">
      <div className="fixbar" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
        <span className="what">
          <strong style={{ color: "var(--ink)" }}>{t.summary}</strong>
          <br />
          changes {t.fieldsTouched.length === 0 ? "no account field" : t.fieldsTouched.join(" and ")}
          {" · "}{t.bytes} bytes, unsigned
        </span>

        {phase.s === "done" ? (
          <span className="wstate ok">Signed and submitted by your wallet</span>
        ) : phase.s === "signing" ? (
          <span className="wstate">waiting for your wallet…</span>
        ) : session && !wrongAccount ? (
          <button className="btn" onClick={sign} type="button">Sign with {session.accountId}</button>
        ) : WC_PROJECT_ID && !session ? (
          <button className="btn" onClick={pair} type="button">Connect wallet</button>
        ) : null}
      </div>

      {phase.s === "pairing" && (
        <div className="pairing">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={phase.qr} alt="WalletConnect pairing QR code" width={210} height={210} />
          <div>
            <p className="wstate">Scan with HashPack, Kabila or Blade — or open the link on this device.</p>
            <p style={{ margin: "0.5rem 0 0" }}>
              <a className="btn btn-ghost" href={phase.uri}>Open in a wallet on this device</a>
            </p>
            <p className="wstate" style={{ marginTop: "0.5rem" }}>Connecting to {CHAIN}.</p>
          </div>
        </div>
      )}

      {wrongAccount && (
        <p className="why" style={{ borderLeftColor: "var(--loss)" }}>
          <b>That wallet cannot sign this one.</b> You are connected as{" "}
          <span className="num">{session?.accountId}</span>, and this transaction changes{" "}
          <span className="num">{fix.target}</span>. Only a signature from{" "}
          <span className="num">{fix.target}</span>&apos;s own key can set its staking field.
          Switch accounts in your wallet, or{" "}
          <button className="linkish" onClick={() => session && disconnect(session).then(() => setSession(null))} type="button">
            disconnect
          </button>{" "}
          and pair a different one.
        </p>
      )}

      {phase.s === "done" && (
        <p className="why" style={{ borderLeftColor: "var(--ok)" }}>
          <b>Your wallet submitted it.</b>{" "}
          {phase.transactionId ? (
            <>
              Transaction <span className="num">{phase.transactionId}</span> —{" "}
              <a href={hashscanTx(phase.transactionId, t.network)}>check it on HashScan →</a>{" "}
              Rewards begin accruing from the next staking period, which starts at 00:00 UTC.
            </>
          ) : (
            <>
              The wallet reported success but returned no transaction id, so there is nothing
              here to link. Check the account on HashScan to confirm the field changed.
            </>
          )}
        </p>
      )}

      {phase.s === "error" && (
        <p className="why" style={{ borderLeftColor: "var(--loss)" }}>
          <b>That did not go through.</b> {phase.why}
        </p>
      )}

      <div className="tbl-wrap" style={{ marginTop: "0.75rem" }}>
        <table>
          <tbody>
            <tr><td>memo</td><td className="v">{t.memo}</td></tr>
            <tr><td>submit to nodes</td><td className="v">{t.nodeAccountIds.join(", ")}</td></tr>
            <tr><td>network</td><td className="v">{t.network}</td></tr>
            <tr><td>signed by Fallow</td><td className="v">{String(t.signed)}</td></tr>
          </tbody>
        </table>
      </div>

      <details className="ev" style={{ marginTop: "0.9rem" }}>
        <summary>or take the bytes and sign them elsewhere</summary>
        <textarea className="bytes" readOnly value={t.transactionList} onClick={(e) => e.currentTarget.select()} />
        <div className="fixbar" style={{ borderTop: 0, paddingTop: "0.4rem" }}>
          <span className="what">base64 TransactionList, as HIP-820 defines it.</span>
          <button className="btn btn-ghost" onClick={copy} type="button">
            {copied ? "Copied" : "Copy transaction"}
          </button>
        </div>
      </details>

      <p className="why" style={{ marginTop: "0.8rem" }}>{fix.note}</p>

      {!WC_PROJECT_ID && (
        <p className="wstate" style={{ marginTop: "0.6rem" }}>
          In-browser wallet signing needs a WalletConnect project id, which this deployment has
          not been given, so no connect button is shown. The bytes above are the whole fix.
        </p>
      )}
    </div>
  );
}
