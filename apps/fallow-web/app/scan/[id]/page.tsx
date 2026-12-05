import type { Metadata } from "next";
import type { Blueprint, Evidence, Finding } from "@fallow/core";
import type { ReadMeta } from "@fallow/mirror";
import { runScan, ScanFailed } from "@/lib/scan";
import { FixAction } from "./FixAction";
import { PayAndScan } from "./PayAndScan";
import { PayInjected } from "@/app/PayInjected";
import { tinybarFromEnv, DEFAULT_SCAN_TINYBAR } from "@fallow/agent";
import { asked as questionsFor, TOTAL } from "@/lib/catalogue";
import Link from "next/link";
import { Id, type Kind as ScanKind } from "@/app/Hashscan";

/*
 * Rendered at most once every 30 seconds, not once per visitor.
 *
 * `force-dynamic` meant every single request re-rendered this page and
 * re-read Hedera's mirror node. The in-process memo helped only within one
 * warm instance, and serverless keeps handing you new ones, so most visitors
 * paid the full read. Measured against production: a fresh render costs
 * roughly half a second, and every visitor was paying it.
 *
 * A scan is a read of public fields and the page states the second it read,
 * so what is shown stays checkable either way.
 */
export const revalidate = 30;

/** What a survey costs, for the button that charges it. */
const SCAN_PRICE_HBAR = (
  Number(tinybarFromEnv("FALLOW_PRICE_TINYBAR", DEFAULT_SCAN_TINYBAR)) / 1e8
)
  .toFixed(8)
  .replace(/0+$/, "");

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  return { title: `${decodeURIComponent(id)} — Fallow survey` };
}

/**
 * Figures are formatted with an explicit "en-US" locale.
 *
 * A bare toLocaleString follows the machine's locale, and on an en-IN machine
 * 448810000 renders as 44,88,10,000. A number a reader is invited to check by
 * hand must not depend on where the server happens to sit.
 */
const n = (x: number, min = 0, max = 0) =>
  x.toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });
const usd = (x: number) => "$" + (Math.abs(x) < 10 ? n(x, 2, 2) : n(Math.round(x)));
const hbar = (x: number) => (x >= 1000 ? n(Math.round(x)) : n(x, 0, 6));

const when = (consensus: string) => {
  const secs = Number(String(consensus).split(".")[0]);
  if (!Number.isFinite(secs)) return String(consensus);
  return new Date(secs * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC";
};

export default async function ScanPage({ params }: Params) {
  const { id } = await params;
  const asked = decodeURIComponent(id);

  try {
    const { blueprint, meta, requests } = await runScan(asked);
    return <Survey bp={blueprint} meta={meta} requests={requests} asked={asked} />;
  } catch (err) {
    if (err instanceof ScanFailed) {
      return (
        <main className="doc" style={{ paddingTop: "2.6rem" }}>
          <p className="kicker" style={{ color: "var(--seal)" }}>
            {err.detail.code.replaceAll("-", " ").toUpperCase()}
          </p>
          <h1 style={{ marginTop: "0.8rem", maxWidth: "16ch" }}>Nothing to survey.</h1>
          <p className="lede" style={{ marginTop: "1.2rem" }}>{err.detail.message}</p>
          <p style={{ marginTop: "1.4rem" }}>
            <Link className="btn" href="/">Try another id</Link>
          </p>
        </main>
      );
    }
    throw err;
  }
}

function Survey({ bp, meta, requests, asked }: { bp: Blueprint; meta: ReadMeta; requests: number; asked: string }) {
  const nothing = bp.counts.costed === 0;
  const costed = bp.findings.filter((f) => f.severity === "costed");

  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">
        SURVEY · {bp.kind.toUpperCase()}{" "}
        <Id id={bp.id} kind={bp.kind as ScanKind} className="lnk" /> · READ {when(bp.readAt)}
      </p>

      {nothing ? (
        <>
          <h1 style={{ marginTop: "0.8rem", maxWidth: "17ch" }}>
            Nothing here is <span className="hl">losing money</span>.
          </h1>
          <p className="lede" style={{ marginTop: "1.3rem" }}>
            {bp.kind === "account" || bp.kind === "contract"
              ? "Its staking is current, it earns the full rate, and it has no open approvals."
              : `Fallow has no finding set for a ${bp.kind} yet. The id is real; there is simply nothing to say.`}
          </p>
        </>
      ) : (
        <>
          <h1 style={{ marginTop: "0.8rem", maxWidth: "15ch" }}>
            This one loses{" "}
            <span className="hl">
              {bp.annualUsd === null ? `${hbar(bp.annualHbar)} ℏ` : usd(bp.annualUsd)}
            </span>{" "}
            a year.
          </h1>

          <div className="sheet sheet-pad" style={{ marginTop: "1.6rem", display: "flex", gap: "2rem", flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ flex: "1 1 17rem" }}>
              <p className="label muted">EVERY YEAR, FROM NOW ON</p>
              <p className="num" style={{ fontSize: "clamp(2.4rem,6.5vw,4rem)", lineHeight: 1, color: "var(--seal)", fontWeight: 700, margin: "0.4rem 0" }}>
                {bp.annualUsd === null ? `${hbar(bp.annualHbar)} ℏ` : usd(bp.annualUsd)}
              </p>
              <p className="typed muted" style={{ fontSize: 14, margin: 0 }}>
                {hbar(bp.annualHbar)} HBAR
                {bp.annualUsd === null ? " · rate too old to convert" : ` at $${bp.rateUsed.toFixed(6)}`}
              </p>
              {bp.oneOffHbar > 0 && (
                <p className="typed muted" style={{ fontSize: 14, margin: "0.5rem 0 0" }}>
                  plus {hbar(bp.oneOffHbar)} HBAR lost once, kept out of the figure
                </p>
              )}
            </div>
            <div className="seal" style={{ ["--s" as string]: "140px" }}>
              {bp.counts.costed}
              <big>{bp.counts.costed === 1 ? "fault" : "faults"}</big>
              costed from the ledger
            </div>
          </div>

          <p className="typed muted" style={{ fontSize: 14, marginTop: "0.9rem" }}>
            {bp.counts.costed} costed · {bp.counts.flagged} flagged · {bp.counts.info} noted. The
            figure sums the costed ones only, so it understates.
          </p>
        </>
      )}

      {bp.findings.length > 0 && (
        <section className="section">
          <p className="kicker">SCHEDULE OF FINDINGS</p>
          <h2 style={{ marginTop: "0.7rem" }}>What is wrong</h2>
          <div style={{ marginTop: "1.2rem" }}>
            {bp.findings.map((f, i) => (
              <FindingClause key={`${f.id}:${i}`} f={f} i={i + 1} target={bp.id} />
            ))}
          </div>
        </section>
      )}

      <Clear bp={bp} meta={meta} />

      {costed.length > 0 && (
        <section className="section">
          <p className="kicker">REMEDY</p>
          <h2 style={{ marginTop: "0.7rem" }}>
            We hand you the fix. <span className="hl">You sign it.</span>
          </h2>
          <p className="lede lede-wide" style={{ marginTop: "1.1rem" }}>
            About two hundredths of a cent. No lock-up, no bonding, no slashing on Hedera. Fallow
            holds no key of yours and can submit nothing on your behalf.
          </p>
        </section>
      )}

      <section className="section">
        <p className="kicker">BUY THIS SURVEY</p>
        <h2 style={{ marginTop: "0.7rem" }}>Pay the agent three cents.</h2>
        <p className="lede lede-wide" style={{ marginTop: "1rem" }}>
          The same call an agent makes. It is recorded as revenue on Fallow&apos;s public topic.
        </p>
        <div style={{ marginTop: "1.2rem" }}>
          {/*
            * The label names the product and the price.
            *
            * It said only "Pay with", under a heading two lines up. Somebody
            * paid it believing they were buying the watch — a different
            * product, on a different page, one tinybar dearer — and the
            * payment was correct, booked, and not what they wanted. A button
            * that moves money should say what it buys without relying on the
            * heading above it.
            */}
          <PayInjected
            id={bp.id}
            product="scan"
            label={`Pay ${SCAN_PRICE_HBAR} ℏ for this survey with`}
          />
          <details style={{ marginTop: "1rem" }}>
            <summary className="label" style={{ cursor: "pointer", color: "var(--link)" }}>
              OR PAIR A HEDERA WALLET INSTEAD
            </summary>
            <div style={{ marginTop: "0.8rem" }}>
              <PayAndScan id={bp.id} />
            </div>
          </details>
        </div>
      </section>

      <Provenance bp={bp} meta={meta} requests={requests} asked={asked} />
    </main>
  );
}

function FindingClause({ f, i, target }: { f: Finding; i: number; target: string }) {
  const tone = f.severity === "costed" ? "" : f.severity === "flagged" ? "blue" : "ink";
  return (
    <div className="clause">
      <div className="no">§{i}</div>
      <div className="body">
        <div style={{ display: "flex", gap: "0.8rem", alignItems: "baseline", flexWrap: "wrap" }}>
          <h3 style={{ flex: "1 1 15rem", fontFamily: "var(--font-serif)", fontSize: "1.18rem", textTransform: "none", letterSpacing: 0 }}>
            {f.title}
          </h3>
          {f.severity === "costed" ? (
            <span className="num" style={{ color: "var(--seal)", fontWeight: 700 }}>
              {f.usdPerYear > 0 ? usd(f.usdPerYear) : `${hbar(f.hbarPerYear)} ℏ`}
              {f.oneOff ? " once" : " / yr"}
            </span>
          ) : (
            <span className={`stamp ${tone}`}>{f.severity}</span>
          )}
        </div>

        <p style={{ marginTop: "0.5rem" }}>{f.detail}</p>

        {f.severity === "flagged" && (
          <p className="typed muted" style={{ fontSize: 14 }}>
            Not costed — {f.whyNotCosted}
          </p>
        )}

        {f.evidence.length > 0 && (
          <details style={{ marginTop: "0.6rem" }}>
            <summary className="label" style={{ cursor: "pointer", color: "var(--link)" }}>
              ▸ THE {f.evidence.length} FIELD{f.evidence.length === 1 ? "" : "S"} WE READ
            </summary>
            <div className="table-wrap" style={{ marginTop: "0.7rem" }}>
              <table className="ledger">
                <thead>
                  <tr><th>Endpoint</th><th>Field</th><th>Value</th></tr>
                </thead>
                <tbody>
                  {f.evidence.map((e: Evidence, k: number) => (
                    <tr key={k}>
                      <td className="typed" style={{ fontSize: 13 }}>{e.endpoint}</td>
                      <td className="typed" style={{ fontSize: 13 }}>{e.field}</td>
                      <td className="typed" style={{ fontSize: 13 }}>{String(e.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}

        {f.severity === "costed" ? <FixAction id={target} findingId={f.id} /> : null}
      </div>
    </div>
  );
}

/**
 * The questions that found nothing.
 *
 * A survey that prints two findings and stops looks like a tool that knows
 * two things. It asked every question that applies to this kind of id and
 * most of them came back clean, which is the actual result and is worth more
 * to the reader than the silence was — a clean answer to "who can spend your
 * HBAR" is not nothing, it is the thing they wanted to know.
 *
 * Which questions apply is derived from the same catalogue /checks renders,
 * so the two pages cannot drift into disagreeing about what Fallow does.
 */
function Clear({ bp, meta }: { bp: Blueprint; meta: ReadMeta }) {
  const all = questionsFor(bp.kind, meta.tokensFound > 0);
  const hit = new Set(bp.findings.map((f) => f.id));
  const clean = all.filter((c) => !hit.has(c.id));
  if (clean.length === 0) return null;

  return (
    <section className="section">
      <p className="kicker">ASKED AND CLEAR</p>
      <h2 style={{ marginTop: "0.7rem" }}>
        {all.length} of the {TOTAL} questions apply here.{" "}
        <span className="hl">{clean.length} came back clean.</span>
      </h2>
      <div className="table-wrap" style={{ marginTop: "1.1rem" }}>
        <table className="ledger">
          <tbody>
            {clean.map((c) => (
              <tr key={c.id}>
                <td>{c.asks}</td>
                <td className="num muted" style={{ width: "8rem", textAlign: "right" }}>no</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="typed muted" style={{ fontSize: 13, marginTop: "0.8rem" }}>
        the other {TOTAL - all.length} apply to tokens, contracts and topics —{" "}
        <Link className="lnk" href="/checks">see all {TOTAL}</Link>
      </p>
    </section>
  );
}

function Provenance({ bp, meta, requests, asked }: { bp: Blueprint; meta: ReadMeta; requests: number; asked: string }) {
  /*
   * Nine rows became two sentences and two links.
   *
   * The point of this block is that a reader can check the figures, and nine
   * labelled rows of jargon is not how that is done — "reward cap", "reads",
   * "tokens" and "rate" were four rows saying one thing: here is what was
   * read, when, and at what price. The two things worth their own line are
   * the two that let somebody go and look: the JSON this page was built from,
   * and the account on HashScan.
   */
  const resolved = asked === bp.id ? bp.id : `${asked} → ${bp.id}`;
  return (
    <section className="section">
      <div className="double-rule" style={{ marginBottom: "1.1rem" }} />
      <p className="kicker">CHECK IT YOURSELF</p>
      <p className="typed muted" style={{ fontSize: 14, marginTop: "0.8rem", maxWidth: "62ch" }}>
        {resolved} · {bp.kind} · read {when(bp.readAt)} in {requests} GETs and no writes.
        {bp.rateStale
          ? " The HBAR price was too old to present, so dollar figures are withheld."
          : ` Converted at $${bp.rateUsed.toFixed(6)} per HBAR.`}
        {meta.tokensFound > 0 ? ` ${meta.tokensChecked} of ${meta.tokensFound} tokens checked.` : ""}
      </p>
      <p style={{ marginTop: "0.9rem" }}>
        <a className="lnk" href={`/api/scan/${encodeURIComponent(bp.id)}`} target="_blank" rel="noopener noreferrer">
          the JSON this page was built from
        </a>
        {" · "}
        <a
          className="lnk"
          href={`https://hashscan.io/mainnet/${bp.kind}/${bp.id}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          this {bp.kind} on HashScan ↗
        </a>
      </p>
    </section>
  );
}
