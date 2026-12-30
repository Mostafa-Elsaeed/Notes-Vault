// A vault in memory, for tests.

import { parseMetadata } from "@/lib/vault/metadata";

export function vaultOf(notes: Record<string, string>, locked = "", times: Record<string, number> = {}) {
  const metas = new Map<string, [string, ReturnType<typeof parseMetadata>]>();
  const vault = {
    getMarkdownFiles: () => Object.keys(notes).filter((path) => path.endsWith(".md")).map((path) => ({ path })),
    getFileCache: (path: string) => {
      if (metas.get(path)?.[0] !== notes[path]) metas.set(path, [notes[path], parseMetadata(notes[path])]);
      return metas.get(path)![1];
    },
    cachedRead: (path: string) => notes[path],
    lockOf: (path: string) => (locked && path.startsWith(locked) ? locked : null),
    getEntry: (path: string) => ({ mtime: times[path] ?? new Date(2026, 11, 28).getTime() }),
    getAvailablePath: (folder: string, name: string) => [`${folder}/${name}.md`, `${folder}/${name} 1.md`].find((p) => !(p in notes)),
    linkText: (path: string) => path.split("/").at(-1)!.slice(0, -3),
    delete: async (path: string) => void delete notes[path],
    rename: async (from: string, to: string) => {
      for (const path of Object.keys(notes).filter((p) => p === from || p.startsWith(`${from}/`))) {
        notes[to + path.slice(from.length)] = notes[path];
        delete notes[path];
      }
    },
    getAllEntries: () => Object.keys(notes).map((path) => ({ path })),
    exists: (path: string) => path in notes || Object.keys(notes).some((p) => p.startsWith(`${path}/`)),
    refresh: async (path: string) => notes[path],
    modify: async (path: string, text: string) => void (notes[path] = text),
    create: async (path: string, text: string) => void (notes[path] = text),
  };
  return { vault: vault as never, saves: { flush: async () => {} } as never };
}
