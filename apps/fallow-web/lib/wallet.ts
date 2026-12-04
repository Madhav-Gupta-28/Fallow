/**
 * Connecting a Hedera wallet, without the Hedera SDK.
 *
 * `@hashgraph/hedera-wallet-connect` would be the obvious dependency and it
 * cannot be used here: 2.1.3, the newest, peer-pins `@hiero-ledger/sdk`
 * 2.79.0 while `@x402/hedera` pins 2.90.1 exactly, and one install cannot
 * satisfy both.
 *
 * It turns out not to be needed. HIP-820 defines
 * `hedera_signAndExecuteTransaction` as taking a base64 `TransactionList`,
 * which is precisely what `Transaction.toBytes()` already produces, and what
 * `/api/fix/{id}` already returns. So the browser speaks the wallet protocol
 * directly over a generic WalletConnect client and never loads a Hedera
 * library at all.
 *
 * Everything here is imported dynamically, on the click that needs it. The
 * WalletConnect client is far larger than the rest of this site, and a
 * visitor who only wants to read what their account is losing should never
 * pay to download it.
 */

/**
 * The WalletConnect project id, in the source on purpose.
 *
 * This is not a secret and cannot be made into one. Every `NEXT_PUBLIC_`
 * value is inlined into the browser bundle — Vercel's own CLI warns that
 * they "can be seen by anyone visiting your site" — so a project id reaches
 * the public the moment the page loads, whatever it is stored in. Reown's
 * protection for it is a domain allowlist on their dashboard, not secrecy,
 * and that is the control to set.
 *
 * Keeping it here also removes a way for this to break quietly: a project id
 * that lives only in deployment settings can be saved empty, and the page
 * then renders a connect flow that cannot connect while every build looks
 * fine. That happened — twice — before this constant existed.
 *
 * The environment still wins where it is set, so a fork can use its own
 * without touching the code.
 */
const DEFAULT_WC_PROJECT_ID = "b6c75af80e2f9fdb9c0ea138d31913f5";

export const WC_PROJECT_ID =
  process.env.NEXT_PUBLIC_WC_PROJECT_ID || DEFAULT_WC_PROJECT_ID;

const NETWORK = process.env.NEXT_PUBLIC_HEDERA_NETWORK === "testnet" ? "testnet" : "mainnet";

/**
 * The one hostname this application calls itself, whatever it is served from.
 *
 * This used to say the host was deliberately NOT the `fallow-hedera` one,
 * reasoning that two wallets calling the deployment malicious meant a shared
 * list, and that such lists are built around a brand name on a free host.
 * That reasoning was wrong, and the measurement that settled it is worth
 * keeping: both wallets read Blockaid, and asking Blockaid directly through
 * MetaMask's dApp-scanning endpoint returns DRAINER / CRITICAL for every
 * `*.vercel.app` subdomain tried — this one, a competitor's, Vercel's own
 * `ai-sdk.vercel.app`, and a subdomain invented for the test that has never
 * been registered and serves 404. The bare `vercel.app` apex comes back
 * clean. A wildcard over the subdomains explains all of that; a brand-word
 * heuristic cannot explain a flag on a hostname nobody has ever owned.
 *
 * So the name buys nothing against the warning and is chosen for being the
 * better name. The fix is a hostname outside `*.vercel.app`, or a
 * false-positive review; until then the pairing offers wallets that do not
 * read Blockaid, and the unsigned bytes remain available to any tool.
 */
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://fallow-hedera.vercel.app";
export const CHAIN = `hedera:${NETWORK}` as const;

export type Session = {
  readonly topic: string;
  /** Plain Hedera id, e.g. "0.0.12345" — the CAIP prefix is stripped. */
  readonly accountId: string;
};

type SignClient = {
  connect(a: unknown): Promise<{ uri?: string; approval: () => Promise<unknown> }>;
  request(a: unknown): Promise<unknown>;
  disconnect(a: unknown): Promise<unknown>;
  session: { keys: string[]; get(t: string): unknown };
};

let client: SignClient | null = null;

/** There is no wallet flow without a project id, and saying so beats failing later. */
export class NoProjectId extends Error {
  constructor() {
    super("No WalletConnect project id is configured for this deployment.");
    this.name = "NoProjectId";
  }
}

async function getClient(): Promise<SignClient> {
  if (client) return client;
  if (!WC_PROJECT_ID) throw new NoProjectId();
  /*
   * The constructor is not the default export, whatever the docs imply.
   *
   * `@walletconnect/sign-client` 2.17.2 ships CJS with no `exports` map, so
   * what `await import()` hands back depends on who is doing the interop.
   * Under Node ESM the namespace carries `SignClient` as a function and
   * `default.init` is undefined; a bundler may instead put the class on
   * `default.default`, or on `default` itself. Destructuring `{ default: X }`
   * and calling `X.init` — the shape every example shows — threw
   * "SignClient.init is not a function" and would have done so on the first
   * click of Connect, in a code path no build step and no type check can
   * reach.
   *
   * So the constructor is looked for rather than assumed, and if none of the
   * three shapes holds the failure says what it actually was.
   */
  const mod = (await import("@walletconnect/sign-client")) as unknown as {
    SignClient?: { init(a: unknown): Promise<unknown> };
    default?: { init?(a: unknown): Promise<unknown>; default?: { init(a: unknown): Promise<unknown> } };
  };
  const SignClientCtor =
    mod.SignClient ??
    mod.default?.default ??
    (typeof mod.default?.init === "function" ? (mod.default as { init(a: unknown): Promise<unknown> }) : undefined);
  if (!SignClientCtor) {
    throw new Error(
      "the WalletConnect client could not be found on the module — its export shape has changed",
    );
  }

  client = (await SignClientCtor.init({
    projectId: WC_PROJECT_ID,
    metadata: {
      name: "Fallow",
      description: "What your Hedera account is losing, and the transaction that fixes it.",
      // Pinned, never window.location.origin.
      //
      // A Vercel preview carries a hash subdomain — fallow-c8zj732dn-….vercel.app —
      // and declaring that as the dApp's identity is exactly the shape a
      // wallet's scanner is built to distrust: a wallet-connecting page on a
      // free host under a name nobody has seen before. The deployment can be
      // reached by several hostnames and the thing being identified is one
      // application, so it names itself the same way every time.
      url: SITE,
      // This used to point at a file that returned 404. A wallet shown a
      // broken icon for a dApp asking to connect has one more reason to
      // distrust it, and that reason was ours to remove.
      icons: [`${SITE}/icon.png`],
    },
  })) as unknown as SignClient;
  return client;
}

/** A CAIP-10 account ("hedera:mainnet:0.0.5") reduced to the id Hedera uses. */
const plainId = (caip: string) => caip.split(":").pop() ?? caip;

/** An existing session, if the wallet is still paired from a previous visit. */
export async function restore(): Promise<Session | null> {
  if (!WC_PROJECT_ID) return null;
  try {
    const c = await getClient();
    const topic = c.session.keys.at(-1);
    if (!topic) return null;
    const s = c.session.get(topic) as { namespaces?: Record<string, { accounts?: string[] }> };
    const account = s?.namespaces?.["hedera"]?.accounts?.[0];
    if (!account) return null;
    return { topic, accountId: plainId(account) };
  } catch {
    return null;
  }
}

/**
 * Open a pairing and wait for the wallet to approve it.
 *
 * `onUri` is handed the pairing URI as soon as it exists, so the caller can
 * show a QR code while this promise is still pending.
 */
export async function connect(onUri: (uri: string) => void): Promise<Session> {
  const c = await getClient();
  const { uri, approval } = await c.connect({
    requiredNamespaces: {
      hedera: {
        methods: ["hedera_signAndExecuteTransaction"],
        chains: [CHAIN],
        events: ["accountsChanged"],
      },
    },
  });
  if (uri) onUri(uri);

  const session = (await approval()) as {
    topic: string;
    namespaces?: Record<string, { accounts?: string[] }>;
  };
  const account = session.namespaces?.["hedera"]?.accounts?.[0];
  if (!account) throw new Error("The wallet approved the session but returned no Hedera account.");
  return { topic: session.topic, accountId: plainId(account) };
}

export async function disconnect(session: Session): Promise<void> {
  try {
    const c = await getClient();
    await c.disconnect({
      topic: session.topic,
      reason: { code: 6000, message: "User disconnected" },
    });
  } catch {
    // A session the relay has already dropped cannot be dropped again, and
    // failing to close something that is already closed is not worth an error.
  }
  client = null;
}

export type Signed = { readonly transactionId?: string; readonly raw: unknown };

/**
 * Hand the unsigned bytes to the wallet. The wallet signs and submits.
 *
 * This server never sees a signature and never holds a key: what comes back
 * is a receipt of something the wallet did, not something Fallow did.
 */
export async function signAndExecute(session: Session, transactionList: string): Promise<Signed> {
  const c = await getClient();
  const raw = await c.request({
    topic: session.topic,
    chainId: CHAIN,
    request: {
      method: "hedera_signAndExecuteTransaction",
      params: {
        signerAccountId: `${CHAIN}:${session.accountId}`,
        transactionList,
      },
    },
  });
  const r = raw as { transactionId?: string; response?: { transactionId?: string } };
  const transactionId = r?.transactionId ?? r?.response?.transactionId;
  return transactionId ? { transactionId, raw } : { raw };
}
