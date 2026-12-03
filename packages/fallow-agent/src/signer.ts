import {
  AccountId, AccountUpdateTransaction, Client, Hbar, PrivateKey,
  TopicCreateTransaction, TopicMessageSubmitTransaction,
  type TransactionResponse,
} from "@hiero-ledger/sdk";

/**
 * The only thing in Fallow that holds a key, and the only thing that writes.
 *
 * It is deliberately not a general signer. There is no method that takes
 * arbitrary bytes and signs them, and `stakeSelf` has no target parameter — it
 * can only ever update the agent's own account. So even a bug in the scan path
 * cannot turn this into a way to sign something on a holder's behalf: the
 * holder's key is not here, and the operations this class can perform are a
 * closed list of three.
 *
 * It is exported from `@fallow/agent/signer`, not from the package root, so
 * importing the books reader cannot pull a signer into scope by accident.
 *
 * It also only writes. Reading the agent's own balance belongs to the mirror
 * node, which is the read path for everything else in this project. That is
 * not only tidiness: `AccountBalanceQuery` was removed in `@hiero-ledger/sdk`
 * 2.90.1 and now throws *"no longer supported. Use ... the mirror node REST
 * API"*, so a signer that queried consensus for a balance would fail at
 * runtime. Three write operations, no reads.
 */

export type Network = "mainnet" | "testnet";

export type AgentSignerOptions = {
  readonly accountId: string;
  /** ECDSA or ED25519 private key. Never logged, never returned. */
  readonly privateKey: string;
  readonly network: Network;
  /** A ceiling on any single transaction, so a surprise fee cannot drain us. */
  readonly maxFeeHbar?: number;
};

export type Submitted = {
  readonly transactionId: string;
  /** What the network actually charged, in tinybar. Read, not estimated. */
  readonly feeTinybar: bigint;
};

export type TopicCreated = Submitted & { readonly topicId: string };

export type MessagePublished = Submitted & {
  readonly topicId: string;
  readonly sequenceNumber: number;
  readonly consensusTimestamp: string;
};

export class AgentSigner {
  readonly accountId: AccountId;
  readonly network: Network;
  readonly #key: PrivateKey;
  readonly #client: Client;
  readonly #maxFee: Hbar;

  constructor(opts: AgentSignerOptions) {
    this.accountId = AccountId.fromString(opts.accountId);
    this.network = opts.network;
    // fromStringDer handles both curves; an ECDSA hex key with or without 0x
    // is accepted by fromStringECDSA, so try the general parser first and fall
    // back rather than guessing from the string's shape.
    this.#key = parseKey(opts.privateKey);
    this.#client = opts.network === "mainnet" ? Client.forMainnet() : Client.forTestnet();
    this.#client.setOperator(this.accountId, this.#key);
    this.#maxFee = new Hbar(opts.maxFeeHbar ?? 2);
    this.#client.setDefaultMaxTransactionFee(this.#maxFee);
  }

  /** Build a signer from the environment. Throws rather than running keyless. */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): AgentSigner {
    const accountId = env["FALLOW_AGENT_ACCOUNT"];
    const privateKey = env["FALLOW_AGENT_KEY"];
    const network = (env["HEDERA_NETWORK"] ?? "testnet") as Network;
    if (!accountId) throw new Error("FALLOW_AGENT_ACCOUNT is not set");
    if (!privateKey) throw new Error("FALLOW_AGENT_KEY is not set");
    if (network !== "mainnet" && network !== "testnet") {
      throw new Error(`HEDERA_NETWORK must be mainnet or testnet, got ${network}`);
    }
    return new AgentSigner({ accountId, privateKey, network });
  }

  /**
   * Create the topic the books live on.
   *
   * **No submit key**, deliberately. A submit key would make this Fallow's
   * private log rather than a public record, and the replay already counts and
   * reports messages it cannot read. An admin key is set so the topic can be
   * updated, and the memo names what the topic is for.
   */
  async createTopic(memo: string): Promise<TopicCreated> {
    const tx = await new TopicCreateTransaction()
      .setTopicMemo(memo)
      .setAdminKey(this.#key.publicKey)
      .setMaxTransactionFee(this.#maxFee)
      .execute(this.#client);
    const receipt = await tx.getReceipt(this.#client);
    const topicId = receipt.topicId;
    if (!topicId) throw new Error("the topic was created but the receipt carried no topic id");
    return { topicId: topicId.toString(), ...(await cost(tx, this.#client)) };
  }

  /**
   * Publish one line to the topic.
   *
   * The line must already be a single encoded record under 1024 bytes, so that
   * it is one consensus entry with one sequence number. This refuses anything
   * longer rather than letting the SDK chunk it, because a chunked record
   * breaks the `finding_seq` a receipt points at.
   */
  async submitMessage(topicId: string, line: string): Promise<MessagePublished> {
    const bytes = Buffer.byteLength(line, "utf8");
    if (bytes > 1024) {
      throw new Error(
        `a record must be one consensus message: ${bytes} bytes exceeds 1024, and chunking ` +
        "would split it across sequence numbers",
      );
    }
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(topicId)
      .setMessage(line)
      .setMaxTransactionFee(this.#maxFee)
      .execute(this.#client);
    const receipt = await tx.getReceipt(this.#client);
    const seq = receipt.topicSequenceNumber;
    if (seq === null || seq === undefined) {
      throw new Error("the message was submitted but the receipt carried no sequence number");
    }
    const record = await tx.getRecord(this.#client);
    return {
      topicId,
      sequenceNumber: Number(seq.toString()),
      consensusTimestamp: record.consensusTimestamp.toString(),
      transactionId: tx.transactionId.toString(),
      feeTinybar: BigInt(record.transactionFee.toTinybars().toString()),
    };
  }

  /**
   * Stake the agent's OWN account to a node.
   *
   * There is no target parameter on purpose. This is the product applied to
   * itself, and it is also the narrowest possible write: the only account this
   * class can update is the one whose key it holds.
   */
  async stakeSelf(nodeId: number): Promise<Submitted> {
    if (!Number.isInteger(nodeId) || nodeId < 0) {
      throw new Error(`a node id must be a non-negative integer, got ${nodeId}`);
    }
    const tx = await new AccountUpdateTransaction()
      .setAccountId(this.accountId)
      .setStakedNodeId(nodeId)
      .setDeclineStakingReward(false)
      .setMaxTransactionFee(this.#maxFee)
      .execute(this.#client);
    await tx.getReceipt(this.#client);
    return cost(tx, this.#client);
  }

  close(): void {
    this.#client.close();
  }
}

/**
 * Parse a key by its shape, not by trying parsers until one stops throwing.
 *
 * Brute-forcing `fromStringDer` first makes the SDK print *"Consider using
 * fromStringECDSA() ... instead"* for every plain hex key, which is a warning
 * about the caller rather than the key. The shapes are unambiguous: a DER key
 * is hex beginning `302`, and a raw key is exactly 32 bytes of hex, which is
 * ECDSA for secp256k1 and ED25519 otherwise — so the curve has to be stated
 * rather than guessed when it is raw.
 */
function parseKey(raw: string): PrivateKey {
  const s = raw.trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]+$/.test(s)) {
    throw new Error("FALLOW_AGENT_KEY must be a hex-encoded private key");
  }
  if (s.toLowerCase().startsWith("302")) return PrivateKey.fromStringDer(s);
  if (s.length !== 64) {
    throw new Error(
      `FALLOW_AGENT_KEY is ${s.length} hex characters; a raw key is 64 and a DER key starts with 302`,
    );
  }
  // A raw 32-byte key gives no hint of its curve. ECDSA is Hedera's default
  // for new accounts and is what an 0x-prefixed key almost always is, so it is
  // tried first and ED25519 is the explicit fallback.
  try {
    return PrivateKey.fromStringECDSA(s);
  } catch {
    return PrivateKey.fromStringED25519(s);
  }
}

/** What the network charged, from the record rather than from an estimate. */
async function cost(tx: TransactionResponse, client: Client): Promise<Submitted> {
  const record = await tx.getRecord(client);
  return {
    transactionId: tx.transactionId.toString(),
    feeTinybar: BigInt(record.transactionFee.toTinybars().toString()),
  };
}
