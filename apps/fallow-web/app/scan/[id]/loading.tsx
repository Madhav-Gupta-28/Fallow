import { Reading } from "./Reading";

/**
 * What the reader sees while the ledger is being read.
 *
 * This streams: the shell is on screen in about 0.4 seconds while the survey
 * itself takes one to three, so the wait happens on a page that is visibly
 * working rather than on a blank one.
 *
 * It used to be four static grey boxes, because `.sk` set a background and a
 * border and no animation at all. Static grey on paper-coloured paper reads
 * as a page that has broken, which is the opposite of what a loading state is
 * for. The boxes are still here, below the fold of the useful part, and they
 * sweep now.
 */
export default function Loading() {
  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }} aria-busy="true">
      <Reading />

      <div className="sheet" style={{ marginTop: "1.8rem", padding: "1.4rem 1.5rem" }}>
        <div className="sk sk-line" style={{ width: "12rem" }} />
        <div className="sk sk-fig" />
        <div className="sk sk-line" style={{ width: "20rem", maxWidth: "100%" }} />
      </div>
    </main>
  );
}
