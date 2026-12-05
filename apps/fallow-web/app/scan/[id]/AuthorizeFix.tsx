"use client";

import { useCallback, useEffect, useState } from "react";
import { connect, discover, ensureHedera, WalletRefused, type InjectedWallet } from "@/lib/evm";

/**
 * Apply the fix from a browser wallet, by authorising a scheduled transaction.
 *
 * A staking fix is a native CRYPTOUPDATEACCOUNT and HIP-1522 at 0x16a is not
 * on mainnet, so an injected wallet cannot sign one directly. It can, however,
 * authorise a *schedule* through the Hedera Schedule Service at 0x16b, which
 * is live — measured end to end on mainnet before this was written: a plain
 * EOA called `authorizeSchedule`, the precompile returned 22 (SUCCESS) in
 * 36,512 gas, and the subject account's `staked_node_id` went from null to 43.
 *
 * What the holder sends is an ordinary transaction with 36 bytes of calldata.
 * No `eth_sign`, no blind signing, no Hedera wallet, and no Blockaid warning.
 * They can read the schedule's transaction body on HashScan first, which is
 * more than signing opaque bytes would give them.
 */

type Schedule = {
  readonly id: string;
  readonly evmAddress: string;
  readonly reused: boolean;
  readonly hashscan: string;
};

type Authorize = { readonly to: string; readonly data: string; readonly gas: number };

type Phase =
  | { readonly s: "idle" }
  | { readonly s: "scheduling" }
  | { readonly s: "connecting" }
  | { readonly s: "switching" }
  | { readonly s: "authorizing"; readonly schedule: Schedule }
  | { readonly s: "settling"; readonly hash: string; readonly schedule: Schedule; readonly since: number }
  | { readonly s: "done"; readonly hash: string; readonly schedule: Schedule }
  | { readonly s: "error"; readonly why: string; readonly schedule?: Schedule };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Hedera executes a schedule the moment the last signature lands, but the
 * mirror node trails consensus — measured at a median of about five seconds
 * for `/transactions`. So this polls rather than assuming, loosely at first
 * and tightly where the answer actually arrives.
 */
const POLL_MS = [1200, 1200, 800, 800, 800, 800, 800, 1200, 1500, 2000, 3000, 4000, 6000];

export function AuthorizeFix({ id, findingId }: { id: string; findingId: string }) {
  const [wallets, setWallets] = useState<InjectedWallet[]>([]);
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => discover(setWallets), []);

  useEffect(() => {
    if (phase.s !== "settling") return;
    const t = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - phase.since) / 100)),
      100,
    );
    return () => window.clearInterval(t);
  }, [phase]);

  const run = useCallback(
    async (w: InjectedWallet) => {
      try {
        setPhase({ s: "connecting" });
        const from = await connect(w);

        /*
         * The wallet that authorises must BE the account being fixed.
         *
         * `authorizeSchedule` signs as the calling account, so a schedule
         * needing 0.0.A's key is not satisfied by 0.0.B calling it. The
         * schedule would sit unexecuted, the page would time out, and the
         * holder would have paid gas for nothing — with no way to tell why.
         * The WalletConnect path has always refused a mismatched account;
         * this one did not, which was an omission rather than a decision.
         */
        const who = await fetch(`/api/account?address=${encodeURIComponent(from)}`);
        const whoBody = (await who.json()) as { account?: string; message?: string };
        if (!who.ok || !whoBody.account) {
          setPhase({
            s: "error",
            why: whoBody.message ?? "Hedera has no account id for that wallet address yet",
          });
          return;
        }
        if (whoBody.account !== id) {
          setPhase({
            s: "error",
            why:
              `that wallet is ${whoBody.account}, and this fix changes ${id}. Only ` +
              `${id}'s own key can authorise it, so nothing was sent and you were not charged. ` +
              "Switch accounts in your wallet, or sign it with a Hedera wallet above.",
          });
          return;
        }

        setPhase({ s: "switching" });
        await ensureHedera(w);

        setPhase({ s: "scheduling" });
        const res = await fetch(
          `/api/fix/${encodeURIComponent(id)}/schedule?finding=${encodeURIComponent(findingId)}`,
          { method: "POST" },
        );
        const body = (await res.json()) as {
          schedule?: Schedule;
          authorize?: Authorize;
          message?: string;
        };
        if (!res.ok || !body.schedule || !body.authorize) {
          /*
           * A schedule that cannot be made must not dead-end the holder.
           *
           * Scheduling is a convenience over a fix that is already available
           * two other ways, and this route can fail for reasons outside it —
           * the hourly spend cap, a mirror node that will not answer, or a
           * ScheduleCreate Hedera refuses. One of those refusals,
           * UNRESOLVABLE_REQUIRED_SIGNERS, has been seen twice and never
           * reproduced, so it is treated as a thing that can happen rather
           * than a thing that has been fixed. Either way the message says
           * what else works instead of leaving a spinner.
           */
          setPhase({
            s: "error",
            why:
              (body.message ?? `the server answered ${res.status}`) +
              " — the fix itself is unaffected: Connect wallet above signs it with a Hedera " +
              "wallet, or take the unsigned bytes and sign them anywhere.",
          });
          return;
        }
        const { schedule, authorize } = body;

        /*
         * Name the gas price, or the wallet invents one.
         *
         * With no `gasPrice` in the request, Rabby priced this call at 3.76
         * HBAR and refused it for insufficient gas. The real figure is
         * 120,000 gas at Hedera's 188 tinybar — 0.2256 HBAR — and the call
         * has been measured using 36,512. The wallet was not wrong to guess
         * high on a chain it barely knows; it should not have had to guess.
         * `eth_gasPrice` comes from whatever RPC the holder's own wallet
         * uses, so this asks them rather than hardcoding a number that would
         * rot.
         */
        let gasPrice: string | null = null;
        try {
          const p = (await w.provider.request({ method: "eth_gasPrice" })) as string;
          if (typeof p === "string" && p.startsWith("0x")) gasPrice = p;
        } catch {
          // A wallet that will not quote keeps its own estimate, which is
          // what happened before and is survivable.
        }

        setPhase({ s: "authorizing", schedule });
        const hash = (await w.provider.request({
          method: "eth_sendTransaction",
          params: [{
            from,
            to: authorize.to,
            data: authorize.data,
            gas: "0x" + authorize.gas.toString(16),
            ...(gasPrice ? { gasPrice } : {}),
          }],
        })) as string;

        /*
         * Whether it worked is a question for the chain, not for the wallet.
         * A successful EVM call only means it did not revert; the schedule
         * executing is the thing that matters, and that is read back.
         */
        setPhase({ s: "settling", hash, schedule, since: Date.now() });
        for (const wait of POLL_MS) {
          await sleep(wait);
          const r = await fetch(`/api/schedule/${encodeURIComponent(schedule.id)}`);
          if (!r.ok) continue;
          const st = (await r.json()) as { executed?: boolean };
          if (st.executed) {
            setPhase({ s: "done", hash, schedule });
            return;
          }
        }
        setPhase({
          s: "error",
          why:
            "your authorisation went through and the chain has not shown the schedule executing " +
            "yet. Check the schedule on HashScan — if it executed, the fix is already applied.",
          schedule,
        });
      } catch (err) {
        const e = err as { code?: number; message?: string };
        setPhase({
          s: "error",
          why:
            err instanceof WalletRefused
              ? err.message
              : e?.code === 4001
                ? "You declined it in your wallet, so nothing was signed and nothing changed."
                : (e?.message ?? "the wallet could not complete that"),
        });
      }
    },
    [id, findingId],
  );

  if (wallets.length === 0) return null;

  const busy =
    phase.s === "connecting" || phase.s === "switching" || phase.s === "scheduling" ||
    phase.s === "authorizing" || phase.s === "settling";

  return (
    <div style={{ marginTop: "0.9rem" }}>
      <div className="chips">
        <span>Or apply it from your browser wallet:</span>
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
          {phase.s === "switching" && "switching to Hedera mainnet…"}
          {phase.s === "scheduling" && "scheduling the fix on Hedera — Fallow pays for this…"}
          {phase.s === "authorizing" && "approve the authorisation in your wallet…"}
          {phase.s === "settling" &&
            `authorised (${(elapsed / 10).toFixed(1)}s) — waiting for Hedera to execute the schedule…`}
        </p>
      )}

      {phase.s === "done" && (
        <p className="why" style={{ borderLeftColor: "var(--ok)" }}>
          <b>Done. The fix is applied.</b> Schedule{" "}
          <a href={phase.schedule.hashscan} target="_blank" rel="noopener noreferrer">
            {phase.schedule.id}
          </a>{" "}
          executed on Hedera. Rewards begin accruing from the next staking period, which starts at
          00:00 UTC.{" "}
          <a
            href={`https://hashscan.io/mainnet/transaction/${encodeURIComponent(phase.hash)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Your authorisation →
          </a>
        </p>
      )}

      {phase.s === "error" && (
        <p className="why" style={{ borderLeftColor: "var(--loss)" }}>
          {phase.why}{" "}
          {phase.schedule && (
            <a href={phase.schedule.hashscan} target="_blank" rel="noopener noreferrer">
              the schedule →
            </a>
          )}
        </p>
      )}

      <p className="typed muted" style={{ fontSize: 12, marginTop: "0.5rem", maxWidth: "62ch" }}>
        A staking change is a native Hedera transaction with no EVM equivalent on mainnet, so your
        wallet cannot sign it directly. Instead Fallow <strong>schedules</strong> it and pays for
        that, and your wallet <strong>authorises</strong> the schedule — one ordinary transaction,
        nothing blind-signed. Fallow sets no admin key, so it cannot alter or cancel the schedule,
        and the schedule&apos;s contents are public before you approve.
      </p>
    </div>
  );
}
