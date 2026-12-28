import { pad } from "@/lib/days";
import { basename, join, key } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

export const DAILY_SETTINGS = ".obsidian/daily-notes.json";

/** The settings of Obsidian's daily notes, as text; the defaults when there are none. */
export const readDailySettings = (vault: VaultStore) => (vault.exists(DAILY_SETTINGS) ? vault.refresh(DAILY_SETTINGS).catch(() => "{}") : Promise.resolve("{}"));

/**
 * Finds the daily note of a day, as Obsidian's core plugin names it: a note with the date as its name that exists already, or
 * a new one in the folder that the plugin's settings give.
 *
 * @param settings The text of .obsidian/daily-notes.json.
 */
export function dailyNotes(vault: Pick<VaultStore, "getMarkdownFiles">, settings: string): (date: Date) => string {
  let options: { folder?: string; format?: string } = {};
  try {
    options = JSON.parse(settings) ?? {};
  } catch {
    /* damaged settings: use the defaults */
  }
  const format = options.format && /^(?:YYYY|MM|DD|[-_. /])+$/.test(options.format) ? options.format : "YYYY-MM-DD";
  const folder = (options.folder ?? "").replace(/^\/+|\/+$/g, "");
  // With a format such as YYYY/MM/DD, a note called "05" can be of any month: then only its own place counts.
  const nameIsDate = ["YYYY", "MM", "DD"].every((part) => basename(format).includes(part));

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
