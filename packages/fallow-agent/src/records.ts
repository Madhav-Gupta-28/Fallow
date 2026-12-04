import { createHash } from "node:crypto";

/**
 * The four record types that live on Fallow's HCS topic.
 *
 * One record is one line, under 1024 bytes, so that it is one consensus entry
 * with one sequence number. The topic is the authoritative store and Postgres
 * is only ever a cache of it, so this codec is the schema of the whole system
 * and nothing may be written that it cannot read back.
 */

export const RECORD_VERSION = "v1";
export const MAX_RECORD_BYTES = 1024;
export const FIELD_SEP = "|";

export type FindingRecord = {
  readonly type: "FINDING";
  readonly ts: string;
  readonly target: string;
  readonly findingId: string;
  readonly severity: "costed" | "flagged" | "info";
  readonly hbarPerYear: string;
  readonly usdPerYear: string;
  readonly rate: string;
  readonly txHash: string;
};

export type ReceiptRecord = {
  readonly type: "RECEIPT";
  readonly ts: string;
  readonly target: string;
  readonly findingId: string;
  readonly fixTxId: string;
  readonly realisedTinybar: string;
  /** The sequence number of the FINDING this settles. */
  readonly findingSeq: number;
};

export type RevenueRecord = {
  readonly type: "REVENUE";
  readonly ts: string;
  readonly payer: string;
  readonly amountTinybar: string;
  readonly asset: string;
  readonly what: string;
};

export type CostRecord = {
  readonly type: "COST";
  readonly ts: string;
  readonly payee: string;
  readonly amountTinybar: string;
  readonly asset: string;
  readonly what: string;
};

/**
 * A solvency decision, published so the agent's restraint is auditable.
 *
 * "Keeps running without top-ups" is a qualification, and an agent that only
 * claims to be frugal is indistinguishable from one that got lucky. Each time
 * the stance changes, the reason goes on the topic beside the balance that
 * caused it.
 */
export type PolicyRecord = {
  readonly type: "POLICY";
  readonly ts: string;
  readonly stance: "normal" | "frugal" | "paused";
  readonly balanceTinybar: string;
  readonly reason: string;
};

/**
 * One Merkle root standing in for a batch of findings.
 *
 * A `FINDING` per scan makes one HCS message the marginal cost of every scan.
 * A `BATCH` commits to many findings for the same single message, and each one
 * stays individually provable against the root, so the record is not weakened
 * — only amortised. See `merkle.ts` for the arithmetic.
 */
/**
 * Somebody paid to have an account watched, and until when.
 *
 * The subscription lives on the topic rather than in a database, for the same
 * reason the books do: the thing being judged should not also be the thing
 * keeping the record. Replaying the topic yields exactly who is owed a check
 * and until when, and anybody can replay it — including the subscriber, who
 * can therefore prove they paid without asking Fallow to confirm it.
 *
 * `expires` is a Unix second, not a duration, so a record read a year later
 * still says the same thing. A duration would have to be added to a start
 * time, and the start time a reader picks is not necessarily the one the
 * writer meant.
 */
export type WatchRecord = {
  readonly type: "WATCH";
  readonly ts: string;
  /** The account being watched. */
  readonly target: string;
  /** The account that paid. Not necessarily the one being watched. */
  readonly payer: string;
  /** Unix seconds after which no check is owed. */
  readonly expires: string;
  /** The payment this watch was bought with, so it can be checked. */
  readonly txId: string;
};

export type BatchRecord = {
  readonly type: "BATCH";
  readonly ts: string;
  /** Merkle root over the batch's blueprint digests, SHA-384 hex. */
  readonly root: string;
  readonly count: number;
  /** Named so a reader never has to guess which tree produced the root. */
  readonly algo: "sha384-merkle-v1";
};

export type Record_ =
  | FindingRecord | ReceiptRecord | RevenueRecord | CostRecord | PolicyRecord
  | BatchRecord | WatchRecord;

/** A record read back off the topic, with what the network stamped on it. */
export type StampedRecord = {
  readonly record: Record_;
  readonly sequenceNumber: number;
  readonly consensusTimestamp: string;
};

export class BadRecord extends Error {
  readonly line: string;
  constructor(line: string, why: string) {
    super(`bad topic record (${why}): ${line.slice(0, 120)}`);
    this.name = "BadRecord";
    this.line = line;
  }
}

/**
 * Reject a field that would corrupt the line rather than silently mangling it.
 *
 * `what_was_sold` and `what_it_bought` are free text, so a pipe or a newline in
 * one of them would shift every field after it and the record would decode into
 * a different record. Escaping would make the format unreadable by eye on
 * HashScan, which is the point of a pipe-delimited line, so a bad field is
 * refused at write time instead.
 */
function field(v: string | number, name: string): string {
  const s = String(v);
  if (s.includes(FIELD_SEP)) throw new BadRecord(s, `${name} contains ${FIELD_SEP}`);
  if (/[\r\n]/.test(s)) throw new BadRecord(s, `${name} contains a newline`);
  if (s.length === 0) throw new BadRecord(s, `${name} is empty`);
  return s;
}

const parts = (r: Record_): (string | number)[] => {
  switch (r.type) {
    case "FINDING":
      return ["FINDING", RECORD_VERSION, r.ts, r.target, r.findingId, r.severity,
        r.hbarPerYear, r.usdPerYear, r.rate, r.txHash];
    case "RECEIPT":
      return ["RECEIPT", RECORD_VERSION, r.ts, r.target, r.findingId, r.fixTxId,
        r.realisedTinybar, r.findingSeq];
    case "REVENUE":
      return ["REVENUE", RECORD_VERSION, r.ts, r.payer, r.amountTinybar, r.asset, r.what];
    case "COST":
      return ["COST", RECORD_VERSION, r.ts, r.payee, r.amountTinybar, r.asset, r.what];
    case "POLICY":
      return ["POLICY", RECORD_VERSION, r.ts, r.stance, r.balanceTinybar, r.reason];
    case "BATCH":
      return ["BATCH", RECORD_VERSION, r.ts, r.root, r.count, r.algo];
    case "WATCH":
      return ["WATCH", RECORD_VERSION, r.ts, r.target, r.payer, r.expires, r.txId];
  }
};

/** Encode one record to the single line that goes on the topic. */
export function encodeRecord(r: Record_): string {
  // Validated here as well as on decode, so that encode/decode round-trip for
  // every value encode will accept. Without this, a RECEIPT with findingSeq 0
  // encoded happily and then failed to decode — a record this codec wrote and
  // could not read back, which is the one thing it must never produce.
  if (r.type === "RECEIPT" && (!Number.isInteger(r.findingSeq) || r.findingSeq < 1)) {
    throw new BadRecord(String(r.findingSeq), "findingSeq must be a sequence number of 1 or more");
  }
  if (r.type === "WATCH") {
    const expires = Number(r.expires);
    if (!Number.isFinite(expires) || expires <= 0) {
      throw new BadRecord(String(r.expires), "a watch expiry must be a positive Unix second");
    }
  }
  if (r.type === "BATCH") {
    if (!Number.isInteger(r.count) || r.count < 1) {
      throw new BadRecord(String(r.count), "a batch must cover at least one finding");
    }
    if (!/^[0-9a-f]{96}$/.test(r.root)) {
      throw new BadRecord(r.root, "a batch root must be 96 lowercase hex characters of SHA-384");
    }
  }
  const line = parts(r)
    .map((v, i) => field(v, `${r.type} field ${i}`))
    .join(FIELD_SEP);
  const bytes = Buffer.byteLength(line, "utf8");
  if (bytes > MAX_RECORD_BYTES) {
    throw new BadRecord(line, `${bytes} bytes exceeds the ${MAX_RECORD_BYTES}-byte line budget`);
  }
  return line;
}

const EXPECTED: Readonly<Record<string, number>> = {
  FINDING: 10, RECEIPT: 8, REVENUE: 7, COST: 7, POLICY: 6, BATCH: 6, WATCH: 7,
};

/** Decode one line read back from the topic. Throws rather than guessing. */
export function decodeRecord(line: string): Record_ {
  const f = line.split(FIELD_SEP);
  const type = f[0];
  if (!type || !(type in EXPECTED)) throw new BadRecord(line, `unknown type ${String(type)}`);
  if (f.length !== EXPECTED[type]) {
    throw new BadRecord(line, `${type} needs ${EXPECTED[type]} fields, got ${f.length}`);
  }
  if (f[1] !== RECORD_VERSION) throw new BadRecord(line, `unknown version ${String(f[1])}`);

  switch (type) {
    case "FINDING": {
      const sev = f[5];
      if (sev !== "costed" && sev !== "flagged" && sev !== "info") {
        throw new BadRecord(line, `unknown severity ${String(sev)}`);
      }
      return { type: "FINDING", ts: f[2]!, target: f[3]!, findingId: f[4]!, severity: sev,
        hbarPerYear: f[6]!, usdPerYear: f[7]!, rate: f[8]!, txHash: f[9]! };
    }
    case "RECEIPT": {
      const seq = Number(f[7]);
      if (!Number.isInteger(seq) || seq < 1) throw new BadRecord(line, `bad finding_seq ${String(f[7])}`);
      return { type: "RECEIPT", ts: f[2]!, target: f[3]!, findingId: f[4]!, fixTxId: f[5]!,
        realisedTinybar: f[6]!, findingSeq: seq };
    }
    case "REVENUE":
      return { type: "REVENUE", ts: f[2]!, payer: f[3]!, amountTinybar: f[4]!, asset: f[5]!, what: f[6]! };
    case "BATCH": {
      const count = Number(f[4]);
      if (!Number.isInteger(count) || count < 1) {
        throw new BadRecord(line, `a batch must cover at least one finding, got ${String(f[4])}`);
      }
      if (!/^[0-9a-f]{96}$/.test(f[3] ?? "")) {
        throw new BadRecord(line, "a batch root must be 96 lowercase hex characters of SHA-384");
      }
      if (f[5] !== "sha384-merkle-v1") throw new BadRecord(line, `unknown batch algorithm ${String(f[5])}`);
      return { type: "BATCH", ts: f[2]!, root: f[3]!, count, algo: "sha384-merkle-v1" };
    }
    case "WATCH": {
      // An expiry that is not a number cannot be compared to a clock, and a
      // watch whose expiry cannot be compared is a watch that never ends.
      const expires = Number(f[5]);
      if (!Number.isFinite(expires) || expires <= 0) {
        throw new BadRecord(line, `bad expiry ${String(f[5])}`);
      }
      return { type: "WATCH", ts: f[2]!, target: f[3]!, payer: f[4]!, expires: f[5]!, txId: f[6]! };
    }
    case "POLICY": {
      const st = f[3];
      if (st !== "normal" && st !== "frugal" && st !== "paused") {
        throw new BadRecord(line, `unknown stance ${String(st)}`);
      }
      return { type: "POLICY", ts: f[2]!, stance: st, balanceTinybar: f[4]!, reason: f[5]! };
    }
    default:
      return { type: "COST", ts: f[2]!, payee: f[3]!, amountTinybar: f[4]!, asset: f[5]!, what: f[6]! };
  }
}

/**
 * Canonical JSON, so a digest of the same blueprint is the same digest.
 *
 * Object keys are sorted at every depth and there is no whitespace. Without
 * this, `tx_hash` would depend on key insertion order and the commitment on
 * the topic could not be checked against the served document at all.
 *
 * A key whose value is `undefined` is OMITTED, exactly as `JSON.stringify`
 * omits it. That is not cosmetic: `tx_hash` is published on the topic as a
 * commitment to the blueprint, and anyone checking it hashes the document the
 * API actually served — which is `JSON.stringify` output. An earlier version
 * emitted `"b":null` where `JSON.stringify` emits nothing, so a blueprint
 * carrying one undefined value would have produced a commitment that did not
 * match the document it committed to, defeating the entire point of it.
 * Inside an ARRAY both forms yield `null`, so arrays need no special case.
 */
export function canonicalJson(v: unknown): string {
  if (v === undefined || typeof v === "function" || typeof v === "symbol") return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter((k) => {
      const x = o[k];
      return x !== undefined && typeof x !== "function" && typeof x !== "symbol";
    })
    .sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
}

/** SHA-384 of the canonical blueprint, hex. This is a FINDING's `tx_hash`. */
export function blueprintDigest(blueprint: unknown): string {
  return createHash("sha384").update(canonicalJson(blueprint), "utf8").digest("hex");
}
