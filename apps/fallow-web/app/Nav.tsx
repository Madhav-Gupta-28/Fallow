"use client";

import Link from "next/link";

import { usePathname } from "next/navigation";

/**
 * The register's contents page.
 *
 * `aria-current` marks the page you are on, and the highlighter follows it —
 * one rule in CSS rather than a prop threaded through five layouts, and a
 * screen reader is told the same thing the highlighter says.
 */
const PAGES: ReadonlyArray<readonly [string, string]> = [
  ["/", "survey"],
  ["/watch", "watch"],
  ["/checks", "what it checks"],
  ["/how", "how it works"],
  ["/books", "its books"],
];

export function Nav() {
  const path = usePathname();
  const here = (href: string) => (href === "/" ? path === "/" || path.startsWith("/scan") : path.startsWith(href));

  return (
    <nav className="nav">
      {PAGES.map(([href, label]) => (
        <Link key={href} href={href} aria-current={here(href) ? "page" : undefined}>
          {label}
        </Link>
      ))}
      <span className="spacer" />
      <a href="https://hashscan.io/mainnet/topic/0.0.10975851">the topic ↗</a>
    </nav>
  );
}
