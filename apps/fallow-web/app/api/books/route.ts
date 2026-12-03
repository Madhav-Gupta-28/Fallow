import { booksToJson, readBooks } from "@/lib/books";

export const dynamic = "force-dynamic";

/**
 * The agent's income statement, as JSON.
 *
 * Every number is a reduction over messages on the HCS topic, so a judge can
 * compute the same totals from the mirror node without this server running.
 * `qualifications` reports each of the track's five requirements as met or
 * unmet, derived from the topic rather than claimed.
 */
export async function GET() {
  try {
    return Response.json(booksToJson(await readBooks()), {
      headers: { "cache-control": "no-store" },
    });
  } catch (err) {
    return Response.json(
      { error: "books-unavailable", message: err instanceof Error ? err.message : String(err) },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
