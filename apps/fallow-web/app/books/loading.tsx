/** What the reader sees while the topic is being replayed. */
export default function Loading() {
  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }} aria-busy="true">
      <p className="kicker">ITS OWN BOOKS · REPLAYING THE TOPIC</p>
      <div className="sk sk-fig" style={{ marginTop: "1.2rem" }} />
      <div className="sk sk-line" style={{ width: "24rem", maxWidth: "100%" }} />
      <div className="sk sk-line" style={{ width: "18rem", maxWidth: "100%" }} />
      <div className="sheet" style={{ marginTop: "1.8rem", padding: "1.4rem 1.5rem" }}>
        <div className="sk sk-line" style={{ width: "12rem" }} />
        <div className="sk sk-fig" />
        <div className="sk sk-line" style={{ width: "20rem", maxWidth: "100%" }} />
      </div>
      <p className="typed muted" style={{ fontSize: 14, marginTop: "1.4rem" }}>
        Replaying every message the agent has published, and checking the total against what
        the chain says it actually spent.
      </p>
    </main>
  );
}
