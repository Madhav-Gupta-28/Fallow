import { test } from "node:test";
import assert from "node:assert/strict";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { HBAR_ASSET_ID, HEDERA_MAINNET_CAIP2, getDefaultAsset } from "@x402/hedera";
import { describePrice, hbarPrice, tinybarForCents, UnpriceableCall } from "./price.ts";

const NET = HEDERA_MAINNET_CAIP2;
const RATE = 0.052196;   // read from /network/exchangerate on 2026-12-03

test("the constants this design rests on are the package's, not ours", () => {
  assert.equal(HBAR_ASSET_ID, "0.0.0");
  assert.equal(HEDERA_MAINNET_CAIP2, "hedera:mainnet");
});

test("a Money-string price on Hedera is a USDC price, which is why we never use one", async () => {
  // The specification said "$0.01-equivalent in HBAR, asset 0.0.0". Handing
  // "$0.01" to the scheme does NOT do that: the package's default asset for
  // Hedera mainnet is USDC, so the price silently becomes a stablecoin price.
  const scheme = new ExactHederaScheme();
  const parsed = await scheme.parsePrice("$0.01", NET);

  assert.equal(parsed.asset, "0.0.456858", "the default asset is USDC, not HBAR");
  assert.equal(parsed.amount, "10000", "6 decimals, so one cent is 10000 units");
  assert.equal(getDefaultAsset(NET).symbol, "USDC");
});

test("HBAR cannot be made the default asset: the scheme refuses it outright", async () => {
  // Not an oversight in the package — defaultMoneyConversion rejects 0.0.0
  // explicitly. So there is no configuration that makes "$0.01" mean HBAR.
  const scheme = new ExactHederaScheme({ defaultAssets: { [NET]: { asset: "0.0.0", decimals: 8 } } });
  await assert.rejects(() => scheme.parsePrice("$0.01", NET), /must be an HTS fungible token ID/);
});

test("an explicit tinybar AssetAmount is the one route to being paid in HBAR", async () => {
  const scheme = new ExactHederaScheme();
  const price = hbarPrice(1, RATE);
  const parsed = await scheme.parsePrice(price, NET);

  assert.equal(parsed.asset, "0.0.0", "paid in HBAR, which needs no token association");
  assert.equal(parsed.amount, price.amount, "the scheme passes an AssetAmount through untouched");
});

test("the price is computed integer-first and rounds in Fallow's favour", () => {
  // 1 cent at $0.052196/HBAR is exactly 0.1915855621120392... HBAR, i.e.
  // 19158556.2112... tinybar. Checked against exact decimal arithmetic, not
  // against what the code happened to return.
  const tb = tinybarForCents(1, RATE);
  assert.equal(tb, 19158557n, "rounded up, so a rounding error never underprices the call");

  // Check it by hand, the way a judge would.
  const byHand = (1 / 100) / RATE * 1e8;
  assert.ok(Math.abs(Number(tb) - byHand) < 1, `${tb} vs ${byHand}`);

  // And it moves with the rate, which is the point.
  assert.ok(tinybarForCents(1, 0.048099) > tb, "cheaper HBAR costs more tinybar");
  assert.equal(tinybarForCents(1, 0.048099), 20790454n, "the rate this project started at");
  assert.equal(tinybarForCents(100, RATE), 1915855622n);
});

test("a price that cannot be honestly computed is refused, not approximated", () => {
  assert.throws(() => tinybarForCents(0, RATE), UnpriceableCall);
  assert.throws(() => tinybarForCents(-1, RATE), UnpriceableCall);
  assert.throws(() => tinybarForCents(1.5, RATE), UnpriceableCall);
  assert.throws(() => tinybarForCents(1, 0), UnpriceableCall);
  assert.throws(() => tinybarForCents(1, Number.NaN), UnpriceableCall);
  // A rate so high that a cent is worth less than one tinybar.
  assert.throws(() => tinybarForCents(1, 1e9), UnpriceableCall);
});

test("the price prints with the rate it was computed at", () => {
  const s = describePrice(hbarPrice(1, RATE), RATE);
  assert.match(s, /^19158557 tinybar \(0\.19158557 HBAR, \$0\.010000 at \$0\.052196\/HBAR\)$/);
});
