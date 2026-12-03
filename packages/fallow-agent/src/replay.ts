import type { MirrorClient } from "@fallow/mirror";
import { BadRecord, decodeRecord, type StampedRecord } from "./records.ts";

/**
 * Rebuild Fallow's state by replaying its topic from sequence 1.
 *
 * Ascending order, because the point is to read the record in the order the
 * network assigned it. Pagination is bounded like every other read in this
 * project: an unbounded follow is how a replay becomes a crawl, and a
 * truncated page set read as complete has produced a wrong figure here twice.
 */
export type Replay = {
  readonly records: readonly StampedRecord[];
  /** Messages on the topic this codec could not read. */
  readonly unreadable: readonly { sequenceNumber: number; why: string }[];
  readonly pages: number;
  readonly truncated: boolean;
};

type RawMessage = {
  consensus_timestamp: string;
  message: string;
  sequence_number: number;
  running_hash_version?: number;
};

export async function replayTopic(
  mc: MirrorClient,
  topicId: string,
  maxPages = 50,
): Promise<Replay> {
  const { items, pages, truncated } = await mc.paginate<RawMessage>(
    `/topics/${topicId}/messages?limit=100&order=asc`,
    "messages",
    maxPages,
  );

  const records: StampedRecord[] = [];
  const unreadable: { sequenceNumber: number; why: string }[] = [];

  for (const m of items) {
    // `Buffer.from(x, "base64")` never throws — it discards characters outside
    // the alphabet and returns whatever it managed to decode. An earlier
    // version wrapped this in a try/catch for "invalid base64", which was dead
    // code: garbage arrives here as replacement characters and is caught by
    // the decode below, where it belongs.
    const line = Buffer.from(m.message, "base64").toString("utf8");
    try {
      records.push({
        record: decodeRecord(line),
        sequenceNumber: m.sequence_number,
        consensusTimestamp: m.consensus_timestamp,
      });
    } catch (err) {
      // A topic without a submit key accepts messages from anyone, so a line
      // this codec cannot read is an expected condition and not a crash. It is
      // counted and surfaced, because silently dropping it would let someone
      // else's message quietly change Fallow's own books.
      unreadable.push({
        sequenceNumber: m.sequence_number,
        why: err instanceof BadRecord ? err.message : String(err),
      });
    }
  }

  return { records, unreadable, pages, truncated };
}
