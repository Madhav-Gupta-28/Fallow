/**
 * Paying with an injected wallet.
 *
 * HashPack calls this deployment a malicious dApp, and the two causes that
 * were ours — an identity that changed with the hostname, and an icon that
 * 404'd — did not change its mind. The reason is not this site. HashPack
 * reads Blockaid, and Blockaid returns DRAINER / CRITICAL for every
 * `*.vercel.app` subdomain measured: this one, a competitor's, Vercel's own
 * `ai-sdk.vercel.app`, and one invented for the test that has never been
 * registered and serves 404. The bare apex comes back clean, so it is a
 * wildcard over the subdomains rather than a reputation anyone earned.
 *
 * An injected wallet never asks. It talks to Hedera's EVM, so a Hedera
 * wallet's dApp list is not consulted at all, and that door is open here
 * because Fallow's payment is not a contract call or anything exotic — it is
 * sending HBAR to an account, and on the EVM that is a plain value transfer.
 *
 * It opens for the payment only. The staking fix is a native
 * CRYPTOUPDATEACCOUNT, and the precompile that would expose it to the EVM
 * (HIP-1522 at 0x16a) is not live on mainnet: `stakeToNode` returns empty,
 * exactly like an invented selector, while `hbarAllowance` reverts because it
 * is recognised. So an injected wallet can buy a scan and cannot sign a fix.
 *
 * Verified against mainnet before any of this was written: Hashio answers on
 * chain 295, the agent's EVM address `0xaa1a74…8d26` reports exactly the
 * balance the mirror node reports for 0.0.10975841 (312,599,734 tinybar), and
 * an EVM transaction hash resolves through `/contracts/results/{hash}` to a
 * consensus timestamp and from there to the full Hedera transaction with its
 * transfer list. So a payment made this way is checkable by exactly the rule
 * every other payment is checked by.
 *
 * No library. EIP-6963 is a pair of window events and the rest is EIP-1193,
 * and a wallet connection that pulls in a megabyte is its own kind of
 * untrustworthy.
 */

/** Hedera mainnet, as an EVM wallet needs it described. */
export const HEDERA_MAINNET = {
  chainIdHex: "0x127", // 295
  chainName: "Hedera Mainnet",
  nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
  rpcUrls: ["https://mainnet.hashio.io/api"],
  blockExplorerUrls: ["https://hashscan.io/mainnet"],
} as const;

/**
 * Hedera's EVM counts HBAR in 18 decimals while the ledger counts tinybar in
 * 8, so one tinybar is ten billion weibar. Getting this wrong by a factor of
 * 10^10 either underpays by everything or overpays by everything, which is
 * why it is a named constant and not an inline literal.
 */
const WEIBAR_PER_TINYBAR = 10n ** 10n;

export type Eip1193 = {
  request(a: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, handler: (...args: unknown[]) => void): void;
};

export type InjectedWallet = {
  readonly uuid: string;
  readonly name: string;
  readonly icon: string;
  readonly provider: Eip1193;
};

/**
 * Every wallet the browser announces.
 *
 * Wallets that were already loaded answer the request event; ones that load
 * later announce themselves unprompted, which the listener catches. The
 * caller gets a cleanup function because a page that keeps listening after
 * it is gone collects wallets nobody asked for.
 */
/**
 * Wallets not offered here, and the order of the ones that are.
 *
 * HashPack announces itself as an EVM provider and so turns up in this row
 * uninvited. It is the one wallet that reads Blockaid, which returns DRAINER
 * for every `*.vercel.app` subdomain — including ones that have never been
 * registered — so offering it here is offering a dead end. It stays reachable
 * through WalletConnect for anyone who insists; it is not advertised.
 *
 * The order is a preference, not a filter: a wallet nobody listed still
 * appears, just after the ones that are known to work.
 */
const NOT_OFFERED = ["hashpack"];
const PREFERRED = ["rabby", "okx", "metamask"];

const rank = (name: string) => {
  const n = name.toLowerCase();
  const i = PREFERRED.findIndex((p) => n.includes(p));
  return i === -1 ? PREFERRED.length : i;
};

export function discover(onFound: (wallets: InjectedWallet[]) => void): () => void {
  const seen = new Map<string, InjectedWallet>();
  const onAnnounce = (e: Event) => {
    const d = (e as CustomEvent<{ info?: { uuid?: string; name?: string; icon?: string }; provider?: Eip1193 }>).detail;
    const uuid = d?.info?.uuid;
    if (!uuid || !d.provider || seen.has(uuid)) return;
    const name = d.info?.name ?? "Wallet";
    if (NOT_OFFERED.some((b) => name.toLowerCase().includes(b))) return;
    seen.set(uuid, { uuid, name, icon: d.info?.icon ?? "", provider: d.provider });
    onFound([...seen.values()].sort((a, b) => rank(a.name) - rank(b.name)));
  };
  window.addEventListener("eip6963:announceProvider", onAnnounce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  return () => window.removeEventListener("eip6963:announceProvider", onAnnounce);
}

export class WalletRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WalletRefused";
  }
}

const refusal = (err: unknown, fallback: string) => {
  const e = err as { code?: number; message?: string };
  if (e?.code === 4001) return new WalletRefused("You declined that in your wallet.");
  return new WalletRefused(e?.message ?? fallback);
};

/** Ask for an address. This signs nothing and moves nothing. */
export async function connect(w: InjectedWallet): Promise<string> {
  try {
    const accounts = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
    const address = accounts?.[0];
    if (!address) throw new WalletRefused("That wallet connected but offered no address.");
    return address;
  } catch (err) {
    throw refusal(err, "that wallet refused the connection");
  }
}

/**
 * Put the wallet on Hedera mainnet, adding the network if it has never seen it.
 *
 * 4902 is the agreed code for "I do not know this chain", and it is the
 * expected answer the first time rather than a failure: most wallets ship
 * knowing Ethereum and little else.
 */
export async function ensureHedera(w: InjectedWallet): Promise<void> {
  try {
    await w.provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: HEDERA_MAINNET.chainIdHex }],
    });
    return;
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code !== 4902) throw refusal(err, "that wallet would not switch to Hedera");
  }
  try {
    await w.provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: HEDERA_MAINNET.chainIdHex,
          chainName: HEDERA_MAINNET.chainName,
          nativeCurrency: HEDERA_MAINNET.nativeCurrency,
          rpcUrls: [...HEDERA_MAINNET.rpcUrls],
          blockExplorerUrls: [...HEDERA_MAINNET.blockExplorerUrls],
        },
      ],
    });
  } catch (err) {
    throw refusal(err, "that wallet would not add Hedera mainnet");
  }
}

/**
 * Send HBAR, and return the EVM transaction hash.
 *
 * The hash is not a Hedera transaction id and no attempt is made here to turn
 * it into one. The server does that against the mirror node, because what the
 * payment actually did is a question for the chain and not for the page that
 * asked for it.
 */
export async function payTinybar(
  w: InjectedWallet,
  from: string,
  toEvmAddress: string,
  tinybar: bigint,
): Promise<string> {
  if (tinybar <= 0n) throw new WalletRefused("that is not a price");
  const value = "0x" + (tinybar * WEIBAR_PER_TINYBAR).toString(16);
  try {
    const hash = (await w.provider.request({
      method: "eth_sendTransaction",
      params: [{ from, to: toEvmAddress, value }],
    })) as string;
    if (typeof hash !== "string" || !hash.startsWith("0x")) {
      throw new WalletRefused("the wallet returned no transaction hash");
    }
    return hash;
  } catch (err) {
    throw refusal(err, "the wallet could not send that");
  }
}
