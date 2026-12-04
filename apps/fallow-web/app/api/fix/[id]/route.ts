import { MAINNET_MIRROR, MirrorClient, TESTNET_MIRROR } from "@fallow/mirror";
import { isCosted, submitNodeAccounts, type Finding } from "@fallow/core";
import { encodeFor } from "@fallow/tx";
import { runScan, ScanFailed } from "@/lib/scan";

export const dynamic = "force-dynamic";

/**
 * The transaction that fixes a finding, unsigned.
 *
 * **Free, deliberately.** The paid endpoint sells the finding to an agent; the
 * fix is the point of telling a human in the first place, and charging for it
 * on a product whose whole thesis is "nobody tells these holders" would be
 * perverse.
 *
 * What comes back is a base64 `TransactionList` — the exact shape a Hedera
 * wallet expects for `hedera_signAndExecuteTransaction` under HIP-820 — so the
 * browser never needs the Hedera SDK. That matters beyond tidiness: the
 * wallet-connect library peer-pins `@hiero-ledger/sdk` 2.79.0 while
 * `@x402/hedera` pins 2.90.1 exactly, and they cannot share one resolution. By
 * building the bytes on the server and letting the wallet sign them, the
 * conflict never arises.
 *
 * Nothing here is signed and nothing is submitted. Fallow holds no key of the
 * holder's and never will: the staking fields are settable only by a
 * transaction signed with the account's own key.
 */

const NETWORK = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";
const MIRROR = process.env["FALLOW_MIRROR"] ?? (NETWORK === "mainnet" ? MAINNET_MIRROR : TESTNET_MIRROR);

const json = (b: unknown, status = 200) =>
  Response.json(b, { status, headers: { "cache-control": "no-store" } });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const asked = decodeURIComponent(id);
  const wanted = new URL(req.url).searchParams.get("finding");

  let blueprint;
  try {
    ({ blueprint } = await runScan(asked));
  } catch (err) {
    if (err instanceof ScanFailed) {
      return json({ asked, error: err.detail.code, message: err.detail.message }, err.detail.status);
    }
    throw err;
  }

  // Only a costed finding carries a remedy worth signing. A flagged one is an
  // exposure we decline to price, and an info one is disclosure.
  const candidates = blueprint.findings.filter(
    (f): f is Extract<Finding, { severity: "costed" }> => isCosted(f),
  );
  const finding = wanted ? candidates.find((f) => f.id === wanted) : candidates[0];

  if (!finding) {
    return json(
      {
        asked,
        error: "nothing-to-fix",
        message: wanted
          ? `${asked} has no costed finding called ${wanted}`
          : `${asked} has no costed finding, so there is nothing to sign`,
        available: candidates.map((f) => f.id),
      },
      404,
    );
  }

  const mirror = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
  let nodeAccountIds: string[];
  try {
    // Read from the live address book. A constant here once included 0.0.5,
    // which belonged to a node that no longer exists.
    const net = await import("@fallow/mirror").then((m) => m.networkFromChain(mirror));
    nodeAccountIds = submitNodeAccounts(net);
  } catch (err) {
    return json(
      { asked, error: "upstream", message: err instanceof Error ? err.message : String(err) },
      502,
    );
  }

  let unsigned;
  try {
    unsigned = encodeFor(finding.remedy, blueprint.kind, {
      findingId: finding.id,
      nodeAccountIds,
    });
  } catch (err) {
    return json(
      { asked, error: "not-encodable", message: err instanceof Error ? err.message : String(err) },
      422,
    );
  }

  return json({
    asked,
    target: blueprint.id,
    kind: blueprint.kind,
    finding: {
      id: finding.id,
      title: finding.title,
      hbarPerYear: finding.hbarPerYear,
      usdPerYear: finding.usdPerYear,
      rateUsed: finding.rateUsed,
      oneOff: finding.oneOff,
      evidence: finding.evidence,
    },
    transaction: {
      /** base64 TransactionList — pass straight to hedera_signAndExecuteTransaction. */
      transactionList: Buffer.from(unsigned.bytes).toString("base64"),
      bytes: unsigned.bytes.length,
      summary: unsigned.summary,
      fieldsTouched: unsigned.fieldsTouched,
      memo: unsigned.memo,
      transactionId: unsigned.transactionId,
      nodeAccountIds,
      network: NETWORK,
      signed: false,
    },
    signWith: "hedera_signAndExecuteTransaction",
    note:
      "Unsigned. Fallow holds no key of yours and submits nothing on your behalf — your wallet " +
      "signs this, or you decline it. It changes " +
      (unsigned.fieldsTouched.length === 0 ? "no account field" : unsigned.fieldsTouched.join(" and ")) +
      " and nothing else.",
  });
}
