import { activeWatches, observe, replayTopic, runPass } from "@fallow/agent";
import { MAINNET_MIRROR, MirrorClient, networkFromChain } from "@fallow/mirror";
import { runScan } from "@/lib/scan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The daily pass, run by the platform rather than by somebody's laptop.
 *
 * Fallow sells a watch: pay once and the account is checked every day, and
 * every check is committed to a public topic so the buyer can prove it
 * happened. A promise like that is only worth what the schedule behind it is
 * worth, and until now the schedule was a script somebody ran by hand. A
 * laptop that is closed is a watch that did not happen, and the buyer would
 * have no way of knowing.
 *
 * What this does not do is push anybody a message, and it does not report a
 * transition — see the note on `previous` below. The watch as it stands is a
 * verifiable daily check, which is less than the page used to claim and
 * exactly what the code does.
 *
 * Nothing here needs a machine of ours to stay awake. Vercel's scheduler
 * calls this once a day; the state it works from is the HCS topic, which is
 * the same state a new deployment would read, so the pass is not holding
 * anything in memory between runs and cannot drift from what the chain says.
 *
 * Note what this does NOT do. It does not need to track who paid or how many
 * scans were sold — those are transfers into the agent's account, which
 * Hedera's mirror node has recorded permanently and for free, and /books
 * reconciles from there on every read. A seller that keeps its own private
 * tally of its revenue is asking to be believed; one that points at the chain
 * is not.
 */

const TOPIC = process.env["FALLOW_TOPIC_ID"] ?? "";
const MIRROR = process.env["FALLOW_MIRROR"] ?? MAINNET_MIRROR;
const SECRET = process.env["CRON_SECRET"] ?? "";

const json = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function GET(req: Request) {
  /*
   * Vercel sends `Authorization: Bearer $CRON_SECRET` on a scheduled call.
   * Without a secret configured the route refuses rather than running open:
   * this walks the mirror node on every hit, so an unprotected version is a
   * free amplifier pointed at somebody else's public endpoint.
   */
  if (!SECRET) {
    return json({ error: "no-cron-secret", message: "CRON_SECRET is not set, so this route will not run" }, 503);
  }
  if (req.headers.get("authorization") !== `Bearer ${SECRET}`) {
    return json({ error: "unauthorized" }, 401);
  }
  if (!TOPIC) {
    return json({ error: "no-topic", message: "FALLOW_TOPIC_ID is not set" }, 503);
  }

  const mc = new MirrorClient({ base: MIRROR, timeoutMs: 15_000, retries: 2 });
  const now = Math.floor(Date.now() / 1000);

  const [replay, net] = await Promise.all([replayTopic(mc, TOPIC), networkFromChain(mc)]);
  const live = activeWatches(replay.records, now);

  if (live.size === 0) {
    return json({
      ranAt: new Date().toISOString(),
      watching: 0,
      note: "no watch is currently paid for, so there was nothing to check",
    }, 200);
  }

  // The highest rate any node publishes, for the comparison in `observe`.
  const best = Math.max(...net.nodes.map((n) => Number(n.reward_rate_start ?? 0)), 0);

  const observations = [];
  const failed: string[] = [];
  for (const target of live.keys()) {
    try {
      const [{ blueprint }, acct] = await Promise.all([
        runScan(target),
        mc.get<{ staked_node_id?: number | null }>(`/accounts/${target}?limit=1`),
      ]);
      const node = acct?.staked_node_id ?? null;
      const rate = node === null
        ? null
        : Number(net.nodes.find((n) => Number(n.node_id) === node)?.reward_rate_start ?? 0);
      observations.push(observe(blueprint, { node, rate: rate ?? best }));
    } catch {
      // One unreadable account must not cost the other watchers their pass.
      failed.push(target);
    }
  }

  /*
   * No previous observation, so every watch reports `first`.
   *
   * The comment here used to say "the topic holds the history", which is not
   * true in the way it needed to be: the topic holds each pass's Merkle root,
   * and a root cannot be read back into the observations that produced it.
   * Detecting a change needs the previous observation itself, which nothing
   * stores. See `runPass` in @fallow/agent for what closing that requires.
   */
  const previous = new Map<string, never>();
  const pass = runPass(observations, previous);

  /*
   * The result is reported, not published — and that is now a choice about
   * money rather than a missing key.
   *
   * This deployment holds the agent key, because scheduling a fix on demand
   * needs it. Publishing a BATCH here would therefore work. It is still not
   * done from this route: a scheduled job that spends on every run, with no
   * reader waiting on the answer, is the shape of a bill nobody notices. The
   * agent's own `watch-pass` publishes, under the spend policy that decides
   * whether a record is worth its fee, and that is where the decision
   * belongs.
   *
   * So the pass is computed and its Merkle root returned, and the key-holding
   * pass commits it. Saying which of the two it is beats a route that
   * silently does half a job.
   */
  return json({
    ranAt: new Date().toISOString(),
    watching: live.size,
    observed: pass.observations.length,
    unreadable: failed,
    alerts: pass.alerts,
    root: pass.root,
    published: false,
    note: "the pass ran and its Merkle root is above; committing it to the topic is the agent's own pass, which applies the spend policy before paying for a record",
  }, 200);
}
