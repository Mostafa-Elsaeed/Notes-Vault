import { pad } from "@/lib/days";
import { basename, join, key } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

/** What can have a note of its own in the calendar. */
export type Period = "day" | "month";

interface PeriodKind {
  /** As in "daily note". */
  word: string;
  /** Its folder, format and template. Those of daily notes are Obsidian's own. */
  settings: string;
  format: string;
  /** What its name has to say. */
  parts: string[];
}

export const PERIODS: Record<Period, PeriodKind> = {
  day: { word: "daily", settings: ".obsidian/daily-notes.json", format: "YYYY-MM-DD", parts: ["YYYY", "MM", "DD"] },
  month: { word: "monthly", settings: ".obsidian/monthly-notes.json", format: "YYYY-MM", parts: ["YYYY", "MM"] },
};

/**
 * Finds the note of a day or a month, as Obsidian's core plugin names it: a note with the date as its name that exists already,
 * or a new one in the folder that the settings give.
 *
 * @param settings The text of the settings file of the period.
 */
export function periodNotes(vault: Pick<VaultStore, "getMarkdownFiles">, settings: string, period: Period): (date: Date) => string {
  const kind = PERIODS[period];
  let options: { folder?: string; format?: string } = {};
  try {
    options = JSON.parse(settings) ?? {};
  } catch {
    /* damaged settings: use the defaults */
  }
  // A month with a day in its name would get a note for each day.
  const isUsable = !!options.format && /^(?:YYYY|MM|DD|[-_. /])+$/.test(options.format) && (kind.parts.includes("DD") || !options.format.includes("DD"));
  const format = isUsable ? options.format! : kind.format;
  const folder = (options.folder ?? "").replace(/^\/+|\/+$/g, "");
  // With a format such as YYYY/MM/DD, a note called "05" can be of any month: then only its own place counts.
  const nameIsDate = kind.parts.every((part) => basename(format).includes(part));

  const paths = new Map<string, string>();
  const names = new Map<string, string>();
  for (const { path } of vault.getMarkdownFiles()) {
    paths.set(key(path), path);
    const name = key(basename(path));
    const other = names.get(name);
    if (nameIsDate && (!other || path.length < other.length)) names.set(name, path);
  }
  return (date) => {
    const name = format.replaceAll("YYYY", String(date.getFullYear())).replaceAll("MM", pad(date.getMonth() + 1)).replaceAll("DD", pad(date.getDate()));
    const path = join(folder, `${name}.md`);
    return paths.get(key(path)) ?? names.get(key(basename(path))) ?? path;
  };
}
