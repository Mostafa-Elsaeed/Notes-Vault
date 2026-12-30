"use client";

import { type Option, Select } from "@/components/ui/Select";
import { readRepeat, repeatLabel } from "@/lib/tasks/repeat";
import { REPEATS } from "@/lib/tasks/suggest";
import { useWorkspace } from "./WorkspaceContext";

const NONE = "none";
const ANOTHER = "another";

/** How often something comes back, for tasks and habits. @param none What it is called when no rule is chosen. Nothing when there must be one. */
export function RepeatSelect({ value, none, onChange }: { value: string | null; none?: string; onChange: (repeat: string | null) => void }) {
  const { askText, notice } = useWorkspace();
  const options: Option<string>[] = [
    ...(none ? [{ value: NONE, label: none }] : []),
    ...[...new Set([...REPEATS, ...(value ? [value] : [])])].map((r) => ({ value: r, label: repeatLabel(r) })),
    { value: ANOTHER, label: "Another…" },
  ];
  const choose = async (chosen: string) => {
    if (chosen !== ANOTHER) return onChange(chosen === NONE ? null : chosen);
    const text = await askText("Repeat", value ?? "", "How often? A length such as 45m, 1h30m or 1y1mo1d1h1m1s, or in words: every 2 weeks, every monday, every month on the 5th, every 3 days when done.");
    if (!text?.trim()) return;
    const repeat = readRepeat(text);
    if (repeat) onChange(repeat);
    else notice(`"${text}" is not understood. Write it like 45m, 1h30m, every 2 weeks, or every monday and friday.`);
  };
  return <Select aria-label="Repeat" value={value ?? NONE} options={options} onChange={(chosen) => void choose(chosen)} />;
}
