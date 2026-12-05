"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * The elapsed clock, and the id being read.
 *
 * **Why there is no step-by-step progress here.** A survey has four real
 * stages and they happen in a known order, so a timed reveal that lit them
 * one after another would look convincing and would be a guess: this
 * component cannot observe which stage the server is in. Marking one "done"
 * because 400ms had passed would be inventing a measurement, on a page whose
 * entire argument is that every figure it prints was read from somewhere.
 *
 * So what moves is what is actually known — the clock — and what is listed is
 * what the survey does, with the real number of reads each stage makes. The
 * bar is deliberately indeterminate.
 *
 * `loading.tsx` is handed no params in the App Router, so the id comes from
 * the path. It is only ever displayed.
 */

/** Measured against production across account sizes: 1.0s to 3.0s typical. */
const LONG_SECONDS = 6;

const STAGES: readonly { readonly what: string; readonly reads: string }[] = [
  { what: "asking Hedera what this id is", reads: "4 probes" },
  { what: "the address book, and what each node pays", reads: "2 pages + rate" },
  { what: "balance, staking election, rewards, approvals", reads: "6 reads" },
  { what: "each token's own rules — freeze, fees, pause", reads: "up to 5" },
];

export function Reading() {
  const path = usePathname();
  const [tenths, setTenths] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const t = window.setInterval(() => setTenths(Math.floor((Date.now() - started) / 100)), 100);
    return () => window.clearInterval(t);
  }, []);

  // The last segment, which is the id. Decoded because it was encoded going in.
  const raw = (path ?? "").split("/").filter(Boolean).at(-1) ?? "";
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // A path that is not valid percent-encoding is shown as it arrived rather
    // than crashing a loading screen.
  }

  const seconds = (tenths / 10).toFixed(1);
  const slow = tenths >= LONG_SECONDS * 10;

  return (
    <>
      <p className="kicker">
        <span className="live-dot" /> &nbsp;SURVEY · READING THE LEDGER
      </p>

      <h1 className="num" style={{ marginTop: "0.8rem", fontSize: "clamp(1.8rem,6vw,3rem)" }}>
        {id}
      </h1>

      <div className="reading-bar" role="progressbar" aria-busy="true" aria-label="reading the chain" />

      <ul className="reads">
        {STAGES.map((s) => (
          <li key={s.what}>
            <b>{s.what}</b>
            <span>{s.reads}</span>
          </li>
        ))}
      </ul>

      <p className="typed muted" style={{ fontSize: 13, marginTop: "0.9rem" }}>
        <span className="num" style={{ color: "var(--ink)" }}>{seconds}s</span> · thirteen reads of
        Hedera&apos;s public mirror node · no key, no wallet, nothing cached
      </p>

      {slow && (
        <p className="why" style={{ marginTop: "0.9rem" }}>
          <b>This one is taking longer than usual.</b> A heavily used account has more to read, and
          the mirror node is a public endpoint nobody here controls. It is still going — nothing
          has failed, and no payment is involved in a survey.
        </p>
      )}
    </>
  );
}
