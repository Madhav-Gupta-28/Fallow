import { NextResponse, type NextRequest } from "next/server";

/**
 * Send every visitor to the one hostname this application admits to.
 *
 * Two independent Hedera wallets call this deployment a malicious dApp, and
 * the cause is not the name. Both read Blockaid, and asking Blockaid directly
 * through MetaMask's dApp-scanning endpoint returns DRAINER / CRITICAL for
 * every `*.vercel.app` host tried — this one, each alias of it, a competitor's
 * deployment, Vercel's own `ai-sdk.vercel.app`, and a random subdomain
 * invented for the test that has never existed. The bare `vercel.app` apex
 * comes back clean, so the block is a wildcard over the subdomains rather
 * than a judgement about any of them. No rename reaches it; only a hostname
 * outside `*.vercel.app` does, or a false-positive review at report.blockaid.io.
 *
 * So what this constant decides is only which name Fallow is seen under, and
 * `fallow-hedera` says what the thing is for where `fallow-scan` reads like a
 * utility. It still has to be the ONLY reachable name, for a reason that cost
 * a deployment to learn: WalletConnect keeps its pairings in IndexedDB, which
 * is scoped to the ORIGIN. A visitor still on the old host reuses a pairing
 * made before the change, and the wallet shows the metadata recorded at
 * pairing time — so the old name kept appearing in the dialog however correct
 * the new code was. A different hostname is a different origin with no stale
 * pairings, and the only way to be on it is to be reachable nowhere else.
 *
 * `308` rather than `307`: the move is permanent, it should be cached, and
 * the method must be preserved so a POST to an API route is not quietly
 * turned into a GET.
 *
 * Deliberately not a redirect to a domain we do not own yet. When Fallow has
 * one, this constant changes and nothing else does.
 */
const CANONICAL = "fallow-hedera.vercel.app";

/** Hosts that must never be the origin a wallet records. */
const RENAMED = new Set([
  "fallow-scan.vercel.app",
  "fallow-bice.vercel.app",
  "fallow-idle.vercel.app",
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
