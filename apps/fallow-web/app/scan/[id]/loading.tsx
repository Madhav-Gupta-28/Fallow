/** What the reader sees while the ledger is being read. */
export default function Loading() {
  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }} aria-busy="true">
      <p className="kicker">SURVEY · READING THE LEDGER</p>
      <div className="sk sk-fig" style={{ marginTop: "1.2rem" }} />
      <div className="sk sk-line" style={{ width: "24rem", maxWidth: "100%" }} />
      <div className="sk sk-line" style={{ width: "18rem", maxWidth: "100%" }} />
      <div className="sheet" style={{ marginTop: "1.8rem", padding: "1.4rem 1.5rem" }}>
        <div className="sk sk-line" style={{ width: "12rem" }} />
        <div className="sk sk-fig" />
        <div className="sk sk-line" style={{ width: "20rem", maxWidth: "100%" }} />
      </div>
      <p className="typed muted" style={{ fontSize: 14, marginTop: "1.4rem" }}>
        Asking Hedera what this id is, what the network pays, and what the account has elected.
        No key, no wallet, no signature — all of it is a read.
      </p>
    </main>
  );
}
