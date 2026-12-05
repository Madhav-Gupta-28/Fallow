"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/**
 * The box you type an id into.
 *
 * This was a server action, and that is why clicking "Survey it" appeared to
 * do nothing. A server action posts to the server, runs, and only then
 * returns a redirect — so the navigation, and with it `loading.tsx`, does not
 * begin until that round trip is already over. The whole wait happened with
 * no feedback at all, on a page that looked finished. The scan itself was
 * never the slow part; it answers in under half a second.
 *
 * Navigating on the client instead means the loading state is on screen in
 * the same frame as the click, and `useTransition` keeps the button honest
 * about the fact that something is happening.
 *
 * This used to end "the scan itself was never the slow part; it answers in
 * under half a second", which was measured on one warm account and is not
 * true in general. Timed against production across account sizes, a fresh
 * survey is one to three seconds, and `/scan/0.0.98` took **41 seconds**
 * until the account read stopped asking for 25 embedded transactions it never
 * looked at. It is 1.7 seconds now. The loading state is doing real work, so
 * it is built to be read rather than to fill a gap nobody notices.
 */
export function SurveyForm({ placeholder }: { placeholder: string }) {
  const router = useRouter();
  const [value, setValue] = useState(placeholder);
  const [pending, start] = useTransition();
  const [empty, setEmpty] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const raw = value.trim();
    if (raw.length === 0) {
      setEmpty(true);
      return;
    }
    setEmpty(false);
    start(() => router.push(`/scan/${encodeURIComponent(raw)}`));
  }

  return (
    <>
      <form
        onSubmit={submit}
        style={{ display: "flex", gap: "0.9rem", flexWrap: "wrap", alignItems: "center", marginTop: "1.6rem" }}
      >
        <input
          className="blank"
          name="id"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          aria-label="Hedera account, token, contract or topic id"
          style={{ fontSize: "1.4rem", minWidth: "14ch" }}
        />
        <button className="btn btn-ink" type="submit" disabled={pending}>
          {pending ? "Reading…" : "Survey it"}
        </button>
      </form>
      <p className="label muted" style={{ marginTop: "0.8rem", color: empty ? "var(--seal)" : undefined }}>
        {empty ? "TYPE AN ID — LIKE 0.0.8428337" : "NO WALLET NEEDED · NOTHING IS SIGNED"}
      </p>
    </>
  );
}
