import { useMemo } from "react";
import { diffLines } from "@/lib/diff";

/** What changes between two texts, with unchanged lines far from a change left out. */
export function DiffView({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => withoutFarLines(before === "" ? diffLines("", after).filter((l) => l.type === "added") : diffLines(before, after)), [before, after]);
  return (
    <div className="ai-preview ai-diff">
      {lines.map((line, i) =>
        line ? (
          <div key={i} className={`diff-line is-${line.type}`}>
            <span className="diff-sign">{line.type === "added" ? "+" : line.type === "removed" ? "−" : ""}</span>
            <span>{line.text || " "}</span>
          </div>
        ) : (
          <div key={i} className="ai-gap">
            ⋯
          </div>
        ),
      )}
    </div>
  );
}

/** null marks a gap. */
function withoutFarLines<T extends { type: string }>(lines: T[], around = 2): (T | null)[] {
  const near = new Set<number>();
  lines.forEach((line, i) => {
    if (line.type !== "same") for (let j = i - around; j <= i + around; j++) near.add(j);
  });
  return lines.flatMap((line, i) => (near.has(i) ? [line] : i === 0 || near.has(i - 1) ? [null] : []));
}
