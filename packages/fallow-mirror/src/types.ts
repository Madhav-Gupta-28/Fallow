/**
 * What a Hedera ID turns out to be.
 *
 * Note that a contract is also an account: a contract answers both /contracts
 * and /accounts on the mirror node. That overlap is why detection order is
 * fixed rather than arbitrary. See ARCHITECTURE.md section 3.7.
 */
export type Kind = "account" | "token" | "nft" | "contract" | "topic";

/** A Hedera entity id, e.g. "0.0.8428337". */
export const HEDERA_ENTITY_ID_REGEX = /^\d{1,10}\.\d{1,10}\.\d{1,19}$/;

/** A 20-byte EVM address, e.g. "0x0000...". */
export const EVM_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;

/** The public mainnet mirror node. Free, unmetered, and needs no key. */
export const MAINNET_MIRROR = "https://mainnet-public.mirrornode.hedera.com/api/v1";
export const TESTNET_MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

/** Raised when an id is not a Hedera id at all. */
export class BadId extends Error {
  readonly id: string;
  constructor(id: string) {
    super(`not a Hedera id: ${JSON.stringify(id)}`);
    this.name = "BadId";
    this.id = id;
  }
}

/**
 * Raised when an id is well formed but is not something Fallow scans.
 *
 * Schedule ids and file ids share the 0.0.N shape and answer none of the four
 * endpoints, so they land here. The UI renders this as "a valid Hedera id, but
 * not something Fallow scans" rather than as an error.
 */
export class NotScannable extends Error {
  readonly id: string;
  constructor(id: string) {
    super(`${id} is a valid Hedera id but is not an account, token, contract or topic`);
    this.name = "NotScannable";
    this.id = id;
  }
}

/**
 * Raised when the mirror node rejects a request as malformed.
 *
 * This is never retried. `transactions=false` is valid on /accounts/{id} and a
 * 400 on /accounts, and treating that 400 as transient makes a crawler sleep
 * instead of fail — which looks like rate limiting and is not.
 * See ARCHITECTURE.md section 3.13 item 1.
 */
export class MalformedRequest extends Error {
  readonly path: string;
  constructor(path: string, body: string) {
    super(`mirror node rejected ${path} as malformed: ${body.slice(0, 200)}`);
    this.name = "MalformedRequest";
    this.path = path;
  }
}
