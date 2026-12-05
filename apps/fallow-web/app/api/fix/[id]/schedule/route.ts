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
 * How far back the cheap lookup will reuse a schedule from.
 *
 * This is an optimisation and nothing rests on the number: it only decides
 * whether a fee is paid to be told something Hedera would have told us
 * anyway. An identical create is refused with
 * IDENTICAL_SCHEDULE_ALREADY_CREATED and the receipt carries the existing
 * id, so a miss here costs a fee and never correctness.
 *
 * It used to be the only guard, and the gap it could not cover was the bug:
 * a schedule too old for the window and too alive to recreate made the
 * create fail and the holder see an error for a schedule sitting there
 * ready.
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
    // A schedule that has run is worth nothing: authorising it costs gas and
    // changes nothing, and reading it back would say "executed" for a fix
    // that was never applied this time.
    if (s.executed_timestamp) continue;
    const created = Math.floor(Number(String(s.consensus_timestamp ?? "0").split(".")[0]));
    if (!Number.isFinite(created) || created <= 0) continue;
    if (nowSeconds - created >= REUSE_WINDOW_SECONDS) continue;
    return s.schedule_id ?? null;
  }
  return null;
}

/** True when this schedule has already run, and is therefore worth nothing. */
async function spent(mirror: MirrorClient, scheduleId: string): Promise<boolean> {
  try {
    const row = await mirror.get<ScheduleRow>(`/schedules/${scheduleId}`);
    return Boolean(row?.executed_timestamp);
  } catch {
    // Unknown is treated as usable: the alternative is refusing a good
    // schedule because the mirror node blinked, and the holder can see
    // whether it executed either way.
    return false;
  }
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
    // Checked against the chain even here: the cache only remembers that a
    // schedule was made, not whether it has since been used up.
    if (id && !(await spent(mirror, id))) {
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

      /*
       * Hedera deduplicates against EXECUTED schedules too.
       *
       * A schedule for this account and finding ran twenty-seven minutes
       * earlier; the account was changed back; and an identical create then
       * returned IDENTICAL_SCHEDULE_ALREADY_CREATED pointing at that spent
       * schedule. Authorising it would have cost gas and done nothing, the
       * status read would have said `executed: true`, and the page would have
       * reported "the fix is applied" over an account that was still broken.
       * Reporting success for something that did not happen is the one
       * failure this project exists to argue against.
       *
       * Dedupe is still wanted for a LIVE schedule — it is what makes a
       * second click free. So the inner memo is kept stable on the first
       * attempt, and only made distinct if the answer that comes back is a
       * spent one. `salt` is that second attempt.
       */
      const attempt = async (salt: string | null): Promise<string> => {
        const { tx } = buildRemedy(finding.remedy);
        const innerMemo = salt ? `fallow:fix:${finding.id}:${salt}` : `fallow:fix:${finding.id}`;
        const create = new ScheduleCreateTransaction()
          .setScheduledTransaction(tx.setTransactionMemo(innerMemo))
          .setScheduleMemo(memo)
          /*
           * Name the payer of the scheduled transaction explicitly.
           *
           * Left unset, the scheduled body carries no payer and Hedera has to
           * infer whose key is required. Two creates failed with
           * UNRESOLVABLE_REQUIRED_SIGNERS — "one or more required signers
           * could not be resolved" — which is exactly that shape. Naming the
           * agent removes the inference: the required signers are this
           * account, as payer, and the holder, whose account is being
           * changed. Fallow pays either way; this only writes down what was
           * already true.
           */
          .setPayerAccountId(AccountId.fromString(AGENT))
          .setMaxTransactionFee(new Hbar(2));

        /*
         * Hedera deduplicates schedules itself, and says so with an id.
         *
         * An identical ScheduleCreate while one is still live is refused with
         * IDENTICAL_SCHEDULE_ALREADY_CREATED — and the receipt for that
         * refusal carries the EXISTING schedule's id. Treating it as a
         * failure threw away the answer and showed the holder an error for a
         * schedule that was sitting there ready to authorise.
         *
         * It also removes the window problem entirely. Reuse was read from
         * the mirror node with a twenty-minute cut-off, which left a dead
         * zone: between twenty and thirty minutes a schedule was too old to
         * reuse and too alive to recreate. The chain lookup above is now only
         * an optimisation that avoids paying a fee; this is what makes the
         * answer correct.
         */
        let receipt: { scheduleId?: { toString(): string } | null };
        try {
          const out = await create.execute(client);
          receipt = await out.getReceipt(client);
        } catch (err) {
          /*
           * `transactionReceipt`, not `receipt`.
           *
           * The SDK's ReceiptStatusError carries the receipt under
           * `transactionReceipt`; a first attempt at this read `receipt`,
           * which is always undefined, so the catch never fired and the
           * holder still saw an error for a schedule that existed. Read off
           * the class rather than guessed the second time.
           */
          const e = err as {
            status?: { toString(): string };
            transactionReceipt?: { scheduleId?: { toString(): string } | null };
          };
          const already = e.status?.toString() === "IDENTICAL_SCHEDULE_ALREADY_CREATED";
          if (!already || !e.transactionReceipt?.scheduleId) throw err;
          receipt = e.transactionReceipt;
          reused = true;
        }

        if (!receipt.scheduleId) throw new Error("the receipt carried no schedule id");
        return receipt.scheduleId.toString();
      };

      try {
        scheduleId = await attempt(null);
        if (await spent(mirror, scheduleId)) {
          // The stable memo collided with a schedule that has already run.
          // One more, made distinct by the clock, which cannot collide.
          reused = false;
          scheduleId = await attempt(String(now));
        }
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

  /*
   * How old this schedule is — which is a fact — and not how long it has
   * left, which is not.
   *
   * Two guesses were made here and both were wrong. The first reported
   * `now + thirty minutes` for every schedule, including reused ones that
   * had four minutes left. The second computed an expiry from the creation
   * time plus thirty minutes, and that is where the guess really was:
   * Hedera's `/schedules/{id}` returns `expiration_time: null`, and a
   * schedule measured at 30.8 minutes old was still live enough that an
   * identical create was refused. So the lifetime is not thirty minutes, or
   * not only thirty minutes, and nothing available here says what it is.
   *
   * A countdown nobody can source is worse than no countdown: the second
   * version reported MINUS twenty-seven seconds for a schedule that was
   * working, and refused to let the holder authorise it. So the age is
   * reported, the expiry is not claimed, and the one real check is whether
   * the schedule has executed — which `/api/schedule/{id}` reads from the
   * chain after the holder authorises.
   */
  let ageSeconds: number | null = null;
  try {
    const row = await mirror.get<ScheduleRow>(`/schedules/${scheduleId}`);
    const created = Math.floor(Number(String(row?.consensus_timestamp ?? "0").split(".")[0]));
    if (Number.isFinite(created) && created > 0) ageSeconds = Math.max(0, now - created);
  } catch {
    // The mirror node trails consensus, so one created a second ago may not
    // be there yet. An unknown age is reported as unknown.
  }

  return json({
    asked,
    finding: { id: finding.id, title: finding.title },
    schedule: {
      id: scheduleId,
      /** The schedule as the EVM addresses it. */
      evmAddress,
      /** True when an unexecuted schedule for this exact fix already existed. */
      reused,
      /** Seconds since this schedule was created, or null if not indexed yet. */
      ageSeconds,
      hashscan: `https://hashscan.io/${NETWORK}/schedule/${scheduleId}`,
    },
    /** Send exactly this from the holder's own wallet, on chain 295. */
    authorize: {
      to: HSS,
      data: AUTHORIZE + num.toString(16).padStart(64, "0"),
      chainId: NETWORK === "mainnet" ? 295 : 296,
      /*
       * Measured, not guessed: the call has used 36,512 gas every time it
       * has been made on mainnet. Double is headroom; the old 120,000 was
       * three times that and only inflated what the wallet reserves.
       */
      gas: 80_000,
      value: "0x0",
    },
    note:
      "Fallow paid for this schedule and set no admin key, so it cannot delete or change it. " +
      "Only the account's own authorisation makes it execute, and the schedule's transaction " +
      "body is public on the mirror node — read it before you authorise it.",
  });
}
