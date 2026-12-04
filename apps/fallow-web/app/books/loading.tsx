/**
 * What the reader sees while the chain is being read.
 *
 * The books are recomputed from the topic on every load, which means paging
 * through every message the agent has ever published. Without this file the
 * browser sits on the previous page for the whole of it.
 *
 * Next renders this instantly and swaps in the real page when the reduction
 * finishes. The shape matches the books, so nothing jumps when it arrives.
 */
export default function Loading() {
  return (
    <main className="wrap" style={{ paddingBlock: "2.25rem 1rem" }} aria-busy="true">
      <div className="headline">
        <p className="k">reducing the topic</p>
        <div className="sk sk-fig" />
        <div className="sk sk-line" style={{ width: "19rem" }} />
        <div className="sk sk-line" style={{ width: "26rem" }} />
      </div>
      {[0, 1].map((i) => (
        <div className="card" key={i} style={{ marginBottom: "0.9rem" }}>
          <div className="sk sk-line" style={{ width: "60%", height: "1.05rem" }} />
          <div className="sk sk-line" style={{ width: "100%" }} />
          <div className="sk sk-line" style={{ width: "86%" }} />
        </div>
      ))}
      <p className="wstate" style={{ marginTop: "1.25rem" }}>
        Replaying every message Fallow has published to its Hedera Consensus Service topic
        and adding them up. The figures are a reduction over the chain, not a document.
      </p>
    </main>
  );
}
