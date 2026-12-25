import { api, type PageMode } from "@/lib/api";
import { join, parentOf, stem } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { type Article, fileName, toNote } from "./article";

const MAX_IMAGES = 100;
const AT_ONCE = 4;

export interface SavedClip {
  path: string;
  /** Images that could not be saved; the note still shows them from their site. */
  missing: number;
}

export async function saveClip(
  vault: VaultStore,
  article: Article,
  options: { title: string; folder: string; images: boolean; today: string },
  onProgress: (done: number, total: number) => void,
): Promise<SavedClip> {
  const { folder } = options;
  const notePath = vault.getAvailablePath(folder, fileName(options.title), "md");
  const saved = new Map<string, string>();
  const wanted = options.images ? article.images.slice(0, MAX_IMAGES) : [];

  try {
    if (wanted.length > 0) {
      const attachments = join(folder, "attachments");
      // Made first: images arriving together would each try to make it.
      if (!vault.exists(attachments)) await vault.createFolder(attachments);
      const queue = wanted.map((url, i) => ({ url, name: `${stem(notePath)} ${i + 1}` }));
      let done = 0;
      onProgress(0, wanted.length);
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (let next = queue.shift(); next; next = queue.shift()) {
            try {
              saved.set(next.url, vault.receiveFile(await api.clip.image(vault.id, { url: next.url, folder: attachments, name: next.name })).path);
            } catch {
              /* counted below */
            }
            onProgress(++done, wanted.length);
          }
        }),
      );
    }
    const { path } = await vault.create(notePath, toNote(article, options.title, options.today, saved));
    return { path, missing: options.images ? article.images.length - saved.size : 0 };
  } catch (e) {
    // Without its note an image is only clutter.
    for (const path of saved.values()) await vault.delete(path).catch(() => {});
    throw e;
  }
}

/** Folders to choose from, without the ones that only hold attachments. */
export function clipFolders(vault: VaultStore) {
  return vault
    .getVisibleEntries()
    .filter((e) => e.kind === "folder" && !vault.lockOf(e.path) && !/(^|\/)attachments$/i.test(e.path))
    .map((e) => e.path)
    .sort((a, b) => parentOf(a).localeCompare(parentOf(b)) || a.localeCompare(b));
}

/** Saves the whole page with its design, as one HTML file. */
export async function savePage(
  vault: VaultStore,
  url: string,
  options: { title: string; folder: string; view: PageMode },
): Promise<SavedClip> {
  const { file, missing } = await api.savedPages.create(vault.id, {
    url,
    folder: options.folder,
    name: fileName(options.title),
    view: options.view,
  });
  return { path: vault.receiveFile(file).path, missing };
}

export interface PageInfo {
  url: string;
  view: PageMode;
  /** ISO date and time */
  saved: string;
}

const MARKER = "<!-- Saved by Notes Vault: ";

/** What a saved page says about itself in the comment at its start; null for any other HTML file. */
export function parsePageInfo(start: string): PageInfo | null {
  const end = start.indexOf(" -->");
  if (!start.startsWith(MARKER) || end < 0) return null;
  try {
    const { url, view, saved } = JSON.parse(start.slice(MARKER.length, end)) as Partial<PageInfo>;
    // The file may come from anywhere, so its address is not trusted to be one.
    if (typeof url !== "string" || !/^https?:$/.test(new URL(url).protocol)) return null;
    return { url, view: view === "live" ? "live" : "saved", saved: typeof saved === "string" ? saved : "" };
  } catch {
    return null;
  }
}

/** Reads only the start of the file, which can be many megabytes. */
export async function readPageInfo(address: string, signal: AbortSignal): Promise<PageInfo | null> {
  const response = await fetch(address, { signal });
  if (!response.ok || !response.body) return null;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let start = "";
  while (start.length < 8192) {
    const { done, value } = await reader.read();
    if (done) break;
    start += value;
    if (start.includes(" -->")) break;
  }
  void reader.cancel().catch(() => {});
  return parsePageInfo(start);
}
