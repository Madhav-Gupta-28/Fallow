import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "What it checks — Fallow",
  description: "The twenty-six questions Fallow asks of a Hedera id, and why each one costs money.",
};

/**
 * The whole catalogue, in one table.
 *
 * The site claimed "staking is six of the twenty-six" and then never said
 * what the other twenty were. A number nobody can check is a boast; the list
 * is the only version of that sentence worth printing.
 *
 * Grouped by what it costs the reader rather than by which endpoint it came
 * from, because nobody opens this wondering which mirror route was called.
 */

type Check = { readonly id: string; readonly asks: string; readonly why: string };
type Group = { readonly of: string; readonly head: string; readonly rows: readonly Check[] };

const GROUPS: readonly Group[] = [
  {
    of: "AN ACCOUNT",
    head: "Your stake has quietly stopped paying",
    rows: [
      { id: "dead-node-zero", asks: "Is your node gone?", why: "it left the address book and you earn nothing" },
      { id: "dead-node-unknown", asks: "Is your node even listed?", why: "an id the network does not publish" },
      { id: "diluted-node", asks: "Is your node full?", why: "past its cap it pays a fraction of the rate" },
      { id: "unstaked", asks: "Are you staked at all?", why: "idle HBAR earns nothing, silently" },
      { id: "declining-rewards", asks: "Did you decline rewards?", why: "a flag that is easy to set and never shown again" },
      { id: "pending-will-lapse", asks: "Will your rewards expire?", why: "Hedera keeps 365 periods, then they are gone" },
    ],
  },
  {
    of: "AN ACCOUNT",
    head: "Someone else can move what you hold",
    rows: [
      { id: "crypto-allowance-open", asks: "Who can spend your HBAR?", why: "an allowance outlives the thing it was for" },
      { id: "token-allowance-open", asks: "Who can spend your tokens?", why: "same, per token, and nothing expires it" },
      { id: "nft-approved-for-all", asks: "Who can take every NFT?", why: "approved-for-all covers the ones you buy later" },
      { id: "holds-freezable-token", asks: "Can a token you hold be frozen?", why: "the issuer kept that key" },
      { id: "holds-taxed-token", asks: "Does a token you hold take a cut?", why: "you pay it on every send" },
    ],
  },
  {
    of: "A TOKEN",
    head: "What a token can do to whoever holds it",
    rows: [
      { id: "can-freeze", asks: "Can the issuer freeze it?", why: "your balance stops moving on their word" },
      { id: "can-pause", asks: "Can the issuer halt it?", why: "all transfers, everyone, at once" },
      { id: "supply-unbounded", asks: "Can more be minted?", why: "no cap means your share can be diluted" },
      { id: "token-reconfigurable", asks: "Can its rules change?", why: "an admin key rewrites the terms later" },
      { id: "transfer-tax-pct", asks: "Does it take a percentage?", why: "every transfer, taken off the top" },
      { id: "transfer-tax-flat", asks: "Does it take a flat fee?", why: "the smaller your send, the worse it is" },
      { id: "tax-is-raisable", asks: "Can that fee be raised?", why: "a fee key means today's rate is not a promise" },
      { id: "royalty", asks: "Does a sale pay a royalty?", why: "a cut of every secondary sale" },
      { id: "royalty-is-raisable", asks: "Can the royalty be raised?", why: "same key, same problem" },
      { id: "royalty-no-fallback", asks: "Can the royalty be dodged?", why: "a zero-price transfer pays nothing" },
      { id: "collection-reconfigurable", asks: "Can the collection change?", why: "an admin key over the whole set" },
    ],
  },
  {
    of: "A CONTRACT",
    head: "What a contract still allows",
    rows: [
      { id: "contract-mutable-admin", asks: "Can it still be changed?", why: "an admin key means the code is not final" },
      { id: "contract-is-also-account", asks: "Does it hold HBAR?", why: "a contract is an account, with a balance" },
    ],
  },
  {
    of: "A TOPIC",
    head: "What a topic costs and who controls it",
    rows: [
      { id: "topic-admin-key", asks: "Can the topic be changed?", why: "its rules are not fixed" },
      { id: "topic-has-fees", asks: "Does submitting cost extra?", why: "above the base network fee" },
    ],
  },
];

const TOTAL = GROUPS.reduce((n, g) => n + g.rows.length, 0);

export default function Checks() {
  return (
    <main className="doc" style={{ paddingTop: "2.6rem" }}>
      <p className="kicker">THE CATALOGUE</p>
      <h1 style={{ marginTop: "0.8rem", maxWidth: "15ch" }}>
        All <span className="hl">{TOTAL} questions</span>, in full.
      </h1>
      <p className="lede lede-wide" style={{ marginTop: "1.3rem" }}>
        Every one is a free read of a public field. Paste an id and only the ones that apply
        to it are asked.
      </p>

      {GROUPS.map((g) => (
        <section className="section" key={g.head}>
          <p className="kicker">{g.of} · {g.rows.length} OF {TOTAL}</p>
          <h2 style={{ marginTop: "0.6rem" }}>{g.head}</h2>
          <div className="table-wrap" style={{ marginTop: "1rem" }}>
            <table className="ledger">
              <thead>
                <tr><th>It asks</th><th>Because</th></tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.asks}</td>
                    <td className="muted">{r.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section className="section">
        <div className="double-rule" style={{ marginBottom: "1.2rem" }} />
        <p>
          <a className="btn btn-ink" href="/">Survey an id →</a>
        </p>
      </section>
    </main>
  );
}
