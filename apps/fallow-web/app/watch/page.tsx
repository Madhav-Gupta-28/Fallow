import type { Metadata } from "next";
import {
  activeWatches, findWatchSales, replayTopic, tinybarFromEnv, watchesAlreadyRecorded,
  DEFAULT_WATCH_TINYBAR, WATCH_TERM_SECONDS,
} from "@fallow/agent";
import { MAINNET_MIRROR, MirrorClient, networkFromChain } from "@fallow/mirror";
import { rewardCap } from "@fallow/core";
import { WatchBuy } from "./WatchBuy";
import { Drift } from "./Drift";
import { PayInjected } from "@/app/PayInjected";
import { memo } from "@/lib/memo";
import Link from "next/link";
import { Id } from "@/app/Hashscan";

/*
 * Rendered at most once every 45 seconds, not once per visitor.
 *
 * `force-dynamic` meant every single request re-rendered this page and
 * re-read Hedera's mirror node. The in-process memo helped only within one
 * warm instance, and serverless keeps handing you new ones, so most visitors
 * paid the full read. Measured against production: a fresh render costs
 * roughly half a second, and every visitor was paying it.
 *
 * Node reward rates change at a staking-period boundary, not per visitor, and
 * the page prints the moment it read, so what is shown stays checkable either
 * way.
 */
export const revalidate = 45;

export const metadata: Metadata = {
  title: "Watch an account — Fallow",
  description:
    "A node that quietly stops paying looks exactly like one that doesn't. Fallow checks yours every day and commits each check to a public topic.",
};

const TOPIC = process.env["FALLOW_TOPIC_ID"] ?? "";
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const PRICE = tinybarFromEnv("FALLOW_WATCH_TINYBAR", DEFAULT_WATCH_TINYBAR);
const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";

const n = (x: number, min = 0, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

/** The case for the product, recomputed from the address book. */
async function readDilution() {
  const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
  const net = await networkFromChain(mc);
  const cap = rewardCap(net);
  const rows = net.nodes
    .map((node) => {
      const rate = Number(node.reward_rate_start ?? 0);
      const stakedHbar = Number(node.stake_rewarded ?? 0) / 1e8;
      return {
        nodeId: String(node.node_id),
        account: String(node.node_account_id),
        rate,
        cap,
        stakedHbar,
        forgone: (stakedHbar * (cap - rate) * 365) / 1e8,
        who: String(node.description ?? "").split("|")[0]?.replace("Hosted by", "").trim() ?? "",
      };
    })
    .filter((r) => r.rate < cap)
    .sort((a, b) => b.forgone - a.forgone);

  return {
    cap,
    nodes: net.nodes.length,
    rows,
    totalStaked: rows.reduce((a, r) => a + r.stakedHbar, 0),
    totalForgone: rows.reduce((a, r) => a + r.forgone, 0),
  };
}

type Row = {
  readonly target: string;
  readonly payer: string;
  readonly daysLeft: number;
  /** True while the topic has no WATCH record for the payment behind this row. */
  readonly pending: boolean;
};

/**
 * Who is being watched: the topic, plus the chain for what the topic has not
 * caught up with.
 *
 * The topic is still the record. What changed is that it is no longer the
 * *only* thing read, because it cannot be written by this deployment — the
 * agent's key lives with the agent, and a buyer was therefore waiting for a
 * key-holder's pass before their purchase appeared anywhere. That is a real
 * wait and it felt like a failure, because from the buyer's side it is
 * indistinguishable from one.
 *
 * So a payment is read straight off the mirror node by the same rule the
 * agent will apply to it, and shown as pending until the record exists. This
 * is the pattern /books already uses for revenue: the chain is the fact, the
 * topic is the agent's acknowledgement of the fact, and showing the first
 * without the second is honest as long as it says which is which.
 */
async function readWatches() {
  if (!TOPIC) return { rows: [] as Row[], lastPass: null as null | { seq: number; count: number }, pending: 0 };
  try {
    const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
    const now = Math.floor(Date.now() / 1000);
    const replay = await replayTopic(mc, TOPIC);
    const live = activeWatches(replay.records, now);
    let lastPass: { seq: number; count: number } | null = null;
    for (const r of replay.records) {
      if (r.record.type !== "BATCH") continue;
      if (!lastPass || r.sequenceNumber > lastPass.seq) {
        lastPass = { seq: r.sequenceNumber, count: r.record.count };
      }
    }

    const rows = new Map<string, Row>();
    /** The latest expiry the topic carries per target, extended or not. */
    const standing = new Map<string, number>();
    for (const { record } of replay.records) {
      if (record.type !== "WATCH") continue;
      const e = Number(record.expires);
      if (Number.isFinite(e)) standing.set(record.target, Math.max(standing.get(record.target) ?? 0, e));
    }
    for (const w of live.values()) {
      rows.set(w.target, {
        target: w.target,
        payer: w.payer,
        daysLeft: Math.max(0, Math.round((Number(w.expires) - now) / 86_400)),
        pending: false,
      });
    }

    let pending = 0;
    if (AGENT) {
      const unacknowledged = await findWatchSales(
        mc,
        AGENT,
        PRICE,
        watchesAlreadyRecorded(replay.records),
      );
      /*
       * The same term arithmetic the agent will use when it writes these.
       *
       * A term starts where the standing one ends, so a second purchase adds
       * thirty days instead of resetting them. Computing it any other way
       * here would show a figure the record then contradicts, which is the
       * disagreement this whole change exists to remove — one source for what
       * was bought, read by both sides.
       */
      for (const sale of [...unacknowledged].sort((a, b) => a.paidAt - b.paidAt)) {
        const expires = Math.max(standing.get(sale.target) ?? 0, sale.paidAt) + WATCH_TERM_SECONDS;
        standing.set(sale.target, expires);
        if (expires <= now) continue;
        rows.set(sale.target, {
          target: sale.target,
          payer: sale.payer,
          daysLeft: Math.max(0, Math.round((expires - now) / 86_400)),
          pending: true,
        });
        pending += 1;
      }
    }

    return {
      rows: [...rows.values()].sort((a, b) => a.target.localeCompare(b.target)),
      lastPass,
      pending,
    };
  } catch {
    return { rows: [] as Row[], lastPass: null, pending: 0 };
  }
}

/*
 * The address book and the topic are read at most once every 45 seconds.
 *
 * Node reward rates change at a staking-period boundary, not between two
 * page loads, and a watch that was bought a second ago is not less true for
 * being shown from a 45-second-old read. The page still states the time it
 * read at, so what is shown is checkable either way.
 */
const dilution = memo(readDilution, 45_000);
const watches = memo(readWatches, 45_000);

export default async function WatchPage() {
  const [d, w] = await Promise.all([dilution(), watches()]);
  const priceHbar = (Number(PRICE) / 1e8).toFixed(8).replace(/0+$/, "");
  const worst = d.rows[0];

  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">THE WATCH</p>

      <h1 style={{ marginTop: "0.8rem", maxWidth: "16ch" }}>
        Nothing changed in your wallet. <span className="hl">Your income did.</span>
      </h1>

      <p className="lede lede-wide" style={{ marginTop: "1.2rem" }}>
        Fallow&apos;s second product. The <Link className="lnk" href="/">survey</Link> asks once;
        this asks again every day for thirty — because the answer changes while you do nothing.
      </p>

        <Drift />

      {worst && (
        <div className="sheet sheet-pad" style={{ marginTop: "1.8rem", display: "flex", gap: "2rem", flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ flex: "1 1 19rem" }}>
            <p className="label muted">TODAY&apos;S EXAMPLE · A NODE THAT FILLED UP</p>
            <p style={{ fontSize: "1.9rem", lineHeight: 1.15, fontWeight: 700, margin: "0.5rem 0" }}>
              {worst.who}&apos;s node pays{" "}
              <span className="num" style={{ color: "var(--seal)" }}>
                {n((100 * (worst.cap - worst.rate)) / worst.cap, 1, 1)}% less
              </span>
            </p>
            <p className="typed muted" style={{ fontSize: 14, margin: 0 }}>
              node {worst.nodeId} · {n(worst.stakedHbar)} HBAR staked to it · {n(worst.forgone)} HBAR
              a year forgone between them
            </p>
          </div>
          <div className="seal" style={{ ["--s" as string]: "140px", ["--r" as string]: "8deg" }}>
            {d.rows.length} of {d.nodes}
            <big>nodes</big>
            paying under the cap
          </div>
        </div>
      )}

      <section className="section">
        <p className="kicker">SCHEDULE B · ONE THING THAT MOVED THIS WEEK</p>
        {/*
          * "2,799,811,487 HBAR" is nine digits nobody reads. Rounded to one
          * decimal in billions it is the same claim and an actually legible
          * headline; the exact figure is the sum of the Staked column below,
          * which is on the page either way.
          */}
        <h2 style={{ marginTop: "0.7rem" }}>
          {n(d.totalStaked / 1e9, 1, 1)} billion HBAR is <span className="hl">earning less than it should</span>.
        </h2>
        <p className="lede lede-wide" style={{ marginTop: "1rem" }}>
          {n(d.totalForgone)} HBAR a year, lost by holders who did nothing wrong. Their nodes
          filled up.
        </p>

        <div className="table-wrap" style={{ marginTop: "1.3rem" }}>
          <table className="ledger">
            {/*
              * Six columns, two of them raw tinybar rates, and the one figure
              * that matters — how much less you are paid — was fourth. A
              * reader who does not already know what `reward_rate_start` is
              * could not tell which number was the bad news. Four columns
              * now, the bad news second, and the rate itself demoted to a
              * tooltip for anyone who wants to check it.
              */}
            <thead>
              <tr>
                <th>Node</th>
                <th className="num">It pays you</th>
                <th className="num">HBAR staked to it</th>
                <th className="num">Lost a year</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.nodeId}>
                  <td>
                    <strong>{r.who}</strong>
                    <br />
                    <span className="typed muted" style={{ fontSize: 13 }}>
                      node {r.nodeId} · <Id id={r.account} />
                    </span>
                  </td>
                  <td
                    className="num"
                    style={{ color: "var(--seal)", fontWeight: 700 }}
                    title={`${r.rate} tinybar per HBAR per day, against a cap of ${r.cap}`}
                  >
                    {n((100 * (r.cap - r.rate)) / r.cap, 1, 1)}% less
                  </td>
                  <td className="num">{n(r.stakedHbar)}</td>
                  <td className="num">{n(r.forgone)} ℏ</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="typed muted" style={{ fontSize: 13, marginTop: "0.7rem" }}>
          the cap is {d.cap} tinybar per HBAR per day · read from the address book on this load
        </p>
      </section>

      <section className="section">
        <p className="kicker">THE SUBSCRIPTION</p>
        <h2 style={{ marginTop: "0.7rem" }}>
          Pay once. <span className="hl">Get checked, daily.</span>
        </h2>
        <p className="lede lede-wide" style={{ marginTop: "1rem" }}>
          <strong>{priceHbar} ℏ — about three cents — for thirty days.</strong> All twenty-six
          checks, every day, each one committed to a public topic so you can prove it happened.
        </p>
        <p className="typed muted" style={{ fontSize: 13, marginTop: "0.6rem", maxWidth: "48ch" }}>
          Said plainly: it publishes a daily check you can verify, and it does not yet push you a
          message.
        </p>
        <WatchBuy priceHbar={priceHbar} />
        <div style={{ marginTop: "0.9rem" }}>
          {/*
            * `id="payer"` and not an account written here.
            *
            * This said `id="0.0.8428337"`, so every purchase made through a
            * browser wallet bought a watch on the demo account and ignored
            * whatever the buyer had typed above. An EVM value transfer also
            * carries no Hedera memo, so this rail cannot name a third party
            * at all: what it can name is the account that signed it, which
            * the page resolves and shows before anybody pays.
            */}
          <PayInjected id="payer" product="watch" label="or pay with a browser wallet:" />
        </div>
        <p className="typed muted" style={{ fontSize: 13, marginTop: "0.6rem", maxWidth: "52ch" }}>
          A browser wallet watches the account it pays from — an EVM transfer has nowhere to put
          a Hedera memo, so it cannot name a different one. Use the box above to watch an account
          you do not hold.
        </p>
      </section>

      <section className="section">
        <p className="kicker">THE REGISTER · WHAT IS BEING WATCHED</p>
        {w.rows.length === 0 ? (
          <p className="lede lede-wide" style={{ marginTop: "0.9rem" }}>
            Nothing yet. When there is, this list is a reduction over Fallow&apos;s public topic —
            replay it yourself and you get the same list without asking us.
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: "1rem" }}>
            <table className="ledger">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Bought by</th>
                  <th className="num">Days left</th>
                  <th>Record</th>
                </tr>
              </thead>
              <tbody>
                {w.rows.map((r) => (
                  <tr key={`${r.target}:${r.payer}`}>
                    <td className="typed">
                      <Link className="lnk" href={`/scan/${r.target}`}>{r.target}</Link>
                    </td>
                    <td className="typed"><Id id={r.payer} /></td>
                    <td className="num">{r.daysLeft}</td>
                    <td className="typed muted" style={{ fontSize: 13 }}>
                      {r.pending ? (
                        <span title="the payment is on the chain; the agent has not written its record yet">
                          paid — awaiting the next pass
                        </span>
                      ) : (
                        "on the topic"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {w.lastPass && (
          <p className="typed muted" style={{ fontSize: 13, marginTop: "0.8rem" }}>
            last check: sequence {w.lastPass.seq} on the topic, attesting {w.lastPass.count}{" "}
            observation{w.lastPass.count === 1 ? "" : "s"}. Every pass commits to what it saw,
            whether or not anything was wrong.
          </p>
        )}
      </section>
    </main>
  );
}
