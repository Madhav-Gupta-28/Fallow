import {
  HTTPFacilitatorClient, x402HTTPResourceServer, x402ResourceServer,
  type HTTPAdapter, type HTTPRequestContext, type RoutesConfig,
} from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import {
  HEDERA_MAINNET_USDC, HEDERA_TESTNET_USDC, HEDERA_USDC_DECIMALS,
} from "@x402/hedera";
import { HBAR_ASSET } from "./price.ts";

/**
 * The paid scan, as an x402 resource server.
 *
 * Three decisions are load-bearing here, each verified against the installed
 * package rather than a blog post:
 *
 * **The price is an explicit tinybar `AssetAmount`.** Handing `"$0.01"` to
 * `ExactHederaScheme` returns USDC, and configuring HBAR as the default asset
 * throws. `{amount, asset: "0.0.0"}` is the only route to being paid in HBAR.
 *
 * **The facilitator is Blocky402.** `x402.org/facilitator` is testnet-only,
 * which is the mechanical reason every competitor measured in §3.14 is on
 * testnet. Blocky402 answers for `hedera:mainnet` and is itself the fee payer,
 * which `enhancePaymentRequirements` merges in without being asked.
 *
 * **Settlement happens before the work.** Because this uses the low-level
 * `processHTTPRequest` / `processSettlement` pair rather than a framework
 * middleware, the caller decides the order — and settling first means a
 * replayed payment cannot buy a second scan, with no database to keep a
 * replay table in. That is the `upfront` flow's property, obtained by calling
 * in the right order.
 */

export const FACILITATORS = {
  mainnet: "https://api.blocky402.com",
  testnet: "https://api.testnet.blocky402.com",
} as const;

export type PaidScanOptions = {
  /** The account Fallow is paid into. A plain `0.0.N`, never an alias. */
  readonly payTo: string;
  readonly network: "hedera:mainnet" | "hedera:testnet";
  /** The price, in tinybar, as a decimal string. */
  readonly priceTinybar: string;
  /** The same price in USDC's smallest unit. $0.01 at 6 decimals is 10000. */
  readonly priceUsdcUnits?: string;
  readonly facilitatorUrl?: string;
  /** The route pattern this server protects. */
  readonly routePattern?: string;
  /** Offer USDC alongside HBAR. On by default; see the note below. */
  readonly acceptUsdc?: boolean;
};

/** USDC on Hedera, from the payment package rather than from a constant here. */
export const USDC = {
  "hedera:mainnet": { asset: HEDERA_MAINNET_USDC, decimals: HEDERA_USDC_DECIMALS },
  "hedera:testnet": { asset: HEDERA_TESTNET_USDC, decimals: HEDERA_USDC_DECIMALS },
} as const;

export const DEFAULT_ROUTE = "GET /api/v1/scan/*";

/**
 * Build the resource server for the paid scan.
 *
 * `payTo` is validated here rather than trusted: the facilitator's default
 * alias policy refuses a `payTo` that is not a plain entity id, and a quote
 * built with a bad one fails at verification with a message that looks like
 * somebody else's bug.
 */
export function buildPaidScanServer(opts: PaidScanOptions): x402HTTPResourceServer {
  if (!/^\d+\.\d+\.\d+$/.test(opts.payTo)) {
    throw new Error(
      `payTo must be a plain Hedera account id, got ${JSON.stringify(opts.payTo)}; ` +
      "the facilitator's default alias policy refuses anything else",
    );
  }
  if (!/^\d+$/.test(opts.priceTinybar) || opts.priceTinybar === "0") {
    throw new Error(`priceTinybar must be a positive integer string, got ${JSON.stringify(opts.priceTinybar)}`);
  }

  const url = opts.facilitatorUrl
    ?? (opts.network === "hedera:mainnet" ? FACILITATORS.mainnet : FACILITATORS.testnet);

  const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url }));
  resourceServer.register("hedera:*", new ExactHederaScheme());

  // HBAR first, because it needs no token association and cannot carry a
  // transfer fee. USDC second, because the x402 CLIENT's default
  // `spendControls` REJECTS anything that is not a "default asset", and the
  // default asset on Hedera is USDC — so a buyer running stock configuration
  // cannot pay in HBAR at all. It fails with *"All payment requirements were
  // rejected by spendControls"*, which reads like our bug and would land on
  // the single most important request this project ever serves. Offering both
  // means a default buyer pays without changing anything.
  //
  // USDC is safe on the axis Fallow cares about: it carries no custom fees and
  // its `fee_schedule_key` is null, so it cannot gain them. Its `freeze_key`
  // IS set, which Fallow's own token catalogue flags as `can-freeze` — worth
  // saying out loud rather than discovering in the books.
  const accepts = [
    {
      scheme: "exact",
      network: opts.network,
      payTo: opts.payTo,
      // An AssetAmount, not a Money string. See the note above.
      price: { amount: opts.priceTinybar, asset: HBAR_ASSET, extra: {} },
      maxTimeoutSeconds: 120,
    },
  ];
  if (opts.acceptUsdc !== false) {
    accepts.push({
      scheme: "exact",
      network: opts.network,
      payTo: opts.payTo,
      price: {
        amount: opts.priceUsdcUnits ?? "10000",
        asset: USDC[opts.network].asset,
        extra: {},
      },
      maxTimeoutSeconds: 120,
    });
  }

  const routes: RoutesConfig = {
    [opts.routePattern ?? DEFAULT_ROUTE]: {
      accepts,
      description:
        "What a Hedera id is losing, in dollars a year, with the mirror-node field behind every figure " +
        "and the unsigned transaction that fixes it.",
      mimeType: "application/json",
      serviceName: "Fallow",
    },
  };

  return new x402HTTPResourceServer(resourceServer, routes);
}

/**
 * Adapt a web `Request` to the adapter x402 expects.
 *
 * `getBody` is deliberately absent: the paid scan is a GET and reads nothing
 * from a body, so there is nothing for a caller to smuggle in.
 */
export function adapterFor(req: Request): HTTPAdapter {
  const url = new URL(req.url);
  return {
    getHeader: (name: string) => req.headers.get(name) ?? undefined,
    getMethod: () => req.method,
    getPath: () => url.pathname,
    getUrl: () => req.url,
    getAcceptHeader: () => req.headers.get("accept") ?? "",
    getUserAgent: () => req.headers.get("user-agent") ?? "",
    getQueryParams: () => Object.fromEntries(url.searchParams.entries()),
    getQueryParam: (name: string) => url.searchParams.get(name) ?? undefined,
  };
}

/**
 * The request context.
 *
 * `paymentHeader` is deliberately NOT set. The library reads the payment off
 * the adapter itself, and it accepts both `PAYMENT-SIGNATURE` (v2) and
 * `X-PAYMENT` (v1). An earlier version of this passed only `x-payment`, which
 * would have made every v2 payment look unpaid — the header name is the
 * library's business, not ours.
 */
export function contextFor(req: Request, routePattern = DEFAULT_ROUTE): HTTPRequestContext {
  const url = new URL(req.url);
  return {
    adapter: adapterFor(req),
    path: url.pathname,
    method: req.method,
    routePattern,
  };
}
