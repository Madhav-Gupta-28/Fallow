import type { Metadata } from "next";
import { activeWatches, replayTopic } from "@fallow/agent";
import { MAINNET_MIRROR, MirrorClient, networkFromChain } from "@fallow/mirror";
import { rewardCap } from "@fallow/core";
import { WatchBuy } from "./WatchBuy";
import { PayInjected } from "@/app/PayInjected";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Watch an account — Fallow",
  description:
    "A node that stops paying the full rate looks exactly like one that does: the wallet still says staked and a reward still arrives, about half the size. Fallow checks daily and tells you when that changes.",
};

const TOPIC = process.env["FALLOW_TOPIC_ID"] ?? "";
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const PRICE = BigInt(process.env["FALLOW_WATCH_TINYBAR"] ?? "19158557");

const n = (x: number, min = 0, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

type Diluted = {
  nodeId: string;
  account: string;
  rate: number;
  cap: number;
  stakedHbar: number;
  forgoneHbarPerYear: number;
  description: string;
};

/**
 * The case for the product, recomputed from the chain on every load.
 *
 * Not a figure written into this file. If every node returns to the cap
 * tomorrow this section says so, which is the only honest way to argue from
 * a number that moves.
 */
async function dilution() {
  const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
  const net = await networkFromChain(mc);
  const cap = rewardCap(net);
  const rows: Diluted[] = [];
  for (const node of net.nodes) {
    const rate = Number(node.reward_rate_start ?? 0);
    if (rate >= cap) continue;
    const stakedHbar = Number(node.stake_rewarded ?? 0) / 1e8;
    rows.push({
      nodeId: String(node.node_id),
      account: String(node.node_account_id),
      rate,
      cap,
      stakedHbar,
      // (cap - rate) is tinybar per whole hbar per day; over a year, in HBAR.
      forgoneHbarPerYear: (stakedHbar * (cap - rate) * 365) / 1e8,
      description: String(node.description ?? ""),
    });
  }
  rows.sort((a, b) => b.forgoneHbarPerYear - a.forgoneHbarPerYear);
  return {
    cap,
    nodes: net.nodes.length,
    rows,
    totalStaked: rows.reduce((a, r) => a + r.stakedHbar, 0),
    totalForgone: rows.reduce((a, r) => a + r.forgoneHbarPerYear, 0),
  };
}

async function watches() {
  if (!TOPIC) return { live: false as const, rows: [] as const, lastPass: null };
  try {
    const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
    const now = Math.floor(Date.now() / 1000);
    const replay = await replayTopic(mc, TOPIC);
    const live = activeWatches(replay.records, now);
    let lastPass: { seq: number; at: string; count: number } | null = null;
    for (const r of replay.records) {
      if (r.record.type !== "BATCH") continue;
      if (!lastPass || r.sequenceNumber > lastPass.seq) {
        lastPass = { seq: r.sequenceNumber, at: r.consensusTimestamp, count: r.record.count };
      }
    }
    return {
      live: true as const,
      rows: [...live.values()].map((w) => ({
        target: w.target,
        payer: w.payer,
        daysLeft: Math.max(0, Math.round((Number(w.expires) - now) / 86_400)),
      })),
      lastPass,
    };
  } catch {
    return { live: false as const, rows: [] as const, lastPass: null };
  }
}

export default async function WatchPage() {
  const [d, w] = await Promise.all([dilution(), watches()]);
  const priceHbar = (Number(PRICE) / 1e8).toFixed(8).replace(/0+$/, "");

  return (
    <main className="wrap" style={{ paddingBlock: "2.25rem 1rem" }}>
      <h1 className="claim" style={{ fontSize: "clamp(1.8rem, 4.4vw, 2.6rem)" }}>
        A node that quietly stops paying looks exactly like one that doesn&apos;t.
      </h1>
      <p className="lede">
        Your wallet says staked. A reward arrives. Nothing warns you that it is half the size it
        should be, because a node that is over its maximum stake keeps running and keeps paying —
        just less. Fallow reads the address book every day and tells you when your node crosses
        that line, when it leaves the book entirely, and when your uncollected rewards approach
        the point where they lapse.
      </p>

      <h2 style={{ marginTop: "2.5rem" }}>Right now, on mainnet</h2>
      <p className="sub">
        Recomputed from the address book when you loaded this page. {d.rows.length} of {d.nodes}{" "}
        nodes are paying below the cap of {d.cap} tinybar per HBAR per day.
      </p>

      <div className="stats" style={{ marginTop: "1rem" }}>
        <div className="stat">
          <p className="stat-k">Staked to a node paying below cap</p>
          <p className="stat-v">{n(d.totalStaked)}</p>
          <p className="stat-n">HBAR, earning less than it should</p>
        </div>
        <div className="stat">
          <p className="stat-k">Forgone every year</p>
          <p className="stat-v loss">{n(d.totalForgone)}</p>
          <p className="stat-n">HBAR a year, between those holders</p>
        </div>
        <div className="stat">
          <p className="stat-k">Nodes below the cap</p>
          <p className="stat-v">
            {d.rows.length}
            <span style={{ fontSize: "0.5em", color: "var(--ink-3)" }}> / {d.nodes}</span>
          </p>
          <p className="stat-n">and which ones changes as stake moves</p>
        </div>
      </div>

      {d.rows.length > 0 && (
        <div className="tbl-wrap" style={{ marginTop: "1rem" }}>
          <table>
            <thead>
              <tr>
                <th>Node</th>
                <th>Pays</th>
                <th>Below cap</th>
                <th>Staked to it</th>
                <th>Forgone / yr</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.nodeId}>
                  <td className="v">
                    {r.nodeId} · {r.account}
                    <br />
                    <span style={{ color: "var(--ink-3)" }}>{r.description.slice(0, 40)}</span>
                  </td>
                  <td className="v">{r.rate}</td>
                  <td className="v">{n((100 * (r.cap - r.rate)) / r.cap, 1, 1)}%</td>
                  <td>{n(r.stakedHbar)} HBAR</td>
                  <td className="v">{n(r.forgoneHbarPerYear)} HBAR</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 style={{ marginTop: "2.5rem" }}>Watch an account</h2>
      <p className="sub">
        {priceHbar} HBAR for thirty days. Checked daily; you are told when something changes and
        not otherwise, because a subscriber told the same true thing every day stops reading.
      </p>
      <WatchBuy priceHbar={priceHbar} />
      <div style={{ marginTop: "0.8rem" }}>
        <PayInjected id="0.0.8428337" product="watch" label="Or pay with a browser wallet" />
      </div>

      <h2 style={{ marginTop: "2.5rem" }}>What is being watched</h2>
      {w.rows.length === 0 ? (
        <div className="note">
          <b>Nothing is being watched yet.</b> This list is a reduction over Fallow&apos;s public
          topic, not a table in a database — so when it does have rows, you can replay the topic
          yourself and get the same list without asking us.
        </div>
      ) : (
        <div className="tbl-wrap">
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Bought by</th>
                <th>Days left</th>
              </tr>
            </thead>
            <tbody>
              {w.rows.map((r) => (
                <tr key={`${r.target}:${r.payer}`}>
                  <td className="v">
                    <a href={`/scan/${r.target}`}>{r.target}</a>
                  </td>
                  <td className="v">{r.payer}</td>
                  <td className="v">{r.daysLeft}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {w.lastPass && (
        <p className="why" style={{ marginTop: "0.9rem" }}>
          <b>Last check:</b> sequence {w.lastPass.seq} on the topic, attesting{" "}
          {w.lastPass.count} observation{w.lastPass.count === 1 ? "" : "s"}. Every pass commits to
          what it saw whether or not anything was wrong — otherwise &ldquo;no news&rdquo; and
          &ldquo;nobody looked&rdquo; would be the same thing from outside.
        </p>
      )}

      <div className="note" style={{ marginTop: "2rem" }}>
        <b>What this cannot do.</b> It cannot move your HBAR, and nothing here ever will — a
        staking field is settable only by a transaction signed with the account&apos;s own key, so
        Fallow watches and tells you, and the fix is yours to sign. It also cannot promise that
        something will go wrong: if your node behaves for thirty days you will hear nothing except
        the daily attestation that it was checked.
      </div>
    </main>
  );
}
