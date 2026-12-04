import { createHash } from "node:crypto";

/**
 * A Merkle tree over blueprint digests, so many findings cost one HCS message.
 *
 * This is the arithmetic that decides the "Most Profitable Agent" question.
 * One `CONSENSUSSUBMITMESSAGE` costs Fallow a measured 356,025 tinybar. Publishing one
 * `FINDING` per scan makes that the marginal cost of every scan, so a free
 * scan costs real money and the margin on a paid one is 33x. Publishing a
 * batch of 100 digests under one root costs the same 356,025 tinybar for all
 * of them — 5,727 each — and every finding in the batch is still individually
 * provable against a root the network timestamped.
 *
 * So batching does not weaken the record. It is the same commitment, amortised.
 *
 * Leaves and inner nodes are domain-separated, so a leaf can never be passed
 * off as an inner node. An odd node at the end of a level is promoted
 * unchanged rather than paired with itself, because self-pairing lets two
 * different leaf lists produce the same root.
 */

/** SHA-384, matching `blueprintDigest`, so one hash function spans the project. */
const HEX_384 = /^[0-9a-f]{96}$/;

function digest(domain: number, ...hex: string[]): string {
  const h = createHash("sha384").update(Buffer.from([domain]));
  for (const x of hex) h.update(Buffer.from(x, "hex"));
  return h.digest("hex");
}

export function leafHash(blueprintDigestHex: string): string {
  if (!HEX_384.test(blueprintDigestHex)) {
    throw new Error(
      `merkle: a leaf must be 96 lowercase hex characters of SHA-384, got ${blueprintDigestHex.length}`,
    );
  }
  return digest(0x00, blueprintDigestHex);
}

const nodeHash = (left: string, right: string) => digest(0x01, left, right);

/** Every level of the tree, leaves first, root last. */
function levels(digests: readonly string[]): string[][] {
  if (digests.length === 0) throw new Error("merkle: a batch must contain at least one finding");
  const out: string[][] = [digests.map(leafHash)];
  for (;;) {
    const level = out[out.length - 1]!;
    if (level.length === 1) return out;
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      // An odd tail is promoted, never paired with itself.
      next.push(i + 1 < level.length ? nodeHash(level[i]!, level[i + 1]!) : level[i]!);
    }
    out.push(next);
  }
}

export function merkleRoot(digests: readonly string[]): string {
  const ls = levels(digests);
  return ls[ls.length - 1]![0]!;
}

export type ProofStep = {
  /** Which side the sibling sits on. */
  readonly position: "left" | "right";
  readonly hash: string;
};

/** The sibling path from one finding up to the root. */
export function merkleProof(digests: readonly string[], index: number): ProofStep[] {
  if (!Number.isInteger(index) || index < 0 || index >= digests.length) {
    throw new Error(`merkle: no finding at index ${index} of ${digests.length}`);
  }
  const proof: ProofStep[] = [];
  let i = index;
  const ls = levels(digests);
  for (const level of ls.slice(0, -1)) {
    const sibling = i % 2 === 0 ? i + 1 : i - 1;
    if (sibling < level.length) {
      proof.push({ position: i % 2 === 0 ? "right" : "left", hash: level[sibling]! });
    }
    i = Math.floor(i / 2);
  }
  return proof;
}

/** The root that a finding and its proof lead to. */
export function rootFromProof(blueprintDigestHex: string, proof: readonly ProofStep[]): string {
  let acc = leafHash(blueprintDigestHex);
  for (const step of proof) {
    if (!/^[0-9a-f]{96}$/.test(step.hash)) {
      throw new Error("merkle: a proof hash must be 96 lowercase hex characters");
    }
    if (step.position === "left") acc = nodeHash(step.hash, acc);
    else if (step.position === "right") acc = nodeHash(acc, step.hash);
    else throw new Error(`merkle: a proof step must be left or right, got ${String(step.position)}`);
  }
  return acc;
}

/**
 * Whether a finding really belongs to a batch the network timestamped.
 *
 * This is the whole point of batching: a third party takes the root off the
 * topic, the blueprint from the API, the proof from `/api/proof`, and checks
 * membership without trusting Fallow for any of it.
 */
export function verifyInclusion(
  blueprintDigestHex: string,
  proof: readonly ProofStep[],
  root: string,
): boolean {
  try {
    return rootFromProof(blueprintDigestHex, proof) === root;
  } catch {
    return false;
  }
}
