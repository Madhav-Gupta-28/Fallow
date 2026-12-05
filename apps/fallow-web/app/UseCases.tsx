/**
 * Who this is actually for.
 *
 * Every page said "your account", which is nobody in particular. Three
 * concrete readers, one line each — a person recognises themselves in a
 * sentence faster than in an argument.
 */
export function UseCases() {
  const rows = [
    ["A HOLDER", "HBAR sitting on a node that stopped paying, or on none at all."],
    ["A TREASURY", "Approvals signed for something finished months ago, still live."],
    ["AN AGENT", "Needs the same reading as data, and pays three cents for it."],
  ] as const;
  return (
    <div className="grid-2" style={{ marginTop: "1.1rem" }}>
      {rows.map(([who, what]) => (
        <div key={who}>
          <p className="label">{who}</p>
          <p style={{ margin: "0.5rem 0 0" }}>{what}</p>
        </div>
      ))}
    </div>
  );
}
