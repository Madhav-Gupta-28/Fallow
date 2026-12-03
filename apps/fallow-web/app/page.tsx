import { redirect } from "next/navigation";

const EXAMPLES: ReadonlyArray<readonly [string, string]> = [
  ["0.0.8428337", "17.1M HBAR staked to a node that no longer exists"],
  ["0.0.640701", "2.7 billion HBAR, not staked at all"],
  ["0.0.420", "staked to a node paying a fraction of the full rate"],
];

async function go(formData: FormData) {
  "use server";
  const raw = String(formData.get("id") ?? "").trim();
  redirect(`/scan/${encodeURIComponent(raw)}`);
}

export default function Home() {
  return (
    <main>
      <h1 className="lede">
        Some of the HBAR on this ledger is deployed, and earning nothing at all.
      </h1>
      <p className="sub">
        Paste any Hedera account, token, contract or topic. Fallow reads the public mirror
        node and tells you what that id is losing per year, in dollars, with the field it
        read to decide. No wallet. No connection. Nothing to sign.
      </p>

      <form className="ask" action={go}>
        <input
          name="id"
          defaultValue="0.0.8428337"
          placeholder="0.0.8428337"
          spellCheck={false}
          autoComplete="off"
          aria-label="Hedera id"
        />
        <button type="submit">Scan</button>
      </form>

      <p className="egs">
        Try:{" "}
        {EXAMPLES.map(([id, why], i) => (
          <span key={id}>
            {i > 0 ? " · " : ""}
            <a href={`/scan/${id}`} title={why}>
              {id}
            </a>
          </span>
        ))}
      </p>

      <div className="note">
        <b>Why this is not on your wallet&apos;s screen.</b> A wallet shows you a staking
        election and calls it staked. It does not check whether the node you elected is
        still in Hedera&apos;s address book, whether it pays the full reward rate, or whether
        the rewards you already earned are about to pass the 365-period mark and vanish.
        Those are three different ways to hold HBAR that looks productive and is not.
      </div>
    </main>
  );
}
