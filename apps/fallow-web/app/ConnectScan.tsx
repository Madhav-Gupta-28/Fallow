"use client";

import { useEffect, useState } from "react";

/**
 * Scan the account you are holding, without typing its id.
 *
 * This needs no library, no project registration and no signature. Wallets
 * announce themselves through EIP-6963 window events; asking the chosen one
 * for an address costs one `eth_requestAccounts`; and Fallow's detector
 * already resolves a 0x address to a Hedera id through the mirror node, so
 * connecting reduces to navigating. Nothing is signed and nothing is spent —
 * reading an account is a GET.
 *
 * **It will not find HashPack.** HashPack's own documentation offers
 * WalletConnect and does not mention an injected provider, so an EIP-6963
 * sweep reaches MetaMask and other EVM wallets pointed at Hedera, and not the
 * wallet most HBAR is actually held in. That is why this is offered beside
 * the box rather than instead of it, and why the fallback text says what to
 * do instead rather than just failing to appear.
 */

type Provider = {
  request(a: { method: string; params?: unknown[] }): Promise<unknown>;
};
type Detail = { info: { uuid: string; name: string; icon: string }; provider: Provider };

export function ConnectScan() {
  const [wallets, setWallets] = useState<Detail[]>([]);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);

  useEffect(() => {
    const seen = new Map<string, Detail>();
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<Detail>).detail;
      if (!d?.info?.uuid || seen.has(d.info.uuid)) return;
      seen.set(d.info.uuid, d);
      setWallets([...seen.values()]);
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    // Wallets that were already loaded answer this; ones that load later
    // announce themselves unprompted, which the listener above catches.
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    return () => window.removeEventListener("eip6963:announceProvider", onAnnounce);
  }, []);

  async function connect(w: Detail) {
    setBusy(true);
    setWhy(null);
    try {
      const accounts = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
      const address = accounts?.[0];
      if (!address) {
        setWhy("That wallet connected but offered no address.");
        setBusy(false);
        return;
      }
      // Straight to the scan. The detector resolves the 0x address against
      // the mirror node, so no chain switch and no Hedera library is needed.
      window.location.href = `/scan/${encodeURIComponent(address)}`;
    } catch (err) {
      const e = err as { code?: number; message?: string };
      setWhy(
        e?.code === 4001
          ? "You declined the connection, so nothing was read."
          : (e?.message ?? "That wallet refused the connection."),
      );
      setBusy(false);
    }
  }

  if (wallets.length === 0) {
    return (
      <p className="wstate" style={{ marginTop: "0.9rem" }}>
        No browser wallet announced itself. HashPack connects over WalletConnect rather than by
        injecting one, so paste your account id above — a scan never needs a wallet anyway.
      </p>
    );
  }

  return (
    <div style={{ marginTop: "1rem" }}>
      <div className="chips">
        <span>Or scan the account you hold</span>
        {wallets.map((w) => (
          <button
            key={w.info.uuid}
            className="chip-link"
            onClick={() => connect(w)}
            disabled={busy}
            type="button"
            style={{ cursor: busy ? "wait" : "pointer", display: "inline-flex", gap: "0.4rem", alignItems: "center" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {w.info.icon ? <img src={w.info.icon} alt="" width={14} height={14} /> : null}
            {busy ? "Connecting…" : w.info.name}
          </button>
        ))}
      </div>
      <p className="wstate" style={{ marginTop: "0.5rem" }}>
        Read-only. It asks your wallet for an address, resolves it to a Hedera id, and scans it.
        Nothing is signed.
      </p>
      {why ? <p className="wstate bad" style={{ marginTop: "0.4rem" }}>{why}</p> : null}
    </div>
  );
}
