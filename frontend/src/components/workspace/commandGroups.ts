import type { Command } from "./WorkspaceContext";

const GROUPS: [string, (c: Command) => boolean][] = [
  ["Plugins", (c) => !!c.fromPlugin],
  ["Writing", (c) => c.id.startsWith("editor:")],
  ["Tiles", (c) => /^tiles:(?!desk-|send-|bars)/.test(c.id)],
  ["Workspaces", (c) => /^tiles:(?!bars)/.test(c.id)],
  ["Notes and files", (c) => /^(?:file|file-explorer|board|pdf|publish|file-recovery|folder|clipper|voice|templates|workspace:edit)/.test(c.id)],
  ["App", () => true],
];
const ORDER = ["App", "Notes and files", "Writing", "Tiles", "Workspaces", "Plugins"];

/** Commands under the headings that lists of shortcuts have. */
export function groupCommands(commands: Command[]): { name: string; items: Command[] }[] {
  const found = new Map<string, Command[]>();
  for (const c of commands) {
    const group = GROUPS.find(([, is]) => is(c))![0];
    found.set(group, [...(found.get(group) ?? []), c]);
  }
  return ORDER.flatMap((name) => (found.has(name) ? [{ name, items: found.get(name)! }] : []));
}
