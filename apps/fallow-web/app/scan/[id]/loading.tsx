/**
 * What the reader sees while the chain is being read.
 *
 * A scan is nine to thirteen mirror-node requests and takes one to three
 * seconds, most of it the mirror node's own latency rather than anything this
 * server does. Without this file the browser shows the previous page, or
 * nothing, for that whole time, which is the lag people actually complain
 * about — not the seconds, but the absence of any sign that something is
 * happening.
 *
 * Next renders this instantly and swaps in the real page when the scan
 * resolves. The shape matches the report, so nothing jumps when it arrives.
 */
export default function Loading() {
  return (
    <main className="wrap" style={{ paddingBlock: "2.25rem 1rem" }} aria-busy="true">
      <div className="headline">
        <p className="k">reading the chain</p>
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
        Asking Hedera&apos;s mirror node what this id is, what the network pays, and what the
        account has elected. No key, no wallet, no signature — all of it is GET.
      </p>
    </main>
  );
}
