"use client";

import { useCallback, useEffect, useState } from "react";
import {
  connect, discover, ensureHedera, payTinybar, WalletRefused, type InjectedWallet,
} from "@/lib/evm";

/**
 * Pay with a browser wallet, over Hedera's EVM.
 *
 * This exists because HashPack calls this deployment malicious and fixing the
 * two causes that were ours did not change its mind. It is not about this
 * site: HashPack reads Blockaid, which returns DRAINER for every
 * `*.vercel.app` subdomain measured — including Vercel's own, and including
 * one invented for the test that has never existed. An injected wallet never
 * asks that list anything, because sending HBAR to an account is a plain
 * value transfer on chain 295.
 *
 * The payment is verified by the server against the mirror node, not by this
 * page. An EVM hash resolves to a consensus timestamp and from there to the
 * Hedera transaction with its transfer list, so a payment made here is
 * checked by exactly the rule every other payment is checked by.
 */

type Watch = {
  readonly target: string;
  readonly payer: string;
  readonly boundBy: "memo" | "amount";
  readonly expires: number;
};

type Phase =
  | { readonly s: "idle" }
  | { readonly s: "connecting" }
  | { readonly s: "resolved"; readonly target: string }
  | { readonly s: "switching" }
  | { readonly s: "paying"; readonly hbar: string }
  | { readonly s: "settling"; readonly hash: string }
  | {
      readonly s: "done";
      readonly hash: string;
      readonly payer: string | null;
      readonly target: string;
      readonly watch: Watch | null;
    }
  | { readonly s: "error"; readonly why: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function PayInjected({
  id, product, label,
}: {
  /**
   * The account being bought for, or `"payer"` to use the wallet's own.
   *
   * A watch bought this way has to be `"payer"`, and the reason is a property
   * of the rail rather than a choice. An EVM value transfer carries no Hedera
   * memo, so the payment cannot name a third party; what it can name is the
   * account that signed it. This prop used to be a hardcoded id on the watch
   * page — every injected purchase there bought a watch on the demo account,
   * ignoring whatever the buyer had typed.
   */
  id: string | "payer";
  product: "scan" | "watch";
  label: string;
}) {
  const [wallets, setWallets] = useState<InjectedWallet[]>([]);
  const [phase, setPhase] = useState<Phase>({ s: "idle" });

  useEffect(() => discover(setWallets), []);

  const run = useCallback(
    async (w: InjectedWallet) => {
      try {
        setPhase({ s: "connecting" });
        const from = await connect(w);

        /*
         * Name the account before asking anybody to pay for it.
         *
         * An injected wallet knows itself as `0x…` and a watch is written
         * against `0.0.N`. Resolving that here means the confirmation says
         * which account is about to be watched, rather than the buyer finding
         * out from the receipt.
         */
        let target = id;
        if (id === "payer") {
          const who = await fetch(`/api/account?address=${encodeURIComponent(from)}`);
          const w2 = await who.json();
          if (!who.ok || !w2?.account) {
            setPhase({
              s: "error",
              why: w2?.message ?? "Hedera has no account id for that address yet",
            });
            return;
          }
          target = String(w2.account);
          setPhase({ s: "resolved", target });
        }

        setPhase({ s: "switching" });
        await ensureHedera(w);

        const res = await fetch("/api/pay/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          // The buyer id is only used to build the Hedera-native variant; the
          // EVM leg needs the payee and the price, which is all that is read.
          body: JSON.stringify({ id: target, buyer: "0.0.0", mode: "wallet", product }),
        });
        const p = await res.json();
        if (!res.ok || !p?.evm?.payTo) {
          setPhase({
            s: "error",
            why: p?.message ?? "the server could not say where to send the payment",
          });
          return;
        }

        /*
         * Refuse to let somebody pay themselves.
         *
         * Hedera nets each account once per transfer list, so a transfer
         * from the agent to the agent leaves only the fee behind and the
         * claim afterwards reports a negative credit — arithmetic that is
         * true and useless. It is also the easiest mistake to make here,
         * because the agent's own key is the one lying around while this is
         * being built, and it costs a real fee to discover.
         *
         * Compared lowercased: a wallet may hand back a checksummed address
         * and the mirror node always answers in lower case.
         */
        if (from.toLowerCase() === String(p.evm.payTo).toLowerCase()) {
          setPhase({
            s: "error",
            why:
              "That wallet is on the account being paid — you would be paying yourself, " +
              "which nets to nothing and still costs a fee. Switch to a different account.",
          });
          return;
        }

        const tinybar = BigInt(p.evm.tinybar);
        setPhase({ s: "paying", hbar: (Number(tinybar) / 1e8).toFixed(8) });
        const hash = await payTinybar(w, from, p.evm.payTo, tinybar);

        // The mirror node trails consensus, and an EVM transaction has to be
        // resolved through its contract result first, so "not there yet" is
        // expected at first and is not "not paid".
        setPhase({ s: "settling", hash });
        for (let attempt = 0; attempt < 15; attempt++) {
          const r = await fetch(
            `/api/pay/claim?id=${encodeURIComponent(target)}` +
              `&tx=${encodeURIComponent(hash)}&product=${product}`,
          );
          const body = await r.json();
          if (r.ok) {
            setPhase({
              s: "done",
              hash,
              payer: body?.paid?.payer ?? null,
              target,
              watch: (body?.watch as Watch | null) ?? null,
            });
            return;
          }
          if (!body?.retry) {
            setPhase({ s: "error", why: `${body?.message ?? "the claim was refused"} (paid: ${hash})` });
            return;
          }
          await sleep(2000);
        }
        setPhase({
          s: "error",
          why: `your payment ${hash} went through and the chain has not shown it yet — it will, and the claim keeps working for thirty minutes`,
        });
      } catch (err) {
        setPhase({
          s: "error",
          why: err instanceof WalletRefused ? err.message : String((err as Error)?.message ?? err),
        });
      }
    },
    [id, product],
  );

  if (wallets.length === 0) {
    return (
      <p className="wstate">
        No browser wallet announced itself. MetaMask on Hedera mainnet works here and needs no
        Hedera-specific setup — the network is offered when you pay.
      </p>
    );
  }

  const busy =
    phase.s === "connecting" ||
    phase.s === "resolved" ||
    phase.s === "switching" ||
    phase.s === "paying" ||
    phase.s === "settling";

  return (
    <div>
      <div className="chips" style={{ marginTop: "0.2rem" }}>
        <span>{label}</span>
        {wallets.map((w) => (
          <button
            key={w.uuid}
            className="chip-link"
            type="button"
            disabled={busy}
            onClick={() => void run(w)}
            style={{ display: "inline-flex", gap: "0.4rem", alignItems: "center", cursor: busy ? "wait" : "pointer" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {w.icon ? <img src={w.icon} alt="" width={14} height={14} /> : null}
            {w.name}
          </button>
        ))}
      </div>

      {busy && (
        <p className="wstate" style={{ marginTop: "0.5rem" }}>
          {phase.s === "connecting" && "asking your wallet for an address…"}
          {phase.s === "resolved" && `that address is ${phase.target} on Hedera…`}
          {phase.s === "switching" && "switching to Hedera mainnet…"}
          {phase.s === "paying" && `approve ${phase.hbar} HBAR in your wallet…`}
          {phase.s === "settling" && "sent — waiting for the chain…"}
        </p>
      )}

      {phase.s === "done" && (
        <p className="why" style={{ borderLeftColor: "var(--ok)" }}>
          {phase.watch ? (
            <>
              <b>
                Watching <span className="num">{phase.watch.target}</span> for thirty days.
              </b>{" "}
              Bound by the {phase.watch.boundBy === "memo" ? "memo" : "amount you paid"}, which
              is part of the transaction you signed. It is in the register below from the chain
              now, and the next pass writes it to the topic as well.{" "}
            </>
          ) : (
            <>
              <b>Paid, and verified against the chain rather than against this page.</b>{" "}
              {phase.payer ? (
                <>The payer the mirror node names is <span className="num">{phase.payer}</span>. </>
              ) : null}
            </>
          )}
          <a href={`https://hashscan.io/mainnet/transaction/${encodeURIComponent(phase.hash)}`}>
            See it on HashScan →
          </a>
        </p>
      )}

      {phase.s === "error" && (
        <p className="why" style={{ borderLeftColor: "var(--loss)" }}>{phase.why}</p>
      )}
    </div>
  );
}
