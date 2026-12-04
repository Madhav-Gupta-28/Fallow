/**
 * The twenty-six questions, in one place.
 *
 * Both the catalogue page and the survey page need to know what Fallow asks
 * and which of those apply to the thing being surveyed. Keeping two copies of
 * that is how a page ends up claiming twenty-six and listing twenty-four.
 *
 * `applies` is the entity kinds a question can be asked of. A token's own
 * questions are asked of every token an account holds, which is why they are
 * marked for both.
 */
export type Kind = "account" | "token" | "contract" | "topic";

export type Check = {
  readonly id: string;
  readonly asks: string;
  readonly why: string;
  readonly applies: readonly Kind[];
};

export type Group = {
  readonly of: string;
  readonly head: string;
  readonly rows: readonly Check[];
};

const A: readonly Kind[] = ["account", "contract"];
const T: readonly Kind[] = ["token", "account"];

export const GROUPS: readonly Group[] = [
  {
    of: "AN ACCOUNT",
    head: "Your stake has quietly stopped paying",
    rows: [
      { id: "dead-node-zero", asks: "Is your node gone?", why: "it left the address book and you earn nothing", applies: A },
      { id: "dead-node-unknown", asks: "Is your node even listed?", why: "an id the network does not publish", applies: A },
      { id: "diluted-node", asks: "Is your node full?", why: "past its cap it pays a fraction of the rate", applies: A },
      { id: "unstaked", asks: "Are you staked at all?", why: "idle HBAR earns nothing, silently", applies: A },
      { id: "declining-rewards", asks: "Did you decline rewards?", why: "a flag that is easy to set and never shown again", applies: A },
      { id: "pending-will-lapse", asks: "Will your rewards expire?", why: "Hedera keeps 365 periods, then they are gone", applies: A },
    ],
  },
  {
    of: "AN ACCOUNT",
    head: "Someone else can move what you hold",
    rows: [
      { id: "crypto-allowance-open", asks: "Who can spend your HBAR?", why: "an allowance outlives the thing it was for", applies: A },
      { id: "token-allowance-open", asks: "Who can spend your tokens?", why: "same, per token, and nothing expires it", applies: A },
      { id: "nft-approved-for-all", asks: "Who can take every NFT?", why: "approved-for-all covers the ones you buy later", applies: A },
      { id: "holds-freezable-token", asks: "Can a token you hold be frozen?", why: "the issuer kept that key", applies: A },
      { id: "holds-taxed-token", asks: "Does a token you hold take a cut?", why: "you pay it on every send", applies: A },
    ],
  },
  {
    of: "A TOKEN",
    head: "What a token can do to whoever holds it",
    rows: [
      { id: "can-freeze", asks: "Can the issuer freeze it?", why: "your balance stops moving on their word", applies: T },
      { id: "can-pause", asks: "Can the issuer halt it?", why: "all transfers, everyone, at once", applies: T },
      { id: "supply-unbounded", asks: "Can more be minted?", why: "no cap means your share can be diluted", applies: T },
      { id: "token-reconfigurable", asks: "Can its rules change?", why: "an admin key rewrites the terms later", applies: T },
      { id: "transfer-tax-pct", asks: "Does it take a percentage?", why: "every transfer, taken off the top", applies: T },
      { id: "transfer-tax-flat", asks: "Does it take a flat fee?", why: "the smaller your send, the worse it is", applies: T },
      { id: "tax-is-raisable", asks: "Can that fee be raised?", why: "a fee key means today's rate is not a promise", applies: T },
      { id: "royalty", asks: "Does a sale pay a royalty?", why: "a cut of every secondary sale", applies: T },
      { id: "royalty-is-raisable", asks: "Can the royalty be raised?", why: "same key, same problem", applies: T },
      { id: "royalty-no-fallback", asks: "Can the royalty be dodged?", why: "a zero-price transfer pays nothing", applies: T },
      { id: "collection-reconfigurable", asks: "Can the collection change?", why: "an admin key over the whole set", applies: T },
    ],
  },
  {
    of: "A CONTRACT",
    head: "What a contract still allows",
    rows: [
      { id: "contract-mutable-admin", asks: "Can it still be changed?", why: "an admin key means the code is not final", applies: ["contract"] },
      { id: "contract-is-also-account", asks: "Does it hold HBAR?", why: "a contract is an account, with a balance", applies: ["contract"] },
    ],
  },
  {
    of: "A TOPIC",
    head: "What a topic costs and who controls it",
    rows: [
      { id: "topic-admin-key", asks: "Can the topic be changed?", why: "its rules are not fixed", applies: ["topic"] },
      { id: "topic-has-fees", asks: "Does submitting cost extra?", why: "above the base network fee", applies: ["topic"] },
    ],
  },
];

export const ALL: readonly Check[] = GROUPS.flatMap((g) => g.rows);
export const TOTAL = ALL.length;

/** The questions that can be asked of this kind of id. */
export function asked(kind: string, holdsTokens: boolean): readonly Check[] {
  return ALL.filter((c) => {
    if (!c.applies.includes(kind as Kind)) return false;
    // A token's own questions reach an account only through tokens it holds.
    if (kind === "account" && c.applies.includes("token") && !holdsTokens) return false;
    return true;
  });
}
