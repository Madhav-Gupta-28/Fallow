/**
 * A Hedera id, as a link to the explorer.
 *
 * Every id on this site is a real thing on a public ledger, and until now
 * every one of them was inert text. A reader who wanted to check a payer, a
 * topic or the account in the exhibit had to select it, copy it and go find
 * an explorer — which is friction placed exactly where this project asks to
 * be checked rather than believed.
 *
 * Opened in a new tab deliberately: the point is to verify a figure and come
 * back to it, not to leave.
 */
const NETWORK = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";

export type Kind = "account" | "token" | "topic" | "contract" | "transaction";

export function Id({
  id,
  kind = "account",
  className = "lnk",
  style,
}: {
  readonly id: string;
  readonly kind?: Kind;
  readonly className?: string;
  readonly style?: React.CSSProperties;
}) {
  // An id that is not shard.realm.num is not addressable on the explorer, so
  // it is printed rather than linked to a page that will not exist.
  if (!/^\d{1,10}\.\d{1,10}\.\d{1,10}$/.test(id)) return <>{id}</>;
  return (
    <a
      className={className}
      style={style}
      href={`https://hashscan.io/${NETWORK}/${kind}/${id}`}
      target="_blank"
      rel="noopener noreferrer"
      title={`${id} on HashScan`}
    >
      {id}
    </a>
  );
}
