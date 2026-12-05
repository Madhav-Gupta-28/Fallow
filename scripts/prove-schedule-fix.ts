/**
 * Prove a browser wallet can apply a Hedera staking fix. Run on mainnet.
 *
 *   pnpm prove:schedule
 *
 * **The problem.** Fallow's fix is a native CRYPTOUPDATEACCOUNT. The
 * precompile that would expose staking to the EVM — HIP-1522 at 0x16a — is
 * not on mainnet: `eth_getCode` returns `0x` and a call to `stakeToNode`
 * returns empty rather than reverting, while the live HTS precompile at
 * 0x167 returns code `0xfe` and reverts on a bad selector. So an injected
 * wallet could buy a reading and could not sign a fix, and the only wallets
 * that could were Hedera-native ones — one of which, HashPack, reads
 * Blockaid, which calls every *.vercel.app subdomain a drainer.
 *
 * **The route around it.** A fix does not have to be signed directly. It can
 * be SCHEDULED, and the holder can then authorise the schedule through the
 * Hedera Schedule Service at 0x16b, which is live. Two things had to be true
 * and neither was documented as true:
 *
 *   1. AccountUpdate must be schedulable. The docs list it as of release
 *      0.57; this script confirms it against mainnet.
 *   2. `authorizeSchedule(address)` must work for an externally owned
 *      account. The docs describe it as signing "with a ContractKey using
 *      the format 0.0.<ContractId of the calling contract>" and "allows
 *      contracts to sign schedule transactions", which reads as
 *      contract-only — and at the time of writing it had been called
 *      ZERO times on mainnet, so there was no precedent either way.
 *
 * **The measured answer.** It works. Run on 2026-12-05:
 *
 *   ScheduleCreate        0.0.10978417   SUCCESS, 22,524,889 tinybar
 *   authorizeSchedule     from EOA 0x33ABE7cc…327F, 36,512 gas, SUCCESS
 *   precompile returned   0x16 = 22 = SUCCESS
 *   schedule executed     1796493058.977831109
 *   0.0.10975892          staked_node_id null -> 43
 *
 * The holder sends one ordinary EVM transaction. No `eth_sign`, no blind
 * signing, no Hedera wallet, no Blockaid warning. And the schedule's
 * `transaction_body` is public on the mirror node before they authorise it,
 * so they can read exactly what they are agreeing to rather than trust us.
 *
 * **Why not `signSchedule` instead.** It is the function the only four
 * mainnet callers used, and it is closed to Rabby. Its signature map needs a
 * raw secp256k1 signature, and the preimage was recovered from one of those
 * real mainnet calls by trying candidates against the published public key:
 * it is keccak256(shard:u64 ‖ realm:u64 ‖ scheduleNum:u64), signed with no
 * EIP-191 prefix. That is `eth_sign`, which Rabby and MetaMask disable.
 * EIP-191 was tested explicitly and does not match.
 */
import { AccountId, AccountUpdateTransaction, Client, Hbar, PrivateKey, ScheduleCreateTransaction } from "@hiero-ledger/sdk";

const AGENT = process.env["FALLOW_AGENT_ACCOUNT"];
const SUBJECT = process.env["FALLOW_BUYER_ACCOUNT"];
const AGENT_KEY = process.env["FALLOW_AGENT_KEY"];
if (!AGENT || !SUBJECT || !AGENT_KEY) {
  throw new Error("FALLOW_AGENT_ACCOUNT, FALLOW_BUYER_ACCOUNT and FALLOW_AGENT_KEY must be set");
}
const node = Number(process.argv[2] ?? "43");

const raw = AGENT_KEY.trim().replace(/^0x/i, "");
const key = raw.toLowerCase().startsWith("302")
  ? PrivateKey.fromStringDer(raw)
  : PrivateKey.fromStringECDSA(raw);

const client = Client.forMainnet().setOperator(AccountId.fromString(AGENT), key);
try {
  /*
   * The inner transaction is exactly the fix /api/fix already builds. It is
   * scheduled rather than handed over as bytes, so that the one signature it
   * still needs can come from an EVM wallet.
   *
   * No admin key is set, on purpose. An admin key would let Fallow delete
   * the schedule, and a schedule Fallow cannot touch is a better promise
   * than one it can. An unsigned schedule simply expires.
   */
  const inner = new AccountUpdateTransaction()
    .setAccountId(AccountId.fromString(SUBJECT))
    .setStakedNodeId(node)
    .setTransactionMemo("fallow:fix:unstaked (scheduled)");

  const tx = await new ScheduleCreateTransaction()
    .setScheduledTransaction(inner)
    .setScheduleMemo(`fallow fix for ${SUBJECT}`)
    .setMaxTransactionFee(new Hbar(2))
    .execute(client);

  const receipt = await tx.getReceipt(client);
  const id = receipt.scheduleId;
  if (!id) throw new Error("no schedule id in the receipt");
  const num = BigInt(id.num.toString());

  console.log("schedule      ", id.toString());
  console.log("long-zero     ", "0x" + num.toString(16).padStart(40, "0"));
  console.log("inspect it    ", `https://hashscan.io/mainnet/schedule/${id.toString()}`);
  console.log("");
  console.log("Now, from the holder's own browser wallet on chain 295, one call:");
  console.log("  to       0x000000000000000000000000000000000000016b");
  console.log("  data     0xf0637961" + num.toString(16).padStart(64, "0"));
  console.log("  gas      ~40,000");
  console.log("");
  console.log("Hedera executes the fix when that authorisation lands.");
} finally {
  client.close();
}
