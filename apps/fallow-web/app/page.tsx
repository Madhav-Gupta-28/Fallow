import { Suspense } from "react";
import { runScan } from "@/lib/scan";
import { readBooks } from "@/lib/books";
import { SurveyForm } from "./SurveyForm";
import { Loop } from "./Loop";
import { UseCases } from "./UseCases";
import { Products } from "./Products";
import { Id } from "./Hashscan";
import { tinybarFromEnv, DEFAULT_SCAN_TINYBAR } from "@fallow/agent";
import Link from "next/link";

/*
 * Rendered at most once every 60 seconds, not once per visitor.
 *
 * `force-dynamic` meant every single request re-rendered this page and
 * re-read Hedera's mirror node. The in-process memo helped only within one
 * warm instance, and serverless keeps handing you new ones, so most visitors
 * paid the full read. Measured against production: a fresh render costs
 * roughly half a second, and every visitor was paying it.
 *
 * The flagship scan was already held for 60 seconds in memory, and the page
 * prints the moment it read, so what is shown stays checkable either way.
 */
export const revalidate = 60;

/**
 * The survey's cover sheet.
 *
 * One idea, one number, one box to type in. The headline figure is scanned
 * from the chain on load rather than written here, so if the claim stops
 * being true the page stops making it.
 *
 * That scan used to block the whole page. Nothing above it needs the chain —
 * the headline, the lede and the box someone came here to type in are all
 * fixed text — and they were waiting on a mirror-node read to paint. The
 * exhibit is suspended now, so the shell flushes first and the live figure
 * arrives into a space already on screen.
 */

type Flagship = { hbar: number; usd: number | null; rate: number; costed: number };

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
      costed: blueprint.counts.costed,
    };
  } catch {
    value = null;
  }
  cached = { at: Date.now(), value };
  return value;
}

const PRICE_HBAR = (
  Number(tinybarFromEnv("FALLOW_PRICE_TINYBAR", DEFAULT_SCAN_TINYBAR)) / 1e8
).toFixed(8).replace(/0+$/, "");

const n = (x: number, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: max });

export default function Home() {

  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">HEDERA MAINNET</p>

      <h1 style={{ marginTop: "0.8rem", maxWidth: "17ch" }}>
        Your account can lose money while <span className="hl">nothing looks wrong</span>.
      </h1>

      {/*
        * Staking was the whole lede, and staking is six of twenty-six checks.
        * A reader who does not stake read the first two sentences and decided
        * this was not for them — while an approval they signed once, a token
        * that can be frozen under them and a fee that can be raised later are
        * all things Fallow reads and none of them were mentioned.
        */}
      <p className="lede lede-wide" style={{ marginTop: "1.4rem" }}>
        An approval you signed once can still move your tokens. A token you hold can be frozen,
        or quietly take a bigger cut. The node you staked to shut down a year ago. None of it
        shows in your wallet. Paste any Hedera id and Fallow tells you what that costs you a
        year — then hands you the one transaction that fixes it, unsigned.
      </p>

      <SurveyForm placeholder="0.0.8428337" />

      {/* Accounts that are not ours have paid for this. It was provable and
          invisible, which is the worst combination a claim can have — and the
          count is read from the chain, because the hardcoded "3" was still
          saying three on the day the fifth buyer paid. */}
      <Suspense fallback={<PaidByLink />}>
        <PaidBy />
      </Suspense>

      <Suspense fallback={<ExhibitSkeleton />}>
        <Exhibit />
      </Suspense>

      <section className="section">
        <p className="kicker">TWO PRODUCTS</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "22ch" }}>
          Ask once, or <span className="hl">ask every day</span>.
        </h2>
        <Products priceHbar={PRICE_HBAR} />
      </section>

      {/*
        * Who it is for, and how it goes, used to sit at the very bottom —
        * after the catalogue, the network tally and the agent diagram. They
        * are the two things a reader needs in order to care about any of
        * that, so they now come before it.
        */}
      <section className="section">
        <p className="kicker">WHO IT IS FOR</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "20ch" }}>
          Three people, one reading.
        </h2>
        <UseCases />
      </section>

      <section className="section">
        <p className="kicker">WHAT ELSE IT READS</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "22ch" }}>
          Staking is six of the <span className="hl">twenty-six</span>.
        </h2>
        <div className="table-wrap" style={{ marginTop: "1.2rem" }}>
          <table className="ledger">
            <thead>
              <tr><th>It also asks</th><th>Because</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>Who can move your tokens without asking?</td>
                <td className="muted">an approval outlives the thing it was for</td>
              </tr>
              <tr>
                <td>Can anything you hold be frozen, or paused?</td>
                <td className="muted">someone else still holds that key</td>
              </tr>
              <tr>
                <td>Does a token take a cut when you send it?</td>
                <td className="muted">and can that cut be raised later</td>
              </tr>
              <tr>
                <td>Are rewards you earned about to expire?</td>
                <td className="muted">Hedera keeps 365 periods, then they are gone</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p style={{ marginTop: "1rem" }}>
          <Link className="lnk" href="/checks">See all twenty-six →</Link>
        </p>
      </section>

      <section className="section">
        <p className="kicker">SCHEDULE A · THE WHOLE LEDGER, COUNTED</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "21ch" }}>
          Ten thousand accounts, losing the same way.
        </h2>

        <div className="table-wrap" style={{ marginTop: "1.3rem" }}>
          <table className="ledger">
            <thead>
              <tr>
                <th>What we counted</th>
                <th className="num">Accounts</th>
                <th className="num">HBAR</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Staked to a node that is <strong>gone</strong></td>
                <td className="num"><strong>578</strong></td>
                <td className="num">318,561,493</td>
              </tr>
              <tr>
                <td>Earning <strong>exactly nothing</strong>, proven</td>
                <td className="num"><strong>160</strong></td>
                <td className="num">87,328,965</td>
              </tr>
              <tr>
                <td>Not staked, not declining rewards</td>
                <td className="num"><strong>10,206</strong></td>
                <td className="num">611,239,319 / yr</td>
              </tr>
              <tr>
                <td><strong>People who fixed anything today</strong></td>
                <td className="num" style={{ color: "var(--seal)", fontWeight: 700 }}>115</td>
                <td className="num muted">network-wide</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/*
          * This was a paragraph, and the paragraph was wrong by four orders
          * of magnitude: "ten thousand accounts could be fixed for two
          * hundredths of a cent" was the cost of fixing ONE. A
          * CRYPTOUPDATEACCOUNT is 440,572 tinybar — $0.000198 at $0.045000 —
          * so ten thousand of them is $1.98. Which is the better sentence
          * anyway, and now it is also true.
          */}
        <p
          style={{
            marginTop: "1.5rem",
            maxWidth: "24ch",
            fontFamily: "var(--font-serif)",
            fontWeight: 700,
            fontSize: "clamp(1.5rem,4.4vw,2.1rem)",
            lineHeight: 1.18,
          }}
        >
          Fixing all ten thousand costs about two dollars.{" "}
          <span className="hl">Nobody is told.</span>
        </p>
      </section>

      <section className="section">
        <p className="kicker">IT IS AN AGENT, NOT A WEBSITE</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "22ch" }}>
          It gets paid, and it <span className="hl">pays</span>.
        </h2>
        <Loop />
      </section>
    </main>
  );
}

/**
 * How many strangers have paid, counted from the chain rather than recalled.
 *
 * Suspended on its own so the headline and the box a visitor came here to
 * type in are never waiting on a topic replay, and wrapped so that a mirror
 * node having a bad minute costs the sentence its number, not the page.
 */
async function PaidBy() {
  let n = 0;
  try {
    ({ externalPayerCount: n } = await readBooks());
  } catch {
    n = 0;
  }
  if (n < 1) return <PaidByLink />;
  return (
    <p className="typed muted" style={{ fontSize: 14, marginTop: "0.9rem" }}>
      <Link className="lnk" href="/books">
        {n} account{n === 1 ? "" : "s"} that aren&apos;t ours have paid for this
      </Link>
    </p>
  );
}

/** The same line with the count left out, for when the chain will not say. */
function PaidByLink() {
  return (
    <p className="typed muted" style={{ fontSize: 14, marginTop: "0.9rem" }}>
      <Link className="lnk" href="/books">Accounts that aren&apos;t ours have paid for this</Link>
    </p>
  );
}

/** The live figure, which is the only thing on this page that waits. */
async function Exhibit() {
  const live = await flagship();
  if (!live) return null;
  return (
    <section className="section">
        <p className="kicker">
          <span className="live-dot" /> &nbsp;EXHIBIT A
        </p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "20ch" }}>
          Here is one. Nothing about it looks wrong.
        </h2>

        <div className="sheet sheet-pad" style={{ marginTop: "1.4rem", display: "flex", gap: "2rem", flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ flex: "1 1 18rem" }}>
            {/*
              * A figure on its own is a number nobody can read. The label now
              * says what the number is and over what period, and the id is a
              * link to the explorer rather than text to copy out by hand.
              */}
            <p className="label muted">
              <Id id="0.0.8428337" className="lnk" /> LOSES, EVERY YEAR
            </p>
            <p className="num" style={{ fontSize: "clamp(2.6rem,7vw,4.4rem)", lineHeight: 1, color: "var(--seal)", fontWeight: 700, margin: "0.4rem 0" }}>
              {live.usd === null ? `${n(live.hbar)} ℏ` : `$${n(live.usd)}`}
            </p>
            <p className="typed muted" style={{ fontSize: 14, margin: 0 }}>
              {n(live.hbar)} HBAR a year, at ${live.rate.toFixed(6)} — and it keeps losing it
              until one transaction is signed
            </p>
          </div>
          <div className="seal" style={{ ["--s" as string]: "150px" }}>
            staked to
            <big>node 2</big>
            which no longer exists
          </div>
        </div>

        <p style={{ marginTop: "1.3rem", maxWidth: "48ch" }}>
          The balance is intact. The wallet says staked. A reward is shown as pending. The only
          thing wrong is that the node it elected left Hedera&apos;s address book in{" "}
          <strong>July 2025</strong>, and nothing anywhere says so.
        </p>
        <p>
          <Link className="lnk" href="/scan/0.0.8428337">See the full survey →</Link>
        </p>
      </section>
  );
}

/** Space the exhibit will land in, so the page does not jump when it does. */
function ExhibitSkeleton() {
  return (
    <section className="section" aria-busy="true">
      <p className="kicker">
        <span className="live-dot" /> &nbsp;EXHIBIT A · READING THE CHAIN
      </p>
      <div className="sheet sheet-pad" style={{ marginTop: "1.4rem" }}>
        <div className="sk sk-line" style={{ width: "14rem" }} />
        <div className="sk sk-fig" />
        <div className="sk sk-line" style={{ width: "20rem", maxWidth: "100%" }} />
      </div>
    </section>
  );
}
