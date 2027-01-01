import { type LinkCache, parseLinktext, parseMetadata } from "./metadata";

/** Written the same way, a link in one note always leads to the same file. */
export const pathIn = (link: LinkCache) => parseLinktext(link.link).path;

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
    const changed = /^!?\[\[/.test(original) ? original.replace(/^(!?\[\[)[^#|\]\\]*/, (_, start: string) => start + next) : original.replace(/\]\([^)#]*/, () => `](${inAddress(next)}`);
    lines[line] = lines[line].slice(0, col) + changed + lines[line].slice(col + original.length);
  }
  return lines.join("\n");
}
