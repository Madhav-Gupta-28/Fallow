import { NextResponse, type NextRequest } from "next/server";

/**
 * Send every visitor to the one hostname this application admits to.
 *
 * Two independent Hedera wallets call this deployment a malicious dApp, and
 * the cause is the hostname rather than anything on the page: a brand word on
 * free hosting is the exact pattern those blocklists are built around.
 * MetaMask's own list carries 120 vercel.app hosts containing "uniswap" and
 * 59 containing "metamask".
 *
 * Renaming was not enough on its own, and the reason is worth writing down.
 * WalletConnect keeps its pairings in IndexedDB, which is scoped to the
 * ORIGIN. A visitor still on the old host reuses a pairing created before the
 * rename, and the wallet shows the metadata recorded at pairing time — so the
 * old name kept appearing in the dialog however correct the new code was.
 * A different hostname is a different origin with no stale pairings, and the
 * only reliable way to be on it is to not be reachable anywhere else.
 *
 * `308` rather than `307`: the move is permanent, it should be cached, and
 * the method must be preserved so a POST to an API route is not quietly
 * turned into a GET.
 *
 * Deliberately not a redirect to a domain we do not own yet. When Fallow has
 * one, this constant changes and nothing else does.
 */
const CANONICAL = "fallow-scan.vercel.app";

/** Hosts that must never be the origin a wallet records. */
const RENAMED = new Set([
  "fallow-hedera.vercel.app",
  "fallow-bice.vercel.app",
  "fallow-madhavgupta28s-projects.vercel.app",
]);

export function middleware(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  if (!RENAMED.has(host)) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.host = CANONICAL;
  url.protocol = "https:";
  url.port = "";
  return NextResponse.redirect(url, 308);
}

export const config = {
  // Everything except Next's own assets. A redirect on a chunk URL would
  // cost a round trip on every file for no benefit, since what matters is
  // the origin the document was served from.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
