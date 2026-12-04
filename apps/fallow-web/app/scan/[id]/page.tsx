import type { Metadata } from "next";
import type { Blueprint, Evidence, Finding } from "@fallow/core";
import type { ReadMeta } from "@fallow/mirror";
import { runScan, ScanFailed } from "@/lib/scan";
import { FixAction } from "./FixAction";
import { PayAndScan } from "./PayAndScan";
import { PayInjected } from "@/app/PayInjected";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  return { title: `${decodeURIComponent(id)} — Fallow` };
}

/**
 * Every number here is formatted with an explicit "en-US" locale.
 *
 * A bare toLocaleString() follows the machine's locale, and on an en-IN
 * machine it renders 448810000 as 44,88,10,000. A figure a reader is invited
 * to check by hand must not depend on where the server happens to be.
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
    return <Report bp={blueprint} meta={meta} requests={requests} asked={asked} />;
  } catch (err) {
    if (err instanceof ScanFailed) {
      return (
        <main className="wrap wrap-narrow" style={{ paddingBlock: "3rem" }}>
          <div className="err">
            <strong>{err.detail.code.replaceAll("-", " ")}</strong>
            <p>{err.detail.message}</p>
          </div>
          <a className="btn btn-ghost" href="/">
            Scan something else
          </a>
        </main>
      );
    }
    throw err;
  }
}

function Report({
  bp, meta, requests, asked,
}: {
  bp: Blueprint; meta: ReadMeta; requests: number; asked: string;
}) {
  const nothing = bp.counts.costed === 0;
  const costedIds = bp.findings.filter((f) => f.severity === "costed").map((f) => f.id);

  return (
    <main className="wrap" style={{ paddingBlock: "2.25rem 1rem" }}>
      <div className="headline">
        <p className="k">
          {bp.kind} {bp.id} is losing, per year
        </p>
        {nothing ? (
          <p className="fig nil">Nothing we can put a number on.</p>
        ) : (
          <p className="fig">
            {bp.annualUsd === null ? `${hbar(bp.annualHbar)} HBAR` : usd(bp.annualUsd)}
          </p>
        )}
        {!nothing && (
          <p className="fig-sub">
            {hbar(bp.annualHbar)} HBAR a year
            {bp.annualUsd === null
              ? " · the exchange rate is too old to convert, so no dollar figure is shown"
              : ` at $${bp.rateUsed.toFixed(6)} per HBAR`}
          </p>
        )}
        {bp.oneOffHbar > 0 && (
          <p className="fig-sub">
            Plus {hbar(bp.oneOffHbar)} HBAR
            {bp.oneOffUsd === null ? "" : ` (${usd(bp.oneOffUsd)})`} lost once rather than every
            year, kept out of the figure above.
          </p>
        )}
        <p className="fig-sub">
          {bp.counts.costed} costed, {bp.counts.flagged} flagged, {bp.counts.info} for
          information — the figure is the sum of the costed ones only, so it understates.
        </p>
      </div>

      {bp.findings.length === 0 ? (
        <div className="note">
          <b>Fallow found nothing to report on {bp.id}.</b>{" "}
          {bp.kind === "account" || bp.kind === "contract"
            ? "Its staking election is current, it earns the full published reward rate, and it has no standing approvals."
            : `Fallow does not yet have a finding set for a ${bp.kind}. The id resolved correctly; there is simply nothing here to say about it.`}
        </div>
      ) : (
        <ul className="cards">
          {/*
            Keyed by position, not by f.id. A finding id names a TYPE from the
            catalogue and several types legitimately occur more than once in
            one scan — one `crypto-allowance-open` per spender, for instance.
          */}
          {bp.findings.map((f, i) => (
            <Card key={`${f.id}:${i}`} f={f} target={bp.id} />
          ))}
        </ul>
      )}

      {costedIds.length > 0 && (
        <div className="note">
          <b>Nothing above was signed and nothing was submitted.</b> A fix is handed to you as
          unsigned transaction bytes: your wallet signs them, or you decline. Applying one costs
          about 440,000 tinybar — roughly two hundredths of a cent — and there is no lock-up, no
          bonding period and no slashing on Hedera.
        </div>
      )}

      <PayAndScan id={bp.id} />
      <div style={{ marginTop: "-0.6rem", marginBottom: "1.5rem" }}>
        <PayInjected id={bp.id} product="scan" label="Or pay with a browser wallet" />
      </div>

      <Provenance bp={bp} meta={meta} requests={requests} asked={asked} />
    </main>
  );
}

function Card({ f, target }: { f: Finding; target: string }) {
  return (
    <li className="card">
      <div className="card-head">
        <span className={`chip ${f.severity}`}>{f.severity}</span>
        <h3>{f.title}</h3>
        {f.severity === "costed" && (
          <span className="cost">
            {f.usdPerYear > 0 ? usd(f.usdPerYear) : `${hbar(f.hbarPerYear)} HBAR`}
            {f.oneOff ? " once" : "/yr"}
          </span>
        )}
      </div>

      <p>{f.detail}</p>

      {f.severity === "flagged" && (
        <p className="why">
          <b>Why there is no number on this:</b> {f.whyNotCosted}
        </p>
      )}

      {f.evidence.length > 0 && (
        <details className="ev">
          <summary>
            {f.evidence.length} field{f.evidence.length === 1 ? "" : "s"} read from the mirror
            node
          </summary>
          <div className="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Field</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {f.evidence.map((e: Evidence, i: number) => (
                  <tr key={i}>
                    <td>{e.endpoint}</td>
                    <td>{e.field}</td>
                    <td className="v">{String(e.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {f.severity === "costed" ? (
        <FixAction id={target} findingId={f.id} />
      ) : f.remedy ? (
        <p className="why">
          There is a transaction for this — <b>{f.remedy.op}</b>
          {"spender" in f.remedy ? ` on ${f.remedy.spender}` : ""} — but Fallow will not put a
          figure on the finding, so it does not push the fix either.
        </p>
      ) : null}
    </li>
  );
}

function Provenance({
  bp, meta, requests, asked,
}: {
  bp: Blueprint; meta: ReadMeta; requests: number; asked: string;
}) {
  return (
    <section className="prov">
      <dl>
        <dt>asked</dt>
        <dd>{asked}</dd>
        <dt>resolved</dt>
        <dd>
          {bp.id} · {bp.kind}
        </dd>
        <dt>read at</dt>
        <dd>{when(bp.readAt)}</dd>
        <dt>rate</dt>
        <dd>
          ${bp.rateUsed.toFixed(6)} per HBAR{bp.rateStale ? " (too old to present)" : ""}
        </dd>
        <dt>reward cap</dt>
        <dd>{bp.rewardCap} tinybar per hbar per day, the highest any node publishes</dd>
        <dt>requests</dt>
        <dd>
          {requests} GETs to the mirror node, no writes · {meta.requests} of them to read this id
        </dd>
        <dt>tokens</dt>
        <dd>
          {meta.tokensFound === 0
            ? "none held"
            : `${meta.tokensChecked} of ${meta.tokensFound} checked in full${
                meta.tokenListTruncated ? ", and more are associated than one page lists" : ""
              }`}
        </dd>
        <dt>json</dt>
        <dd>
          <a href={`/api/scan/${encodeURIComponent(bp.id)}`}>/api/scan/{bp.id}</a>
        </dd>
        <dt>hashscan</dt>
        <dd>
          <a href={`https://hashscan.io/mainnet/account/${bp.id}`}>check it yourself →</a>
        </dd>
      </dl>
    </section>
  );
}
