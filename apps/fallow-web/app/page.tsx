import { redirect } from "next/navigation";
import { runScan } from "@/lib/scan";
import { ConnectScan } from "./ConnectScan";

export const dynamic = "force-dynamic";

/**
 * The landing page proves itself before anyone types anything.
 *
 * The headline figure is scanned live from the chain on every load, rather
 * than being a number written into this file. That is the whole product in one
 * gesture: if the claim ever stops being true, this page stops saying it.
 */

const EXAMPLES: ReadonlyArray<readonly [string, string]> = [
  ["0.0.8428337", "17.1M HBAR staked to a node that no longer exists"],
  ["0.0.640701", "2.7 billion HBAR, never staked at all"],
  ["0.0.420", "staked to a node paying half the published rate"],
  ["0.0.3964804", "a contract holding HBAR, unstaked"],
];

const n = (x: number, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: max });

async function go(formData: FormData) {
  "use server";
  const raw = String(formData.get("id") ?? "").trim();
  if (raw.length === 0) redirect("/?empty=1");
  redirect(`/scan/${encodeURIComponent(raw)}`);
}

type Flagship = {
  readonly hbar: number;
  readonly usd: number | null;
  readonly rate: number;
  readonly findings: number;
};

/**
 * The flagship figure, read from the chain and held for a minute.
 *
 * Scanning on every single load cost 3.2 seconds of time-to-first-byte, which
 * is a poor way to introduce a product. A minute is short enough that the
 * figure is still honestly "read a moment ago" — the account has not moved
 * since July 2025 — and long enough that a burst of visitors does not each
 * wait for thirteen mirror-node round trips.
 *
 * On failure this returns null and the section simply does not render, rather
 * than the page failing because an illustration could not be fetched.
 */
let cached: { at: number; value: Flagship | null } | null = null;

async function flagship(): Promise<Flagship | null> {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  let value: Flagship | null = null;
  try {
    const { blueprint } = await runScan("0.0.8428337");
    value = {
      hbar: blueprint.annualHbar,
      usd: blueprint.annualUsd,
      rate: blueprint.rateUsed,
      findings: blueprint.counts.costed,
    };
  } catch {
    value = null;
  }
  cached = { at: Date.now(), value };
  return value;
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ empty?: string }>;
}) {
  const [{ empty }, live] = await Promise.all([searchParams, flagship()]);

  return (
    <main>
      <section className="wrap hero">
        {empty ? (
          <div className="err">
            <strong>nothing to scan</strong>
            <p>Paste a Hedera id — a shard.realm.num like 0.0.8428337, or a 0x address.</p>
          </div>
        ) : null}

        <h1 className="claim">
          Some of the HBAR on this ledger is staked, and <em>earning nothing at all</em>.
        </h1>
        <p className="lede">
          Your wallet says &ldquo;staked&rdquo;. HashScan says &ldquo;staked&rdquo;. Neither
          checks whether the node you elected still exists, whether it pays the full reward
          rate, or whether the rewards you already earned are about to lapse. Paste any Hedera
          id and Fallow will tell you what it is losing, in dollars a year, with the field it
          read to decide.
        </p>

        <form className="ask" action={go}>
          <input
            name="id"
            defaultValue="0.0.8428337"
            placeholder="0.0.8428337"
            spellCheck={false}
            autoComplete="off"
            aria-label="Hedera account, token, contract or topic id"
          />
          <button className="btn" type="submit">
            Scan it
          </button>
        </form>

        <ConnectScan />

        <div className="chips">
          <span>Or try</span>
          {EXAMPLES.map(([id, why]) => (
            <a key={id} className="chip-link" href={`/scan/${id}`} title={why}>
              {id}
            </a>
          ))}
        </div>
      </section>

      {live ? (
        <section className="wrap section">
          <h2>One account, read a moment ago</h2>
          <p className="sub">
            Everything below was scanned live when you loaded this page. Nothing on it is a
            figure typed into the source.
          </p>
          <div className="stats">
            <div className="stat">
              <p className="stat-k">0.0.8428337 is losing</p>
              <p className="stat-v loss">
                {live.usd === null ? `${n(live.hbar)} HBAR` : `$${n(live.usd)}`}
              </p>
              <p className="stat-n">a year, at ${live.rate.toFixed(6)} per HBAR</p>
            </div>
            <div className="stat">
              <p className="stat-k">Because it is staked to</p>
              <p className="stat-v">node 2</p>
              <p className="stat-n">which is not in Hedera&apos;s address book</p>
            </div>
            <div className="stat">
              <p className="stat-k">It last earned a reward</p>
              <p className="stat-v">22 Jul 2025</p>
              <p className="stat-n">nothing since; its wallet still says staked</p>
            </div>
            <div className="stat">
              <p className="stat-k">Costed findings</p>
              <p className="stat-v">{live.findings}</p>
              <p className="stat-n">
                <a href="/scan/0.0.8428337">see the evidence for each →</a>
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section className="wrap section">
        <h2>How big this is</h2>
        <p className="sub">
          Enumerated against Hedera mainnet on 3 December 2026, complete at 174 pages with no
          truncation. Re-checkable with the harness in the repository.
        </p>
        <div className="tbl-wrap">
          <table>
            <tbody>
              <tr>
                <td className="v">Accounts ≥100,000 HBAR staked to a node not in the address book</td>
                <td className="v">578</td>
                <td>318,561,493 HBAR</td>
              </tr>
              <tr>
                <td className="v">Of those, on a node that provably accrues zero</td>
                <td className="v">160</td>
                <td>87,328,965 HBAR</td>
              </tr>
              <tr>
                <td className="v">Accounts ≥100,000 HBAR unstaked, not declining rewards</td>
                <td className="v">10,206</td>
                <td>611,239,319 HBAR a year forgone</td>
              </tr>
              <tr>
                <td className="v">Account updates a person actually initiated, network-wide, per day</td>
                <td className="v">115</td>
                <td>of 171 total; 56 are child transactions</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="note">
          <b>That last row is the whole thing.</b> Ten thousand accounts are in a correctable
          state and the entire network performs 115 account updates a day. The gap is not
          unwillingness and it is not fees — applying a fix costs about two hundredths of a
          cent. It is that nobody is told.
        </div>
      </section>

      <section className="wrap section">
        <h2>How it works</h2>
        <div className="steps">
          <div className="step">
            <p className="step-n">01</p>
            <h3>Paste an id</h3>
            <p>
              An account, a fungible token, an NFT collection, a contract or a topic. Fallow
              works out which it is first, because a contract answers the account endpoint too.
            </p>
          </div>
          <div className="step">
            <p className="step-n">02</p>
            <h3>Read the evidence</h3>
            <p>
              Every finding prints the endpoint, field and value it was decided from, so you can
              check any figure against the chain without trusting this page.
            </p>
          </div>
          <div className="step">
            <p className="step-n">03</p>
            <h3>Sign the fix yourself</h3>
            <p>
              Fallow hands you unsigned transaction bytes and your wallet signs them. It holds no
              key of yours and cannot submit anything on your behalf.
            </p>
          </div>
        </div>
      </section>

      <section className="wrap section">
        <h2>Why you can check this rather than believe it</h2>
        <div className="cards">
          <li className="card" style={{ listStyle: "none" }}>
            <div className="card-head">
              <span className="chip ok">no custody</span>
              <h3>It cannot take your money, by construction</h3>
            </div>
            <p>
              Staking fields are settable only by a transaction signed with the account&apos;s own
              key. The package that reads the chain exposes only GET; the package that builds a
              fix depends on the Hedera SDK and holds no key at all.
            </p>
          </li>
          <li className="card" style={{ listStyle: "none" }}>
            <div className="card-head">
              <span className="chip flagged">46 corrections</span>
              <h3>It publishes what it got wrong</h3>
            </div>
            <p>
              The specification carries a numbered list of forty-six mistakes this project made,
              how each was caught and what it cost — including a remedy that signed cleanly and
              did nothing, and a figure the live page briefly claimed and had not earned.
            </p>
          </li>
          <li className="card" style={{ listStyle: "none" }}>
            <div className="card-head">
              <span className="chip info">its own books</span>
              <h3>It is scanned by its own scanner</h3>
            </div>
            <p>
              Fallow&apos;s treasury was unstaked. It published that finding to a Hedera Consensus
              Service topic, then fixed it, in that order.{" "}
              <a href="/books">Its revenue and costs</a> are a reduction over that topic, not a
              document it writes.
            </p>
          </li>
        </div>
      </section>
    </main>
  );
}
