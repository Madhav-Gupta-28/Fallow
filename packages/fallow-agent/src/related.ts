import type { MirrorClient } from "@fallow/mirror";

/**
 * Which accounts the chain can show are Fallow's own, and which it cannot.
 *
 * `FALLOW_SELF_ACCOUNTS` is a hand-written list, and a hand-written list is
 * only as honest as whoever typed it. Since the one figure that must never
 * flatter us is "revenue from counterparties other than the builder", the
 * list deserves evidence rather than trust.
 *
 * Three relationships, and they are **not** equally strong:
 *
 * - **Same public key.** Definitive. Two accounts with one key have one
 *   controller; there is nothing to argue about. `GET /accounts?account.
 *   publickey=…` answers this directly.
 * - **Created by us.** Definitive enough. If the agent paid the
 *   `CRYPTOCREATEACCOUNT` that made an account, we made it.
 * - **Credited us.** **Not evidence of common control at all**, and treating
 *   it as such would be a bug in the other direction: every customer credits
 *   us, so "has paid us" cannot mean "is us". It is reported as a flag for a
 *   human to judge, because the account somebody funds an agent *from* is very
 *   often their own — so it probably belongs on the list, decided by a person
 *   rather than inferred by this function.
 *
 * Nothing here can detect an unrelated-looking account whose key the builder
 * happens to hold. No on-chain check can. That is exactly why the declared
 * list exists and why `/books` publishes it: the claim rests on a statement a
 * reader can see and disbelieve, not on a derivation pretending to be proof.
 */

export type Relationship = "same-key" | "created-by-us" | "has-credited-us";

export type RelatedAccount = {
  readonly account: string;
  readonly relationships: readonly Relationship[];
  /** True when the chain proves common control rather than merely suggesting it. */
  readonly proven: boolean;
  /** True when it is already declared in FALLOW_SELF_ACCOUNTS. */
  readonly declared: boolean;
};

export type RelatedScan = {
  readonly agent: string;
  readonly declared: readonly string[];
  readonly found: readonly RelatedAccount[];
  /** Proven-related accounts that the declared list is missing. A real problem. */
  readonly undeclaredProven: readonly string[];
  /** Accounts that merely paid us and are not declared. Expected, and fine. */
  readonly payersNotDeclared: readonly string[];
};

export async function scanRelated(
  mirror: MirrorClient,
  agent: string,
  declared: ReadonlySet<string>,
): Promise<RelatedScan> {
  const rel = new Map<string, Set<Relationship>>();
  const add = (acct: string, r: Relationship) => {
    if (!acct || acct === agent) return;
    const set = rel.get(acct) ?? new Set<Relationship>();
    set.add(r);
    rel.set(acct, set);
  };

  // 1. Same public key: definitive.
  const me = await mirror.get<{ key?: { key?: string } }>(`/accounts/${agent}?limit=1`);
  const pub = me?.key?.key;
  if (pub) {
    const sharing = await mirror.get<{ accounts?: { account?: string }[] }>(
      `/accounts?account.publickey=${pub}&limit=100`,
    );
    for (const a of sharing?.accounts ?? []) add(a.account ?? "", "same-key");
  }

  // 2. Accounts the agent created: the receipt's entity_id is the new account.
  const creates = await mirror.paginate<{ entity_id?: string; transaction_id?: string; result?: string }>(
    `/transactions?account.id=${agent}&limit=100&order=desc&transactiontype=cryptocreateaccount`,
    "transactions",
    5,
  );
  for (const t of creates.items) {
    if (t.result !== "SUCCESS") continue;
    if (!(t.transaction_id ?? "").startsWith(`${agent}-`)) continue;
    add(t.entity_id ?? "", "created-by-us");
  }

  // 3. Accounts that credited us: a flag, never a verdict.
  //
  // NOT filtered to `cryptotransfer`. The transfer that funds a hollow account
  // arrives as an `ethereumtransaction` to its EVM alias — which is how this
  // agent was funded — and filtering by type missed the single most important
  // related account there is: the wallet the operator paid in from. Scanning
  // every type and reading the transfer lists catches all of them.
  const transfers = await mirror.paginate<{
    transfers?: { account?: string; amount?: number | string }[];
    result?: string;
    nonce?: number;
  }>(
    `/transactions?account.id=${agent}&limit=100&order=desc`,
    "transactions",
    5,
  );
  for (const t of transfers.items) {
    if (t.result !== "SUCCESS" || Number(t.nonce ?? 0) !== 0) continue;
    const list = t.transfers ?? [];
    const credit = list
      .filter((x) => x.account === agent)
      .reduce((a, x) => a + BigInt(Math.trunc(Number(x.amount ?? 0))), 0n);
    if (credit <= 0n) continue;
    // An exact match identifies the payer cleanly, as on an x402 settlement.
    // A funding transfer also pays fees out of the same debit, so the debit is
    // LARGER than our credit: the biggest single debit is then the payer.
    const exact = list.find(
      (x) => x.account !== agent && BigInt(Math.trunc(Number(x.amount ?? 0))) === -credit,
    )?.account;
    const biggestDebit = list
      .filter((x) => x.account !== agent && Number(x.amount ?? 0) < 0)
      .sort((a, b) => Number(a.amount ?? 0) - Number(b.amount ?? 0))[0]?.account;
    add(exact ?? biggestDebit ?? "", "has-credited-us");
  }

  const PROVING: ReadonlySet<Relationship> = new Set<Relationship>(["same-key", "created-by-us"]);
  const found: RelatedAccount[] = [...rel.entries()]
    .map(([account, set]) => {
      const relationships = [...set].sort();
      return {
        account,
        relationships,
        proven: relationships.some((r) => PROVING.has(r)),
        declared: declared.has(account),
      };
    })
    .sort((a, b) => a.account.localeCompare(b.account));

  return {
    agent,
    declared: [...declared].sort(),
    found,
    undeclaredProven: found.filter((f) => f.proven && !f.declared).map((f) => f.account),
    payersNotDeclared: found
      .filter((f) => !f.proven && !f.declared)
      .map((f) => f.account),
  };
}
