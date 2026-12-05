import { MAINNET_MIRROR } from "@fallow/mirror";

export const dynamic = "force-dynamic";

/**
 * The Hedera account id behind an EVM address.
 *
 * An injected wallet knows itself only as `0x…`. Hedera knows the same holder
 * as `0.0.N`, and that id is what a watch is written against, what the
 * register lists, and what a scan reads. Without this lookup the page would
 * have to ask somebody to sign a payment for an account it could not name,
 * which is precisely the shape of the bug being fixed: the buyer should see
 * which account their money is about to buy a watch on, before they sign,
 * rather than find out afterwards.
 *
 * It is read from the mirror node rather than derived. The long-zero form of
 * an id is only the EVM address of an account that has no alias; an account
 * with an ECDSA key has one, and computing instead of asking is a known way
 * to name the wrong account.
 */

const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;

const json = (b: unknown, status = 200) =>
  Response.json(b, { status, headers: { "cache-control": "no-store" } });

const EVM = /^0x[0-9a-fA-F]{40}$/;

export async function GET(req: Request) {
  const address = (new URL(req.url).searchParams.get("address") ?? "").trim();
  if (!EVM.test(address)) {
    return json(
      { error: "bad-address", message: `${JSON.stringify(address)} is not a 20-byte EVM address` },
      400,
    );
  }

  try {
    const r = await fetch(`${MIRROR}/accounts/${address}?limit=1`, { cache: "no-store" });
    if (r.status === 404) {
      return json(
        {
          error: "no-account",
          message:
            "Hedera has no account for that address yet. An address that has never received " +
            "anything on Hedera has no id, and a watch is written against an id.",
        },
        404,
      );
    }
    if (!r.ok) return json({ error: "upstream", message: `the mirror node answered ${r.status}` }, 502);

    const body = (await r.json()) as { account?: string; evm_address?: string };
    if (!body.account) {
      return json({ error: "no-account", message: "the mirror node named no account id" }, 404);
    }
    return json({ account: body.account, evmAddress: body.evm_address ?? address.toLowerCase() });
  } catch (err) {
    return json({ error: "upstream", message: err instanceof Error ? err.message : String(err) }, 502);
  }
}
