import { x402Client } from "@x402/core/client";
import { createClientHederaSigner } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { PrivateKey } from "@hiero-ledger/sdk";

/**
 * A paying client, for proving the paid route works end to end.
 *
 * This is what another agent would run. It is in the repository because the
 * claim "an agent can pay for this" is worth nothing until something has, and
 * a judge should be able to be the payer rather than take our word for it.
 *
 * It holds a key, so it lives behind its own entry point and nothing in the
 * scan path imports it.
 */

export type BuyerOptions = {
  readonly accountId: string;
  readonly privateKey: string;
  readonly network: "hedera:mainnet" | "hedera:testnet";
};

export function buildBuyer(opts: BuyerOptions): x402Client {
  const key = parseKey(opts.privateKey);
  const signer = createClientHederaSigner(opts.accountId, key, { network: opts.network });
  return new x402Client().register("hedera:*", new ExactHederaScheme(signer));
}

function parseKey(raw: string): PrivateKey {
  const s = raw.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]+$/.test(s)) throw new Error("the buyer's key must be hex-encoded");
  if (s.toLowerCase().startsWith("302")) return PrivateKey.fromStringDer(s);
  if (s.length !== 64) throw new Error(`a raw key is 64 hex characters, got ${s.length}`);
  try {
    return PrivateKey.fromStringECDSA(s);
  } catch {
    return PrivateKey.fromStringED25519(s);
  }
}
