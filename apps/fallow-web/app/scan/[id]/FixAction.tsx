"use client";

import { useState } from "react";

/**
 * The fix, handed over for signing.
 *
 * Two paths, and the first one works today.
 *
 * **Copy the bytes.** `/api/fix/{id}` returns a base64 `TransactionList` —
 * the exact shape HIP-820's `hedera_signAndExecuteTransaction` takes — so it
 * can be signed by any Hedera tool, including a wallet's own paste-a-
 * transaction screen. Nothing here needs a project registration or a library.
 *
 * **Sign in a wallet.** In-browser native signing goes over WalletConnect,
 * which requires a project id issued by Reown. That id has to be created by
 * whoever operates this deployment, so when it is absent this component says
 * so plainly instead of rendering a button that cannot work. It is read from
 * `NEXT_PUBLIC_WC_PROJECT_ID`.
 *
 * Either way the bytes are **unsigned** and Fallow never holds a key: the
 * staking fields are settable only by a transaction signed with the account's
 * own key, so custody is impossible rather than merely declined.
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

type State =
  | { readonly s: "idle" }
  | { readonly s: "loading" }
  | { readonly s: "ready"; readonly fix: FixResponse }
  | { readonly s: "copied"; readonly fix: FixResponse }
  | { readonly s: "error"; readonly why: string };

const WC_PROJECT = process.env["NEXT_PUBLIC_WC_PROJECT_ID"] ?? "";

export function FixAction({ id, findingId }: { id: string; findingId: string }) {
  const [state, setState] = useState<State>({ s: "idle" });

  async function load() {
    setState({ s: "loading" });
    try {
      const res = await fetch(`/api/fix/${encodeURIComponent(id)}?finding=${encodeURIComponent(findingId)}`);
      const body = await res.json();
      if (!res.ok) {
        setState({ s: "error", why: body?.message ?? `the server answered ${res.status}` });
        return;
      }
      setState({ s: "ready", fix: body as FixResponse });
    } catch (err) {
      setState({ s: "error", why: err instanceof Error ? err.message : String(err) });
    }
  }

  async function copy(fix: FixResponse) {
    try {
      await navigator.clipboard.writeText(fix.transaction.transactionList);
      setState({ s: "copied", fix });
    } catch {
      // Clipboard is refused in some embedded views. Leave the textarea, which
      // the reader can select by hand, rather than claiming a copy happened.
      setState({ s: "ready", fix });
    }
  }

  if (state.s === "idle") {
    return (
      <div className="fixbar">
        <span className="what">Fallow can build the transaction that fixes this.</span>
        <button className="btn btn-ghost" onClick={load} type="button">
          Build the fix
        </button>
      </div>
    );
  }

  if (state.s === "loading") {
    return (
      <div className="fixbar">
        <span className="wstate">reading the address book and encoding…</span>
      </div>
    );
  }

  if (state.s === "error") {
    return (
      <div className="fixbar">
        <span className="wstate bad">{state.why}</span>
        <button className="btn btn-ghost" onClick={load} type="button">
          Try again
        </button>
      </div>
    );
  }

  const { fix } = state;
  const t = fix.transaction;

  return (
    <div style={{ marginTop: "1rem", paddingTop: "0.9rem", borderTop: "1px dashed var(--line)" }}>
      <div className="fixbar" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
        <span className="what">
          <strong style={{ color: "var(--ink)" }}>{t.summary}</strong>
          <br />
          changes {t.fieldsTouched.length === 0 ? "no account field" : t.fieldsTouched.join(" and ")}
          {" · "}
          {t.bytes} bytes, unsigned
        </span>
        <button className="btn" onClick={() => copy(fix)} type="button">
          {state.s === "copied" ? "Copied" : "Copy transaction"}
        </button>
      </div>

      <div className="tbl-wrap" style={{ marginTop: "0.75rem" }}>
        <table>
          <tbody>
            <tr>
              <td>memo</td>
              <td className="v">{t.memo}</td>
            </tr>
            <tr>
              <td>submit to nodes</td>
              <td className="v">{t.nodeAccountIds.join(", ")}</td>
            </tr>
            <tr>
              <td>network</td>
              <td className="v">{t.network}</td>
            </tr>
            <tr>
              <td>signed</td>
              <td className="v">{String(t.signed)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <label
        className="wstate"
        style={{ display: "block", marginTop: "0.75rem", marginBottom: "0.3rem" }}
      >
        base64 TransactionList — sign this in your own wallet
      </label>
      <textarea
        readOnly
        value={t.transactionList}
        onClick={(e) => e.currentTarget.select()}
        style={{
          width: "100%",
          minHeight: "5.5rem",
          fontFamily: "var(--mono)",
          fontSize: "0.72rem",
          lineHeight: 1.5,
          color: "var(--ink-2)",
          background: "var(--bg-sink)",
          border: "1px solid var(--line)",
          borderRadius: "var(--r)",
          padding: "0.6rem 0.7rem",
          resize: "vertical",
        }}
      />

      <p className="why" style={{ marginTop: "0.8rem" }}>
        {fix.note}
      </p>

      {WC_PROJECT ? (
        <p className="wstate" style={{ marginTop: "0.6rem" }}>
          Wallet signing is configured. Pass this to{" "}
          <code>hedera_signAndExecuteTransaction</code> as <code>transactionList</code>.
        </p>
      ) : (
        <p className="wstate" style={{ marginTop: "0.6rem" }}>
          In-browser wallet signing needs a WalletConnect project id, which this deployment does
          not have set, so no button is shown for it. The bytes above are the whole fix and any
          Hedera wallet or tool can sign them.
        </p>
      )}
    </div>
  );
}
