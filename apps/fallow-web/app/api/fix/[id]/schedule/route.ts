import { isCosted, type Finding } from "@fallow/core";
import { buildRemedy } from "@fallow/tx";
import { MAINNET_MIRROR, MirrorClient } from "@fallow/mirror";
import { runScan, ScanFailed } from "@/lib/scan";
import { recall, remember, scope } from "@/lib/idempotency";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The same fix, scheduled, so a browser wallet can authorise it.
 *
 * **Why this exists.** A staking fix is a native CRYPTOUPDATEACCOUNT, and the
 * precompile that would expose staking to the EVM — HIP-1522 at 0x16a — is
 * not on mainnet: `eth_getCode` there returns `0x` and a call to
 * `stakeToNode` returns empty, while the live HTS precompile at 0x167 returns
 * `0xfe` and reverts on a bad selector. So an injected wallet could buy a
 * reading on this site and could not sign the fix it was shown, and the only
 * wallets that could were Hedera-native ones — one of which, HashPack, reads
 * Blockaid, which flags every `*.vercel.app` subdomain as a drainer.
 *
 * A fix does not have to be signed directly. It can be scheduled, and the
 * holder can authorise the schedule through the Hedera Schedule Service at
 * 0x16b, which IS live. Measured on mainnet before this route was written:
 *
 *   ScheduleCreate      0.0.10978417  SUCCESS
 *   authorizeSchedule   from a plain EOA, 36,512 gas, SUCCESS
 *   precompile returned 0x16 = 22 = SUCCESS
 *   0.0.10975892        staked_node_id  null -> 43
 *
 * `signSchedule` was ruled out rather than assumed: its signature map needs a
 * raw secp256k1 signature over keccak256(shard‖realm‖num) with no EIP-191
 * prefix — recovered from a real mainnet call by testing candidates against
 * that caller's published key — which is `eth_sign`, and Rabby and MetaMask
 * disable it.
 *
 * **What Fallow can and cannot do with this.** It pays for the schedule and
 * nothing else. No admin key is set, deliberately, so Fallow cannot delete or
 * alter the schedule once it exists; an unauthorised one simply expires. The
 * holder's key is still the only thing that can make it execute, and the
 * schedule's `transaction_body` is public on the mirror node before they
 * authorise it, so they read exactly what they are agreeing to.
 */

const AGENT = process.env["FALLOW_AGENT_ACCOUNT"] ?? "";
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const NETWORK = (process.env["HEDERA_NETWORK"] ?? "testnet") === "mainnet" ? "mainnet" : "testnet";

/** The Hedera Schedule Service system contract. */
const HSS = "0x000000000000000000000000000000000000016b";
/** `authorizeSchedule(address)` — HIP-755, consensus node 0.57. */
const AUTHORIZE = "0xf0637961";

/**
 * Hedera's default, and the reason it is not set explicitly.
 *
 * `setExpirationTime` on a ScheduleCreate belongs to long-term scheduled
 * transactions (HIP-423), and whether that is enabled is a network setting
 * this code does not control. Rather than build a create that a network
 * without it would reject, the default window is used and reported as a
 * default. If a schedule lapses the holder asks again and gets a new one.
 */
const DEFAULT_WINDOW_SECONDS = 30 * 60;

/**
 * Only reuse a schedule with real time left on it.
 *
 * Reuse saves a cent; handing somebody a schedule that expires while they are
 * reading it costs them a wallet approval that does nothing, which is worse.
 * Hedera's default schedule lifetime is the thirty minutes above, so a
 * twenty-minute reuse window leaves ten minutes of headroom. The cost of
 * being wrong in this direction is one extra ScheduleCreate; the cost of
 * being wrong in the other is a holder paying gas for nothing.
 */
const REUSE_WINDOW_SECONDS = 20 * 60;

/**
 * The most schedules this deployment will create in an hour, across everyone.
 *
 * Each one costs about a cent and the reading that leads to it is free, so
 * without a ceiling the bill is set by whoever is most bored. Per-account
 * reuse does not help there: an attacker with a list of accounts that have
 * costed findings — and this site publishes that there are 578 of them —
 * pays nothing to walk it. The agent holds about three HBAR, so thirteen
 * such calls would empty it.
 *
 * So the spend is capped globally rather than per caller, because a caller is
 * not something a public endpoint can identify. Past the cap the route
 * refuses the convenience and says so; the unsigned bytes from /api/fix cost
 * Fallow nothing and keep working for everybody, which is why there is
 * something honest to fall back to.
 */
const SCHEDULES_PER_HOUR = 12;

const json = (b: unknown, status = 200) =>
  Response.json(b, { status, headers: { "cache-control": "no-store" } });

/** Scoped to the account AND the finding, so one schedule cannot stand in for another. */
const memoFor = (target: string, findingId: string) => `fallow:fix:${findingId}:${target}`;

type ScheduleRow = {
  schedule_id?: string;
  memo?: string;
  executed_timestamp?: string | null;
  deleted?: boolean;
  consensus_timestamp?: string;
};

/**
 * A schedule we already created for this exact fix and that is still usable.
 *
 * Without this every click costs Fallow another ScheduleCreate — 22,524,889
 * tinybar, about a cent, measured — on a page where the reading is free. A
 * stranger could drain the agent at a cent a click, which on an agent judged
 * by its net profit is not a small thing. Reuse caps the cost at one schedule
 * per account per finding per window.
 */
async function existing(
  mirror: MirrorClient,
  memo: string,
  nowSeconds: number,
): Promise<string | null> {
  const body = await mirror.get<{ schedules?: ScheduleRow[] }>(
    `/schedules?account.id=${AGENT}&limit=50&order=desc`,
  );
  for (const s of body?.schedules ?? []) {
    if (s.memo !== memo) continue;
    if (s.deleted) continue;
    if (s.executed_timestamp) continue;
    const created = Math.floor(Number(String(s.consensus_timestamp ?? "0").split(".")[0]));
    if (!Number.isFinite(created) || created <= 0) continue;
    if (nowSeconds - created >= REUSE_WINDOW_SECONDS) continue;
    return s.schedule_id ?? null;
  }
  return null;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const asked = decodeURIComponent(id);
  const wanted = new URL(req.url).searchParams.get("finding");

  if (!AGENT) return json({ error: "not-configured", message: "no agent account is set" }, 503);
  if (!process.env["FALLOW_AGENT_KEY"]) {
    return json(
      {
        error: "no-key",
        message:
          "this deployment cannot create a schedule because it holds no agent key. The " +
          "unsigned bytes from /api/fix are unaffected and still work in any Hedera wallet.",
      },
      503,
    );
  }

  let blueprint;
  try {
    ({ blueprint } = await runScan(asked));
  } catch (err) {
    if (err instanceof ScanFailed) {
      return json({ asked, error: err.detail.code, message: err.detail.message }, err.detail.status);
    }
    throw err;
  }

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
          : `${asked} has no costed finding, so there is nothing to schedule`,
        available: candidates.map((f) => f.id),
      },
      404,
    );
  }

  /*
   * Only an account's own fix can be scheduled this way.
   *
   * A contract's staking fix is a ContractUpdate, which is schedulable but
   * is authorised by the contract's admin key rather than by an EOA calling
   * the Schedule Service — so offering this path for one would promise
   * something the holder cannot complete.
   */
  if (blueprint.kind !== "account") {
    return json(
      {
        asked,
        error: "not-an-account",
        message:
          `${asked} is a ${blueprint.kind}. Authorising a schedule from a browser wallet signs ` +
          "as the calling account, which only settles an account's own fix. Use the unsigned " +
          "bytes from /api/fix instead.",
      },
      422,
    );
  }

  const mirror = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
  const memo = memoFor(asked, finding.id);
  const now = Math.floor(Date.now() / 1000);

  let scheduleId: string | null = null;
  let reused = false;

  /*
   * The cache covers the window the mirror node cannot.
   *
   * Reuse is read from the chain, which is the honest source — but the mirror
   * node trails consensus by a few seconds, so a burst of clicks arriving
   * inside that gap would each see no existing schedule and each create one.
   * At 22,524,889 tinybar apiece, fifteen concurrent requests would empty the
   * agent. This is the same shared store the x402 replay uses, for the same
   * reason and with the same honesty about its limits: regional, evictable,
   * and only ever a cost optimisation. If it misses, the mirror lookup below
   * still catches everything older than a few seconds.
   */
  const lock = scope(memo, "schedule");
  try {
    const held = await recall(lock);
    const id = (held?.body as { scheduleId?: string } | undefined)?.scheduleId;
    if (id) {
      scheduleId = id;
      reused = true;
    }
  } catch {
    scheduleId = null;
  }

  try {
    if (!scheduleId) {
      scheduleId = await existing(mirror, memo, now);
      reused = scheduleId !== null;
    }
  } catch {
    // A mirror node that will not answer is a reason to create a new
    // schedule, not a reason to fail: the cost of a duplicate is a cent and
    // the cost of refusing is a holder who cannot fix their account.
    scheduleId = null;
  }

  if (!scheduleId) {
    /*
     * The ceiling, counted from the chain.
     *
     * Every schedule this agent has ever created is on the mirror node, so
     * the hour's tally is a read rather than a counter somebody has to trust
     * — and it survives a cold instance, which a counter in memory would not.
     */
    try {
      const recent = await mirror.get<{ schedules?: ScheduleRow[] }>(
        `/schedules?account.id=${AGENT}&limit=100&order=desc`,
      );
      const inTheHour = (recent?.schedules ?? []).filter((r) => {
        const at = Math.floor(Number(String(r.consensus_timestamp ?? "0").split(".")[0]));
        return Number.isFinite(at) && now - at < 3600;
      }).length;
      if (inTheHour >= SCHEDULES_PER_HOUR) {
        return json(
          {
            asked,
            error: "rate-limited",
            message:
              `this deployment creates at most ${SCHEDULES_PER_HOUR} schedules an hour and has ` +
              `created ${inTheHour}. Each one costs Fallow about a cent and the survey is free, ` +
              "so the spend is capped. The unsigned transaction from /api/fix costs nothing and " +
              "still works in any Hedera wallet — or try again later.",
            madeThisHour: inTheHour,
            cap: SCHEDULES_PER_HOUR,
          },
          429,
        );
      }
    } catch {
      // A mirror node that will not answer cannot authorise spending either.
      return json(
        {
          asked,
          error: "upstream",
          message:
            "the mirror node would not say how many schedules have been created this hour, and " +
            "this route will not spend without that bound. Use the unsigned bytes from /api/fix.",
        },
        503,
      );
    }

    try {
      const [{ AccountId, Client, Hbar, PrivateKey, ScheduleCreateTransaction }] =
        await Promise.all([import("@hiero-ledger/sdk")]);

      const raw = (process.env["FALLOW_AGENT_KEY"] ?? "").trim().replace(/^0x/i, "");
      const key = raw.toLowerCase().startsWith("302")
        ? PrivateKey.fromStringDer(raw)
        : PrivateKey.fromStringECDSA(raw);
      const client = (NETWORK === "mainnet" ? Client.forMainnet() : Client.forTestnet())
        .setOperator(AccountId.fromString(AGENT), key);

      try {
        const { tx } = buildRemedy(finding.remedy);
        const out = await new ScheduleCreateTransaction()
          .setScheduledTransaction(tx.setTransactionMemo(`fallow:fix:${finding.id}`))
          .setScheduleMemo(memo)
          .setMaxTransactionFee(new Hbar(2))
          .execute(client);
        const receipt = await out.getReceipt(client);
        if (!receipt.scheduleId) throw new Error("the receipt carried no schedule id");
        scheduleId = receipt.scheduleId.toString();
        // Published before the response, so a retry arriving while the mirror
        // node is still indexing is answered rather than charged for.
        await remember(lock, { body: { scheduleId }, transaction: scheduleId, payer: AGENT });
      } finally {
        client.close();
      }
    } catch (err) {
      return json(
        {
          asked,
          error: "schedule-failed",
          message: err instanceof Error ? err.message : String(err),
          note: "the unsigned bytes from /api/fix are unaffected and still work.",
        },
        502,
      );
    }
  }

  const num = BigInt(scheduleId.split(".")[2] ?? "0");
  const evmAddress = "0x" + num.toString(16).padStart(40, "0");

  return json({
    asked,
    finding: { id: finding.id, title: finding.title },
    schedule: {
      id: scheduleId,
      /** The schedule as the EVM addresses it. */
      evmAddress,
      /** True when an unexecuted schedule for this exact fix already existed. */
      reused,
      expiresAboutAt: now + DEFAULT_WINDOW_SECONDS,
      hashscan: `https://hashscan.io/${NETWORK}/schedule/${scheduleId}`,
    },
    /** Send exactly this from the holder's own wallet, on chain 295. */
    authorize: {
      to: HSS,
      data: AUTHORIZE + num.toString(16).padStart(64, "0"),
      chainId: NETWORK === "mainnet" ? 295 : 296,
      gas: 120_000,
      value: "0x0",
    },
    note:
      "Fallow paid for this schedule and set no admin key, so it cannot delete or change it. " +
      "Only the account's own authorisation makes it execute, and the schedule's transaction " +
      "body is public on the mirror node — read it before you authorise it.",
  });
}
