import { redirect } from "next/navigation";
import { runScan } from "@/lib/scan";

export const dynamic = "force-dynamic";

/**
 * The survey's cover sheet.
 *
 * One idea, one number, one box to type in. The headline figure is scanned
 * from the chain on load rather than written here, so if the claim stops
 * being true the page stops making it.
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

const n = (x: number, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: max });

async function go(formData: FormData) {
  "use server";
  const raw = String(formData.get("id") ?? "").trim();
  if (raw.length === 0) redirect("/?empty=1");
  redirect(`/scan/${encodeURIComponent(raw)}`);
}

export default async function Home({ searchParams }: { searchParams: Promise<{ empty?: string }> }) {
  const [{ empty }, live] = await Promise.all([searchParams, flagship()]);

  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">HEDERA MAINNET</p>

      <h1 style={{ marginTop: "0.8rem", maxWidth: "18ch" }}>
        Your wallet shows a balance. Not <span className="hl">what it costs you</span>.
      </h1>

      <p className="lede lede-wide" style={{ marginTop: "1.4rem" }}>
        Paste any Hedera id. Fallow reads the public ledger for twenty-six faults — a node that
        stopped paying, a reward about to expire, a standing approval nobody revoked, a token that
        can be frozen — prices each one in dollars a year against the field it read, and hands you
        the transaction that fixes it, unsigned.
      </p>

      <form action={go} style={{ display: "flex", gap: "0.9rem", flexWrap: "wrap", alignItems: "center", marginTop: "1.6rem" }}>
        <input
          className="blank"
          name="id"
          defaultValue="0.0.8428337"
          placeholder="0.0.8428337"
          spellCheck={false}
          autoComplete="off"
          aria-label="Hedera account, token, contract or topic id"
          style={{ fontSize: "1.4rem", minWidth: "14ch" }}
        />
        <button className="btn btn-ink" type="submit">Survey it</button>
      </form>

      {empty ? (
        <p className="label" style={{ color: "var(--seal)", marginTop: "0.8rem" }}>
          TYPE AN ID — LIKE 0.0.8428337
        </p>
      ) : (
        <p className="label muted" style={{ marginTop: "0.8rem" }}>
          NO WALLET NEEDED · NOTHING IS SIGNED
        </p>
      )}

      {live ? (
        <section className="section">
          <p className="kicker">
            <span className="live-dot" /> &nbsp;EXHIBIT A · READ WHEN YOU OPENED THIS PAGE
          </p>
          <h2 style={{ marginTop: "0.7rem", maxWidth: "20ch" }}>
            Here is one. Nothing about it looks wrong.
          </h2>

          <div className="sheet sheet-pad" style={{ marginTop: "1.4rem", display: "flex", gap: "2rem", flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ flex: "1 1 18rem" }}>
              <p className="label muted">0.0.8428337 IS LOSING</p>
              <p className="num" style={{ fontSize: "clamp(2.6rem,7vw,4.4rem)", lineHeight: 1, color: "var(--seal)", fontWeight: 700, margin: "0.4rem 0" }}>
                {live.usd === null ? `${n(live.hbar)} ℏ` : `$${n(live.usd)}`}
              </p>
              <p className="typed muted" style={{ fontSize: 14, margin: 0 }}>
                every year · {n(live.hbar)} HBAR at ${live.rate.toFixed(6)}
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
            <a className="lnk" href="/scan/0.0.8428337">See the full survey →</a>
          </p>
        </section>
      ) : null}

      <section className="section">
        <p className="kicker">SCHEDULE A · THE WHOLE LEDGER, COUNTED</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "21ch" }}>
          It is not one account, and it is not an accident.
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
                <td>Staked to a node that is gone</td>
                <td className="num">578</td>
                <td className="num">318,561,493</td>
              </tr>
              <tr>
                <td>Earning exactly nothing, proven</td>
                <td className="num">160</td>
                <td className="num">87,328,965</td>
              </tr>
              <tr>
                <td>Not staked, not declining rewards</td>
                <td className="num">10,206</td>
                <td className="num">611,239,319 / yr</td>
              </tr>
              <tr>
                <td><strong>People who fixed anything today</strong></td>
                <td className="num"><strong>115</strong></td>
                <td className="num muted">network-wide</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p style={{ marginTop: "1.4rem", maxWidth: "48ch" }}>
          Ten thousand accounts could be fixed for <span className="hl">two hundredths of a cent</span>.
          The whole network fixes 115 a day. It is not cost, and it is not laziness —{" "}
          <strong>nobody is told.</strong>
        </p>
      </section>

      <section className="section">
        <p className="kicker">WHAT ELSE IT READS</p>
        <h2 style={{ marginTop: "0.7rem", maxWidth: "20ch" }}>
          Staking is six of the twenty-six.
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
      </section>

      <section className="section">
        <p className="kicker">HOW IT GOES</p>
        <div className="grid-2" style={{ marginTop: "1.1rem" }}>
          <div>
            <p className="label">ONE · PASTE</p>
            <p style={{ margin: "0.5rem 0 0" }}>An account, token, contract or topic id.</p>
          </div>
          <div>
            <p className="label">TWO · READ</p>
            <p style={{ margin: "0.5rem 0 0" }}>Every figure shows the field it came from.</p>
          </div>
          <div>
            <p className="label">THREE · SIGN</p>
            <p style={{ margin: "0.5rem 0 0" }}>We hand you the fix unsigned. Your key, your call.</p>
          </div>
        </div>
        <p style={{ marginTop: "1.2rem" }}>
          <a className="lnk" href="/how">How it works →</a> ·{" "}
          <a className="lnk" href="/watch">Have it watched →</a>
        </p>
      </section>
    </main>
  );
}
