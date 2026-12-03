import { TINYBAR_PER_HBAR } from "@fallow/core";

/**
 * Pricing a call in HBAR, which x402 will not do for you.
 *
 * Measured against `@x402/hedera` 2.33.0, not inferred from its README:
 *
 * 1. `ExactHederaScheme.parsePrice("$0.01", "hedera:mainnet")` returns
 *    `{amount: "10000", asset: "0.0.456858"}` — **USDC**. The package's
 *    default asset for Hedera mainnet is USDC, so a Money-string price is a
 *    stablecoin price, silently.
 * 2. Configuring HBAR as the default asset does not fix it. The scheme throws
 *    `Default Hedera asset must be an HTS fungible token ID` for `0.0.0`,
 *    because `defaultMoneyConversion` rejects it explicitly.
 * 3. The only way to be paid in HBAR is to pass an `AssetAmount` —
 *    `{amount: "<tinybar>", asset: "0.0.0"}` — which `parsePrice` returns
 *    untouched after validating the asset.
 *
 * So the USD-to-tinybar conversion is Fallow's job, and it uses the same
 * `/network/exchangerate` reading that prices every finding. The architecture
 * said "$0.01-equivalent in HBAR, asset 0.0.0" and that is still what ships —
 * but it ships because of this function, not because x402 does it.
 */

/** HBAR's asset identifier in x402. Not a token: HBAR needs no association. */
export const HBAR_ASSET = "0.0.0";

export class UnpriceableCall extends Error {
  constructor(why: string) {
    super(`cannot price this call in HBAR: ${why}`);
    this.name = "UnpriceableCall";
  }
}

/**
 * Convert a price in whole US cents to tinybar at a given HBAR rate.
 *
 * Integer-first, like every other figure in this project: the only float step
 * is the rate itself, and the result is rounded UP so that a rounding error
 * can never leave Fallow paid less than it asked for. The caller's price is
 * cents rather than dollars because a float dollar price would make the
 * amount depend on binary rounding of the input as well as of the rate.
 */
export function tinybarForCents(cents: number, usdPerHbar: number): bigint {
  if (!Number.isInteger(cents) || cents <= 0) {
    throw new UnpriceableCall(`price must be a positive whole number of cents, got ${cents}`);
  }
  if (!Number.isFinite(usdPerHbar) || usdPerHbar <= 0) {
    throw new UnpriceableCall(`the HBAR rate must be positive and finite, got ${usdPerHbar}`);
  }
  // tinybar = (cents / 100) / usdPerHbar * 1e8, computed to round up.
  const tinybarPerCent = Number(TINYBAR_PER_HBAR) / (usdPerHbar * 100);
  const exact = cents * tinybarPerCent;
  if (!Number.isFinite(exact) || exact < 1) {
    throw new UnpriceableCall(`${cents} cents at $${usdPerHbar}/HBAR is less than one tinybar`);
  }
  // Number.MAX_SAFE_INTEGER is ~9.0e15 and total HBAR supply is 5e18 tinybar,
  // so refuse rather than silently lose precision on an absurd rate.
  if (exact > Number.MAX_SAFE_INTEGER) {
    throw new UnpriceableCall(`${cents} cents at $${usdPerHbar}/HBAR overflows safe integer arithmetic`);
  }
  return BigInt(Math.ceil(exact));
}

export type HbarPrice = {
  /** Tinybar, as the decimal string x402 wants. */
  readonly amount: string;
  readonly asset: typeof HBAR_ASSET;
  readonly extra: Readonly<Record<string, never>>;
};

/**
 * The price object to hand x402 for a call.
 *
 * Note that the amount moves with the HBAR rate, so two 402 responses minutes
 * apart can legitimately quote different tinybar for the same $0.01. HBAR rose
 * 8.5% during one evening of building this, so that is not a hypothetical.
 */
export function hbarPrice(cents: number, usdPerHbar: number): HbarPrice {
  return { amount: tinybarForCents(cents, usdPerHbar).toString(), asset: HBAR_ASSET, extra: {} };
}

/** What a price actually costs, for printing beside it. */
export function describePrice(p: HbarPrice, usdPerHbar: number): string {
  const hbar = Number(BigInt(p.amount)) / Number(TINYBAR_PER_HBAR);
  return `${p.amount} tinybar (${hbar.toFixed(8)} HBAR, $${(hbar * usdPerHbar).toFixed(6)} at $${usdPerHbar.toFixed(6)}/HBAR)`;
}
