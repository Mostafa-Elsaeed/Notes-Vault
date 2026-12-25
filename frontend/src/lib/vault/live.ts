import { ApiError, type VaultChange } from "@/lib/api";
import type { SaveQueue } from "./SaveQueue";
import type { VaultStore } from "./VaultStore";

// Keeps an open vault up to date with what other devices, sync and AI apps change.

/** The server says something every 15 seconds. After this long the connection is dead, even if the browser has not noticed. */
const SILENCE_MS = 40_000;
const MAX_WAIT_MS = 30_000;

/** Reads one JSON object per line; empty lines only show that the connection is alive. */
async function* readLines(body: ReadableStream<Uint8Array>, alive: () => void): AsyncGenerator<VaultChange> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    alive();
    const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
    pending = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line) as VaultChange;
  }
}

/**
 * Listens until the returned function is called. Only while the page is visible: it saves battery, and browsers allow few
 * connections to one server at a time.
 */
export function followVault(vault: VaultStore, saves: SaveQueue): () => void {
  let stopped = false;
  /** The state of the vault on the server that this app has. */
  let since = "";
  let failures = 0;
  let current: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = async () => {
    clearTimeout(timer);
    if (stopped || current || document.visibilityState !== "visible") return;
    const connection = new AbortController();
    current = connection;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => connection.abort(), SILENCE_MS);
    };
    let final = false;
    try {
      alive();
      const response = await fetch(`/api/vaults/${vault.id}/changes?since=${encodeURIComponent(since)}`, {
        credentials: "same-origin",
        cache: "no-store",
        signal: connection.signal,
      });
      if (!response.ok) throw new ApiError(response.status, response.statusText);
      // What could not be saved without a connection comes first, so it is merged with what others have changed.
      await saves.retry();
      for await (const change of readLines(response.body!, alive)) {
        if (connection.signal.aborted) break;
        await vault.receiveChanges(change, saves);
        since = change.at;
        failures = 0;
      }
    } catch (error) {
      if (!connection.signal.aborted) {
        failures++;
        // Signed out, or the vault is gone.
        final = error instanceof ApiError && [401, 403, 404].includes(error.status);
        if (!final) console.warn("Live updates were interrupted", error);
      }
    } finally {
      clearTimeout(watchdog);
      connection.abort();
      if (current === connection) current = null;
    }
    if (!final && !stopped) timer = setTimeout(() => void connect(), failures ? Math.min(MAX_WAIT_MS, 1000 * 2 ** (failures - 1)) : 200);
  };

  const onVisibility = () => {
    if (document.visibilityState === "visible") void connect();
    else current?.abort();
  };
  const onOnline = () => {
    failures = 0;
    void connect();
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
  void connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    current?.abort();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", onOnline);
  };
}

/** Saves a note. When another device was faster, both texts are brought together. */
export async function saveNote(vault: VaultStore, path: string, content: string, merge: (base: string, mine: string, theirs: string) => string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await vault.modify(path, content);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409) || attempt >= 3) throw error;
      const base = vault.cachedRead(path) ?? "";
      const version = vault.getEntry(path)?.version;
      let theirs: string;
      try {
        theirs = await vault.refresh(path);
      } catch (missing) {
        if (!(missing instanceof ApiError && missing.status === 404)) throw missing;
        // Deleted on another device while it was being changed here: the text is worth more.
        return vault.recreate(path, content);
      }
      if (vault.getEntry(path)?.version === version) throw error;
      // Its editor has the newest text, has merged it just now, and saves the result.
      if (vault.isEdited(path)) return;
      content = merge(base, content, theirs);
      if (content === theirs) return;
    }
  }
}
