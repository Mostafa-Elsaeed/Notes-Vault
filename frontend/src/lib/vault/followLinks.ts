// Links to a note, and formulas about its tables, go along when it gets another name or place.

import { changeNotes, notesIn } from "@/lib/otherNotes";
import type { SaveQueue } from "./SaveQueue";
import { editNote } from "./edit";
import { type LinkCache, parseLinktext, parseMetadata } from "./metadata";
import { isMarkdown, isSameOrInside, key } from "./paths";
import type { VaultStore } from "./VaultStore";

const linksOf = (vault: VaultStore, path: string): LinkCache[] => {
  const found = vault.getFileCache(path);
  return [...(found?.links ?? []), ...(found?.embeds ?? [])];
};
/** Written the same way, a link in one note always leads to the same file. */
const pathIn = (link: LinkCache) => parseLinktext(link.link).path;

/** A bracket would end the address of a Markdown link. */
const inAddress = (path: string) => encodeURI(path).replace(/[()#?]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);

/** The same text with other targets for its links. What a link shows and the heading it goes to stay. @param to Gets the target and the line it is in. Null leaves a link as it is. */
export function changeLinks(text: string, to: (path: string, line: string) => string | null): string {
  const { links, embeds } = parseMetadata(text);
  const lines = text.split("\n");
  // From the end, so that the places of those before stay right.
  const all = [...links, ...embeds].sort((a, b) => b.position.line - a.position.line || b.position.col - a.position.col);
  for (const link of all) {
    const { line, col } = link.position;
    const { original } = link;
    const next = pathIn(link) ? to(pathIn(link), lines[line]) : null;
    if (next === null || !lines[line].startsWith(original, col)) continue;
    const changed = /^!?\[\[/.test(original) ? original.replace(/^(!?\[\[)[^#|\]]*/, (_, start: string) => start + next) : original.replace(/\]\([^)#]*/, () => `](${inAddress(next)}`);
    lines[line] = lines[line].slice(0, col) + changed + lines[line].slice(col + original.length);
  }
  return lines.join("\n");
}

/** A box with a link: the line that shows a task which is a note. */
const TASK_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[.\]\s+\[\[/;

/**
 * Renames a file or folder, and changes the links that would lead to nothing, or to another file, afterwards.
 * @param isTask Whether a file is a task. The lines that show those are written together with the tasks: see tasks/listFile.ts.
 * @returns How many notes were changed, and those that could not be.
 */
export async function renameWithLinks(vault: VaultStore, saves: SaveQueue, from: string, to: string, isTask: (path: string) => boolean = () => false): Promise<{ changed: number; failed: string[] }> {
  const moved = (path: string) => (isSameOrInside(path, from) ? to + path.slice(from.length) : path);
  const before = vault.getMarkdownFiles().flatMap(({ path }) => {
    const written = [...linksOf(vault, path).map(pathIn), ...notesIn(vault.cachedRead(path) ?? "")].filter(Boolean);
    const targets = new Map(written.map((name) => [name, vault.getFirstLinkpathDest(name, path)?.path] as const));
    const tasks = new Set([...targets].flatMap(([written, target]) => (target && isTask(target) ? [written] : [])));
    return targets.size ? [{ path, targets, tasks }] : [];
  });
  await vault.rename(from, to);

  let changed = 0;
  const failed: string[] = [];
  for (const { path, targets, tasks } of before) {
    const source = moved(path);
    const wanted = new Map<string, string>();
    for (const [written, target] of targets) {
      if (!target) continue;
      const now = moved(target);
      const found = vault.getFirstLinkpathDest(written, source)?.path;
      if (found && key(found) === key(now)) continue;
      const text = vault.linkText(now, source);
      wanted.set(written, isMarkdown(now) && /\.md$/i.test(written) ? `${text}.md` : text);
    }
    if (!wanted.size) continue;
    try {
      if (await editNote(vault, saves, source, (text) => {
        const links = changeLinks(text, (written, line) => (tasks.has(written) && TASK_LINE.test(line) ? null : (wanted.get(written) ?? null)));
        const next = changeNotes(links, (written) => wanted.get(written) ?? null);
        return next === text ? null : next;
      })) changed++;
    } catch {
      // The others still get theirs.
      failed.push(source);
    }
  }
  return { changed, failed };
}
