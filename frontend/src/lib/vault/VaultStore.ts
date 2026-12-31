import { api, ApiError, type EntryStat, type FileContent, type VaultChange } from "@/lib/api";
import {
  decryptBytes,
  decryptText,
  encryptBytes,
  encryptText,
  isBeingRemoved,
  isEncryptedBytes,
  isEncryptedText,
  LOCK_FILE,
  makeLock,
  markRemoving,
  openLock,
} from "./crypto";
import { Events } from "./events";
import { runLimited } from "./limited";
import { parseLinktext, parseMetadata, type CachedMetadata } from "./metadata";
import type { SaveQueue } from "./SaveQueue";
import { moveIcons } from "@/lib/folderIcons";
import { inkedPdf, inkPath, isInk } from "@/lib/pdf/files";
import { basename, extension, isHidden, isInternal, isMarkdown, isSameOrInside, join, key, parentOf, stem } from "./paths";

export type { EntryStat };

/** Said when something needs a locked folder's files while it is locked. */
export class FolderLocked extends Error {
  constructor(folder: string) {
    super(`"${basename(folder)}" is locked. Unlock it first.`);
  }
}

/** Hidden folders that are still in use, as the files with settings say. */
export interface FoldersInUse {
  files: string[];
  read: (textOf: (file: string) => string) => string[];
  /** Called after something was renamed, so that the settings with its path follow. */
  follow?: (vault: VaultStore, from: string, to: string) => Promise<void>;
}
const NONE: FoldersInUse = { files: [], read: () => [] };

type Progress = (done: number, total: number) => void;

/**
 * Client-side view of one vault, modelled on Obsidian's `Vault` + `MetadataCache`:
 * - keeps the file tree and the text of every markdown note in memory,
 * - persists every change through the API,
 * - fires the same events Obsidian does ("create", "modify", "delete", "rename", "resolved").
 * React subscribes through `subscribe` / `getSnapshot` (useSyncExternalStore).
 */
export class VaultStore extends Events {
  private stats = new Map<string, EntryStat>();
  private contents = new Map<string, string>();
  private metadata = new Map<string, CachedMetadata>();
  private listeners = new Set<() => void>();
  private snapshot = 0;
  /** source path → target path → link count, like Obsidian's `metadataCache.resolvedLinks`. */
  resolvedLinks: Record<string, Record<string, number>> = {};
  unresolvedLinks: Record<string, Record<string, number>> = {};
  loaded = false;
  private usedFolders: string[] = [];
  /** Keys of the locked folders that are open now, by folder. Only ever in memory: closing or reloading the page locks them. */
  private keys = new Map<string, Uint8Array>();
  /** Folders about to be locked: closed on screen, while the last changes are still being saved. */
  private closing = new Set<string>();
  /** Decrypted pictures, as addresses the browser can show. "" while one is being loaded. */
  private pictures = new Map<string, string>();
  /** Notes that are open in an editor, and in how many. */
  private editors = new Map<string, number>();
  /** Writes that this app has started, and those the server has not answered yet. */
  private writes = 0;
  private unanswered = 0;
  private server = {
    write: this.counted(api.files.write),
    writeRaw: this.counted(api.files.writeRaw),
    createFolder: this.counted(api.files.createFolder),
    rename: this.counted(api.files.rename),
    remove: this.counted(api.files.remove),
  };

  constructor(
    public readonly id: string,
    public name: string,
    private readonly inUse = NONE,
  ) {
    super();
  }

  private counted<A extends unknown[], R>(call: (...args: A) => Promise<R>) {
    return async (...args: A) => {
      this.writes++;
      this.unanswered++;
      try {
        return await call(...args);
      } finally {
        this.unanswered--;
      }
    };
  }

  // ---------- React integration ----------

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.snapshot;

  private changed() {
    this.snapshot++;
    for (const fn of this.listeners) fn();
  }

  // ---------- loading ----------

  async load() {
    const entries = await api.files.list(this.id);
    this.stats = new Map(entries.map((e) => [key(e.path), e]));

    await this.readFoldersInUse();
    await this.loadNotes(entries.filter((e) => !this.lockOf(e.path)));

    this.rebuildLinks();
    this.loaded = true;
    this.changed();
    this.trigger("resolved");
  }

  private async loadNotes(entries: EntryStat[]) {
    const notes = entries.filter((e) => e.kind === "file" && isMarkdown(e.path) && !this.isUnused(e.path));
    await runLimited(notes, 6, async (e) => {
      const { content } = await this.fetchText(e.path);
      // Saved, renamed or deleted here while it was loading: this text is old already.
      if (this.getEntry(e.path)?.version !== e.version) return;
      this.contents.set(key(e.path), content);
      this.metadata.set(key(e.path), parseMetadata(content));
    });
  }

  // ---------- hidden folders ----------

  /** Hidden, and not one of the folders that are in use all the same. Its notes are not read. */
  private isUnused(path: string) {
    return isHidden(path) && !this.usedFolders.some((folder) => isSameOrInside(path, folder) && !isHidden(path.slice(folder.length + 1)));
  }

  private async readFoldersInUse() {
    const { files, read } = this.inUse;
    await Promise.all(files.filter((f) => this.exists(f)).map(async (f) => void this.contents.set(key(f), (await this.fetchText(f)).content)));
    this.usedFolders = read((f) => (this.exists(f) && this.contents.get(key(f))) || "{}");
  }

  private hasFoldersInUse(path: string) {
    return this.inUse.files.some((f) => key(f) === key(path));
  }

  /** After one of the files was written here. Notes in a folder that is in use from now on are read. */
  private async followFoldersInUse(path: string) {
    if (!this.hasFoldersInUse(path)) return;
    await this.readFoldersInUse();
    await this.loadNotes(this.getMarkdownFiles().filter((e) => !this.contents.has(key(e.path)) && !this.isClosed(e.path)));
  }

  // ---------- locked folders ----------

  /** The locked folder that a path is in (or is itself), open or not. */
  lockOf(path: string): string | null {
    const parts = path.split("/");
    for (let i = parts.length; i > 0; i--) {
      const folder = parts.slice(0, i).join("/");
      if (this.stats.has(key(join(folder, LOCK_FILE)))) return folder;
    }
    return null;
  }

  /** In a locked folder that is not open now. */
  isClosed(path: string) {
    const lock = this.lockOf(path);
    return lock !== null && (!this.keys.has(key(lock)) || this.closing.has(key(lock)));
  }

  hasOpenFolders() {
    return this.keys.size > this.closing.size;
  }

  openFolders() {
    return [...this.keys.keys()].filter((k) => !this.closing.has(k)).map((k) => this.getEntry(k)?.path ?? k);
  }

  /** A folder can be locked unless it is in a locked folder, or has one in it. */
  canLock(folder: string) {
    return !this.lockOf(folder) && !this.locksInside(folder);
  }

  private locksInside(folder: string) {
    return this.getAllEntries().some((e) => basename(e.path) === LOCK_FILE && isSameOrInside(e.path, folder));
  }

  /** The key for a path; null when it is not in a locked folder. */
  private keyFor(path: string) {
    const lock = this.lockOf(path);
    if (!lock) return null;
    const found = this.keys.get(key(lock));
    if (!found) throw new FolderLocked(lock);
    return found;
  }

  /** Encrypts everything in a folder. It stays open until it is locked again. */
  async addLock(folder: string, passphrase: string, onProgress?: Progress) {
    if (!this.canLock(folder)) throw new Error("A locked folder cannot be inside another one.");
    const { key: folderKey, file } = await makeLock(passphrase);
    // Version 0: only if there is no such file, in case another device is locking this folder too.
    const stat = await this.server.write(this.id, join(folder, LOCK_FILE), file, 0);
    this.keys.set(key(folder), folderKey);
    this.stats.set(key(stat.path), { ...stat, kind: "file", binary: false });
    // From here on the server takes only encrypted files. If this is interrupted, opening the folder goes on with it.
    try {
      await this.encryptFolder(folder, folderKey, onProgress);
    } finally {
      this.afterChange();
      this.trigger("lock", folder);
    }
  }

  async unlock(folder: string, passphrase: string, onProgress?: Progress) {
    const lockFile = await api.files.read(this.id, join(folder, LOCK_FILE));
    const folderKey = await openLock(lockFile.content, passphrase);
    // Taking the lock off was interrupted: the folder is still locked, so what was decrypted is encrypted again.
    if (isBeingRemoved(lockFile.content)) {
      await this.server.write(this.id, lockFile.path, markRemoving(lockFile.content, false), lockFile.version);
    }
    this.keys.set(key(folder), folderKey);
    this.closing.delete(key(folder));
    let problem: unknown = null;
    try {
      // Another device may have added files. Readable ones can come in from GitHub or a linked server.
      await this.relist(folder);
      await this.encryptFolder(folder, folderKey, onProgress);
    } catch (e) {
      problem = e;
    }
    await this.loadNotes(this.inside(folder));
    this.afterChange();
    if (problem) throw new Error(`The folder is open, but not all of its files are encrypted yet: ${(problem as Error).message}`);
  }

  /**
   * Locks an open folder again. `save` stores what the views still hold when they close; the key is needed until then.
   * When it fails (returns false), the folder stays open.
   */
  async lock(folder: string, save: () => Promise<boolean>) {
    const k = key(folder);
    if (!this.keys.has(k) || this.closing.has(k)) return true;
    this.closing.add(k);
    this.changed();
    // The views close now; a whiteboard hands over its last lines while it does.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const saved = await save().catch(() => false);
    this.closing.delete(k);
    if (saved) {
      this.keys.delete(k);
      for (const e of this.inside(folder)) this.forget(e.path);
    }
    this.afterChange();
    return saved;
  }

  async changePassphrase(folder: string, current: string, next: string) {
    const path = join(folder, LOCK_FILE);
    const lockFile = await api.files.read(this.id, path);
    const { file } = await makeLock(next, await openLock(lockFile.content, current));
    await this.server.write(this.id, path, file, lockFile.version);
  }

  /** Decrypts everything in a folder for good. */
  async removeLock(folder: string, passphrase: string, onProgress?: Progress) {
    const path = join(folder, LOCK_FILE);
    const lockFile = await api.files.read(this.id, path);
    const folderKey = await openLock(lockFile.content, passphrase);
    await this.server.write(this.id, path, markRemoving(lockFile.content, true), lockFile.version);
    this.keys.set(key(folder), folderKey);
    try {
      await this.relist(folder);
      await this.convert(
        folder,
        (text) => (isEncryptedText(text) ? decryptText(folderKey, text) : null),
        (bytes) => (isEncryptedBytes(bytes) ? decryptBytes(folderKey, bytes) : null),
        onProgress,
      );
      // Last: the server refuses this while anything is still encrypted.
      await this.server.remove(this.id, path);
      this.stats.delete(key(path));
      this.keys.delete(key(folder));
      for (const e of this.inside(folder)) this.dropPicture(e.path);
      await this.loadNotes(this.inside(folder));
    } finally {
      this.afterChange();
    }
    for (const e of this.inside(folder)) this.trigger("create", e);
  }

  private async relist(folder: string) {
    const now = (await api.files.list(this.id)).filter((e) => isSameOrInside(e.path, folder));
    const paths = new Set(now.map((e) => key(e.path)));
    for (const e of this.getAllEntries()) {
      if (isSameOrInside(e.path, folder) && !paths.has(key(e.path))) {
        this.stats.delete(key(e.path));
        this.forget(e.path);
      }
    }
    for (const e of now) this.stats.set(key(e.path), e);
  }

  /** Forgets every key and decrypted picture, when the vault is closed. */
  dispose() {
    for (const k of [...this.pictures.keys()]) this.dropPicture(k);
    this.keys.clear();
  }

  private inside(folder: string) {
    return this.getAllEntries().filter((e) => e.kind === "file" && isSameOrInside(e.path, folder) && basename(e.path) !== LOCK_FILE);
  }

  private encryptFolder(folder: string, folderKey: Uint8Array, onProgress?: Progress) {
    return this.convert(
      folder,
      (text) => (isEncryptedText(text) ? null : encryptText(folderKey, text)),
      (bytes) => (isEncryptedBytes(bytes) ? null : encryptBytes(folderKey, bytes)),
      onProgress,
    );
  }

  /** Rewrites the files of a folder. The functions return null for a file that is right already. */
  private async convert(folder: string, text: (t: string) => string | null, bytes: (b: Uint8Array) => Uint8Array | null, onProgress?: Progress) {
    const files = this.inside(folder);
    let done = 0;
    let problem: unknown = null;
    onProgress?.(0, files.length);
    const queue = [...files];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let e = queue.shift(); e && !problem; e = queue.shift()) {
          try {
            await this.convertFile(e, text, bytes);
          } catch (error) {
            problem ??= error;
          }
          onProgress?.(++done, files.length);
        }
      }),
    );
    if (problem) throw problem;
  }

  private async convertFile(e: EntryStat, text: (t: string) => string | null, bytes: (b: Uint8Array) => Uint8Array | null) {
    if (e.binary) {
      const next = bytes(await this.fetchRaw(e.path));
      if (next) this.stats.set(key(e.path), await this.server.writeRaw(this.id, e.path, next.slice().buffer));
      return;
    }
    for (let attempt = 0; ; attempt++) {
      const file = await api.files.read(this.id, e.path);
      const next = text(file.content);
      if (next === null) return;
      try {
        const saved = await this.server.write(this.id, e.path, next, file.version);
        this.stats.set(key(e.path), { ...saved, kind: "file", binary: false });
        return;
      } catch (error) {
        // Changed in the meantime by another device: take the new text.
        if (!(error instanceof ApiError && error.status === 409) || attempt === 2) throw error;
      }
    }
  }

  private forget(path: string) {
    this.contents.delete(key(path));
    this.metadata.delete(key(path));
    this.dropPicture(path);
  }

  private dropPicture(path: string) {
    const url = this.pictures.get(key(path));
    if (url) URL.revokeObjectURL(url);
    this.pictures.delete(key(path));
  }

  private async fetchText(path: string): Promise<FileContent> {
    const folderKey = this.keyFor(path);
    const file = await api.files.read(this.id, path);
    return folderKey ? { ...file, content: decryptText(folderKey, file.content) } : file;
  }

  private async fetchRaw(path: string) {
    const response = await fetch(api.files.rawUrl(this.id, path), { credentials: "same-origin" });
    if (!response.ok) throw new Error(`Could not read "${basename(path)}".`);
    return new Uint8Array(await response.arrayBuffer());
  }

  /** The bytes of a file, decrypted when it is in a locked folder. */
  async readBytes(path: string) {
    const folderKey = this.keyFor(path);
    const bytes = await this.fetchRaw(path);
    if (!folderKey) return bytes;
    // A text file (an .svg, for example) comes as its encrypted text.
    if (this.getEntry(path)?.binary === false) return new TextEncoder().encode(decryptText(folderKey, new TextDecoder().decode(bytes)));
    return decryptBytes(folderKey, bytes);
  }

  /** An older version of a file. */
  async readRevision(path: string, id: string) {
    const folderKey = this.keyFor(path);
    const { content } = await api.files.revision(this.id, id);
    return folderKey ? decryptText(folderKey, content) : content;
  }

  /**
   * Where to show a picture from. One in a locked folder is decrypted first: until that is done this is an empty
   * picture, and then the views are told to look again.
   */
  fileUrl(path: string) {
    if (!this.lockOf(path)) {
      // Another address for another picture: the browser would go on showing the old one.
      const version = this.getEntry(path)?.version ?? 1;
      return api.files.rawUrl(this.id, path) + (version > 1 ? `&v=${version}` : "");
    }
    const k = key(path);
    if (this.isClosed(path)) return EMPTY_PICTURE;
    const known = this.pictures.get(k);
    if (known === undefined) {
      this.pictures.set(k, "");
      this.readBytes(path).then(
        (bytes) => {
          // Locked again in the meantime.
          if (this.pictures.get(k) !== "" || this.isClosed(path)) return;
          this.pictures.set(k, URL.createObjectURL(new Blob([bytes.slice()], { type: safeType(path) })));
          this.changed();
        },
        (error) => console.error("Could not open", path, error),
      );
    }
    return known || EMPTY_PICTURE;
  }

  // ---------- queries ----------

  getEntry(path: string) {
    return this.stats.get(key(path));
  }

  exists(path: string) {
    return this.stats.has(key(path));
  }

  /** Every entry, including hidden configuration files. */
  getAllEntries() {
    return [...this.stats.values()];
  }

  /** Visible files and folders (what the file explorer shows). Of a locked folder that is not open, only the folder. */
  getVisibleEntries(withHidden = false) {
    return this.entriesBut(withHidden ? isInternal : isHidden);
  }

  private entriesBut(isLeftOut: (path: string) => boolean) {
    const all = this.getAllEntries();
    const closed = all.filter((e) => basename(e.path) === LOCK_FILE && this.isClosed(e.path)).map((e) => key(parentOf(e.path)) + "/");
    // The handwriting on a PDF belongs to it, and is not a file of its own for the user.
    const partOfPdf = (path: string) => isInk(path) && this.exists(inkedPdf(path) ?? "");
    return all.filter((e) => !isLeftOut(e.path) && !partOfPdf(e.path) && !closed.some((c) => key(e.path).startsWith(c)));
  }

  getFiles(withHidden = false) {
    return this.getVisibleEntries(withHidden).filter((e) => e.kind === "file");
  }

  /** All notes that are in use, also those in the hidden folders for tasks, habits and templates. */
  getMarkdownFiles() {
    return this.entriesBut((path) => this.isUnused(path)).filter((e) => e.kind === "file" && isMarkdown(e.path));
  }

  cachedRead(path: string) {
    return this.contents.get(key(path));
  }

  getFileCache(path: string) {
    return this.metadata.get(key(path));
  }

  async read(path: string) {
    this.keyFor(path); // throws while it is locked
    const cached = this.contents.get(key(path));
    if (cached !== undefined) return cached;
    return this.refresh(path);
  }

  /** Gets the text from the server, in case another device has changed it. Save pending changes first. */
  async refresh(path: string): Promise<string> {
    const before = this.getEntry(path)?.version;
    const file = await this.fetchText(path);
    // Saved here in the meantime: what was read is old already.
    if (this.getEntry(path)?.version !== before) return this.contents.get(key(path)) ?? this.refresh(path);
    this.contents.set(key(path), file.content);
    if (file.version !== before) this.receive(file);
    return file.content;
  }

  /**
   * Resolves the target of `[[linkpath]]` written in `sourcePath`, following Obsidian's rules:
   * an explicit path wins, otherwise a file with that name; ties go to the same folder, then the shortest path.
   */
  getFirstLinkpathDest(linkpath: string, sourcePath: string): EntryStat | undefined {
    const target = parseLinktext(linkpath).path;
    if (!target) return this.getEntry(sourcePath);

    // With locked folders that are not open: a link to a note in one must not look like a link to a new note.
    const files = () => this.getAllEntries().filter((e) => e.kind === "file" && !this.isUnused(e.path));
    const withMd = extension(target) ? target : `${target}.md`;
    const candidates = [withMd, target];
    const relativeBase = parentOf(sourcePath);
    for (const candidate of candidates) {
      const direct = this.getEntry(candidate) ?? this.getEntry(join(relativeBase, candidate));
      if (direct?.kind === "file") return direct;
    }

    if (target.includes("/")) {
      const suffix = key("/" + withMd);
      return files().find((f) => key("/" + f.path).endsWith(suffix));
    }

    const wantedName = key(basename(withMd));
    const matches = files().filter((f) => key(basename(f.path)) === wantedName);
    if (matches.length <= 1) return matches[0];
    return (
      matches.find((f) => key(parentOf(f.path)) === key(relativeBase)) ??
      matches.sort((a, b) => a.path.length - b.path.length)[0]
    );
  }

  /** Text for a link to `targetPath` from `sourcePath`: the shortest unambiguous form, like Obsidian's default. */
  linkText(targetPath: string, sourcePath: string) {
    const name = isMarkdown(targetPath) ? stem(targetPath) : basename(targetPath);
    const resolved = this.getFirstLinkpathDest(name, sourcePath);
    if (resolved && key(resolved.path) === key(targetPath)) return name;
    return isMarkdown(targetPath) ? targetPath.slice(0, -3) : targetPath;
  }

  getBacklinks(path: string) {
    const target = key(path);
    const result: { source: string; count: number }[] = [];
    for (const [source, targets] of Object.entries(this.resolvedLinks)) {
      for (const [t, count] of Object.entries(targets)) {
        if (key(t) === target && key(source) !== target) result.push({ source, count });
      }
    }
    return result.sort((a, b) => a.source.localeCompare(b.source));
  }

  getTags() {
    const counts = new Map<string, number>();
    for (const [path, meta] of this.metadata) {
      // The tag list belongs to search, which leaves locked folders out.
      if (this.lockOf(path)) continue;
      for (const { tag } of meta.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }

  /** First free path like "Untitled.md", "Untitled 1.md", ... */
  getAvailablePath(folder: string, base: string, ext: string) {
    for (let i = 0; ; i++) {
      const name = `${base}${i ? ` ${i}` : ""}${ext ? `.${ext}` : ""}`;
      const path = join(folder, name);
      if (!this.exists(path)) return path;
    }
  }

  // ---------- mutations ----------

  /** `fresh`: fails when another device has made the file in the meantime, instead of writing over it. */
  async create(path: string, content = "", { fresh = false } = {}) {
    if (this.exists(path)) throw new ApiError(409, `"${path}" already exists.`);
    const folderKey = this.keyFor(path);
    const file = await this.server.write(this.id, path, folderKey ? encryptText(folderKey, content) : content, fresh ? 0 : undefined);
    this.ensureFoldersLocally(file.path);
    const stat: EntryStat = { ...file, kind: "file", binary: false };
    this.stats.set(key(file.path), stat);
    this.indexContent(file.path, content);
    await this.followFoldersInUse(file.path);
    this.trigger("create", stat);
    this.afterChange();
    return stat;
  }

  /** `keepRevision`: always keep the overwritten text as a version (for restoring an older one). */
  async modify(path: string, content: string, { keepRevision = false } = {}) {
    const stat = this.getEntry(path);
    const folderKey = this.keyFor(path);
    // The server cannot see that nothing has changed: encrypting the same text gives a different result every time.
    if (folderKey && stat && !keepRevision && this.contents.get(key(path)) === content) return stat;
    const file = await this.server.write(this.id, path, folderKey ? encryptText(folderKey, content) : content, stat?.version, keepRevision);
    const updated: EntryStat = { ...file, kind: "file", binary: false };
    this.stats.set(key(file.path), updated);
    this.indexContent(file.path, content);
    await this.followFoldersInUse(file.path);
    this.trigger("modify", updated);
    this.afterChange();
    return updated;
  }

  /** Takes over a note that the server has just written itself. */
  receive(file: FileContent) {
    const isNew = !this.exists(file.path);
    const stat: EntryStat = { ...file, kind: "file", binary: false };
    if (isNew) this.ensureFoldersLocally(file.path);
    this.stats.set(key(file.path), stat);
    this.indexContent(file.path, file.content);
    // The last argument says that no editor here wrote this.
    this.trigger(isNew ? "create" : "modify", stat, true);
    this.afterChange();
  }

  async upload(folder: string, file: File) {
    const path = this.getAvailablePath(folder, stem(file.name), extension(file.name));
    return this.writeBytes(path, file);
  }

  async writeBytes(path: string, data: Blob | ArrayBuffer) {
    const folderKey = this.keyFor(path);
    if (folderKey) {
      data = encryptBytes(folderKey, new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data)).buffer as ArrayBuffer;
    }
    this.dropPicture(path);
    return this.receiveFile(await this.server.writeRaw(this.id, path, data));
  }

  /** Takes over an attachment that is on the server already. */
  receiveFile(stat: EntryStat) {
    const isNew = !this.exists(stat.path);
    this.ensureFoldersLocally(stat.path);
    this.stats.set(key(stat.path), stat);
    this.trigger(isNew ? "create" : "modify", stat);
    this.afterChange();
    return stat;
  }

  async createFolder(path: string) {
    this.keyFor(path);
    const stat = await this.server.createFolder(this.id, path);
    this.ensureFoldersLocally(stat.path);
    this.stats.set(key(stat.path), stat);
    this.trigger("create", stat);
    this.changed();
    return stat;
  }

  /** While something is on its way to another place: whoever writes by itself waits, or the old folder would come back. */
  get isMoving() {
    return this.moves > 0;
  }
  private moves = 0;

  async rename(from: string, to: string) {
    this.moves++;
    try {
      return await this.renameWithAll(from, to);
    } finally {
      this.moves--;
    }
  }

  private async renameWithAll(from: string, to: string) {
    // What is written on a PDF goes first, so it is there when the PDF opens at its new place.
    const ink = this.inkOf(from);
    const target = inkPath(to);
    const follows = ink !== null && inkedPdf(target) !== null && !this.exists(target);
    if (follows) await this.renameOne(ink, target);
    try {
      const stat = await this.renameOne(from, to);
      if (stat.kind === "folder") await moveIcons(this, from, stat.path).catch(() => {});
      // Before anything else happens, like writing links: a new task needs the folder as it is called now.
      await this.inUse.follow?.(this, from, stat.path).catch((error) => console.warn("The settings could not follow the new name", error));
      return stat;
    } catch (error) {
      if (follows) await this.renameOne(target, ink).catch(() => {});
      throw error;
    }
  }

  /** The file with the handwriting on a PDF, when there is one. */
  private inkOf(path: string) {
    const ink = inkPath(path);
    return inkedPdf(ink) !== null && this.getEntry(path)?.kind === "file" && this.exists(ink) ? this.getEntry(ink)!.path : null;
  }

  private async renameOne(from: string, to: string) {
    // The folder that goes with a lock takes it along; everything else in it is encrypted for that folder only.
    const source = this.lockOf(from);
    const outer = source !== null && key(source) === key(from) ? null : source;
    const target = parentOf(to) ? this.lockOf(parentOf(to)) : null;
    if (key(outer ?? "") !== key(target ?? "")) return this.moveAcross(from, to);
    this.renameLocks(from, to);
    const stat = await this.server.rename(this.id, from, to);
    this.moveEntries(from, stat.path, stat);
    this.afterChange();
    return stat;
  }

  /** Moves a file or a folder with everything in it, after the server has done so. */
  private moveEntries(from: string, to: string, stat?: EntryStat) {
    if (stat === undefined) this.renameLocks(from, to);
    this.ensureFoldersLocally(to);

    const moved: [string, string][] = [];
    for (const entry of this.getAllEntries()) {
      if (!isSameOrInside(entry.path, from)) continue;
      const newPath = to + entry.path.slice(from.length);
      moved.push([entry.path, newPath]);
    }
    for (const [oldPath, newPath] of moved) {
      const entry = this.stats.get(key(oldPath))!;
      this.stats.delete(key(oldPath));
      this.stats.set(key(newPath), { ...entry, path: newPath, ...(key(oldPath) === key(from) ? stat : {}) });
      for (const map of [this.contents, this.metadata] as Map<string, unknown>[]) {
        if (map.has(key(oldPath))) {
          const value = map.get(key(oldPath));
          map.delete(key(oldPath));
          map.set(key(newPath), value);
        }
      }
    }
    for (const [oldPath, newPath] of moved) this.trigger("rename", this.getEntry(newPath), oldPath);
  }

  /** Moves into or out of a locked folder: every file is encrypted or decrypted on the way, and starts a new history. */
  private async moveAcross(from: string, to: string) {
    const entry = this.getEntry(from);
    if (!entry) throw new ApiError(404, `"${from}" does not exist.`);
    if (entry.kind === "folder" && this.locksInside(from)) throw new Error("A locked folder cannot be inside another one.");
    if (this.exists(to)) throw new ApiError(409, `"${to}" already exists.`);
    if (this.isClosed(from)) throw new FolderLocked(this.lockOf(from)!);
    if (this.isClosed(to)) throw new FolderLocked(this.lockOf(to)!);
    const all = this.getAllEntries().filter((e) => isSameOrInside(e.path, from));
    const moved = (path: string) => to + path.slice(from.length);
    try {
      for (const e of all.filter((x) => x.kind === "folder").sort((a, b) => a.path.length - b.path.length)) {
        if (!this.exists(moved(e.path))) await this.createFolder(moved(e.path));
      }
      for (const e of all.filter((x) => x.kind === "file")) {
        if (e.binary) await this.writeBytes(moved(e.path), (await this.readBytes(e.path)).slice().buffer);
        else await this.create(moved(e.path), await this.refresh(e.path));
      }
    } catch (error) {
      // Nothing is lost: the originals go last.
      if (this.exists(to)) await this.delete(to).catch(() => {});
      throw error;
    }
    await this.delete(from);
    return this.getEntry(to)!;
  }

  private renameLocks(from: string, to: string) {
    for (const [k, folderKey] of [...this.keys]) {
      if (!isSameOrInside(k, from)) continue;
      this.keys.delete(k);
      this.keys.set(key(to) + k.slice(from.length), folderKey);
    }
    for (const k of [...this.pictures.keys()]) if (isSameOrInside(k, from)) this.dropPicture(k);
  }

  async delete(path: string) {
    const ink = this.inkOf(path);
    await this.deleteOne(path);
    if (ink) await this.deleteOne(ink);
  }

  private async deleteOne(path: string) {
    await this.server.remove(this.id, path);
    const removed = this.getAllEntries().filter((e) => isSameOrInside(e.path, path));
    for (const entry of removed) {
      this.stats.delete(key(entry.path));
      this.keys.delete(key(entry.path));
      this.forget(entry.path);
    }
    for (const entry of removed) this.trigger("delete", entry);
    this.afterChange();
  }

  /** Records a configuration file (e.g. under .obsidian) written or removed straight through the API. */
  noteHiddenEntry(path: string, stat: EntryStat | null) {
    if (stat) {
      this.ensureFoldersLocally(stat.path);
      this.stats.set(key(path), stat);
    } else {
      for (const k of [...this.stats.keys()]) if (k === key(path) || k.startsWith(key(path) + "/")) this.stats.delete(k);
    }
  }

  // ---------- changes from other devices ----------

  /** An editor for this note is open, and merges changes from outside with what is being typed. Call the result when it closes. */
  watchEditor(path: string) {
    const k = key(path);
    this.editors.set(k, (this.editors.get(k) ?? 0) + 1);
    return () => {
      const left = this.editors.get(k)! - 1;
      if (left) this.editors.set(k, left);
      else this.editors.delete(k);
    };
  }

  isEdited(path: string) {
    return this.editors.has(key(path));
  }

  /** Writes a note again that was deleted on another device. */
  recreate(path: string, content: string) {
    this.stats.delete(key(path));
    return this.create(path, content);
  }

  /**
   * Waits until the server has answered every write from here. Before that, a change made here looks like one from
   * somewhere else. A timer, not a promise: whoever did the write must have taken over the answer, too.
   */
  private async settled() {
    do await new Promise((resolve) => setTimeout(resolve, 0));
    while (this.unanswered > 0);
  }

  /** Takes over what others have changed. Rejects when it could not get everything; then the list must be loaded again. */
  async receiveChanges({ changed, renamed, relist }: VaultChange, saves: Pick<SaveQueue, "flush" | "hasPending">) {
    await this.settled();
    let touched = false;

    // A folder comes with everything in it.
    for (const { from, to } of [...renamed].sort((a, b) => a.from.length - b.from.length)) {
      if (!this.exists(from) || (this.exists(to) && key(from) !== key(to))) continue;
      this.moveEntries(from, to);
      touched = true;
    }

    if (relist) {
      let now: EntryStat[];
      for (let attempt = 0; ; attempt++) {
        await this.settled();
        const writes = this.writes;
        now = await api.files.list(this.id);
        // Written here in the meantime: the list may be from before it.
        if (this.writes === writes) break;
        if (attempt === 5) throw new Error("The list of files keeps changing.");
      }
      const there = new Set(now.map((e) => key(e.path)));
      const gone = this.getAllEntries().filter((e) => !there.has(key(e.path)));
      for (const entry of gone) {
        this.stats.delete(key(entry.path));
        this.forget(entry.path);
        if (basename(entry.path) === LOCK_FILE) this.keys.delete(key(parentOf(entry.path)));
      }
      for (const entry of gone) this.trigger("delete", entry);
      touched ||= gone.length > 0;
      changed = now;
    }

    const isNews = (e: EntryStat) => {
      const known = this.getEntry(e.path);
      if (!known || known.kind !== e.kind) return true;
      if (e.kind === "folder" || (known.version === e.version && known.mtime === e.mtime)) return false;
      return relist || e.version >= known.version;
    };
    const news = changed.filter(isNews);

    // Locks first: they decide which files can be read.
    for (const e of news.filter((x) => basename(x.path) === LOCK_FILE)) {
      const folder = parentOf(e.path);
      const isNew = !this.exists(e.path);
      this.stats.set(key(e.path), e);
      touched = true;
      if (isNew && !this.keys.has(key(folder))) for (const file of this.inside(folder)) this.forget(file.path);
    }

    const texts: EntryStat[] = [];
    for (const e of news.filter((x) => basename(x.path) !== LOCK_FILE)) {
      const isText = e.kind === "file" && !e.binary && !this.isUnused(e.path) && (isMarkdown(e.path) || this.contents.has(key(e.path)));
      if (isText && !this.isClosed(e.path)) {
        texts.push(e);
        continue;
      }
      const isNew = !this.exists(e.path);
      this.dropPicture(e.path);
      this.stats.set(key(e.path), e);
      touched = true;
      if (!isHidden(e.path)) this.trigger(isNew ? "create" : "modify", e, true);
    }
    if (news.some((e) => this.hasFoldersInUse(e.path))) await this.readFoldersInUse();
    // The lock of a folder was taken off, or a hidden folder is in use now: its notes can be read now.
    const listed = new Set(texts.map((e) => key(e.path)));
    if (this.loaded) texts.push(...this.getMarkdownFiles().filter((e) => !this.contents.has(key(e.path)) && !listed.has(key(e.path))));

    let problem: unknown = null;
    await runLimited(texts, 6, async (e) => {
      try {
        if (await this.receiveText(e, isNews, saves)) touched = true;
      } catch (error) {
        // Removed since then: that comes as the next change.
        if (error instanceof ApiError && error.status === 404) return;
        // Encrypted with a key that this page does not have. It stays as it was here.
        if (this.lockOf(e.path) && !(error instanceof ApiError)) console.error("Could not open", e.path, error);
        else problem ??= error;
      }
    });
    if (touched) this.afterChange();
    if (problem) throw problem;
  }

  private async receiveText(e: EntryStat, isNews: (e: EntryStat) => boolean, saves: Pick<SaveQueue, "flush" | "hasPending">) {
    // Something typed here waits: saving it brings both texts together.
    if (saves.hasPending(e.path)) await saves.flush(e.path);
    await this.settled();
    const missing = !this.contents.has(key(e.path));
    if (!isNews(e) && !missing) return false;
    const before = this.getEntry(e.path);
    const file = await this.fetchText(e.path);
    const known = this.getEntry(e.path);
    // Saved, renamed or deleted here while it was loading.
    if (known !== before || this.isClosed(e.path)) return false;
    const stat: EntryStat = { ...file, kind: "file", binary: false };
    this.stats.set(key(file.path), stat);
    this.indexContent(file.path, file.content);
    this.trigger(known ? "modify" : "create", stat, true);
    return true;
  }

  // ---------- internals ----------

  private ensureFoldersLocally(path: string) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const folder = parts.slice(0, i).join("/");
      if (!this.exists(folder)) {
        const now = Date.now();
        this.stats.set(key(folder), {
          path: folder,
          kind: "folder",
          size: 0,
          ctime: now,
          mtime: now,
          version: 1,
          binary: false,
        });
      }
    }
  }

  private indexContent(path: string, content: string) {
    if (!isMarkdown(path) || this.isUnused(path)) {
      if (this.contents.has(key(path))) this.contents.set(key(path), content);
      return;
    }
    this.contents.set(key(path), content);
    const meta = parseMetadata(content);
    this.metadata.set(key(path), meta);
    this.trigger("changed", this.getEntry(path), content, meta);
  }

  private afterChange() {
    this.rebuildLinks();
    this.changed();
    this.trigger("resolved");
  }

  private rebuildLinks() {
    const resolved: typeof this.resolvedLinks = {};
    const unresolved: typeof this.unresolvedLinks = {};
    for (const file of this.getMarkdownFiles()) {
      const meta = this.metadata.get(key(file.path));
      resolved[file.path] = {};
      unresolved[file.path] = {};
      for (const link of [...(meta?.links ?? []), ...(meta?.embeds ?? [])]) {
        const target = this.getFirstLinkpathDest(link.link, file.path);
        const bucket = target ? resolved[file.path] : unresolved[file.path];
        const name = target?.path ?? parseLinktext(link.link).path;
        if (name) bucket[name] = (bucket[name] ?? 0) + 1;
      }
    }
    this.resolvedLinks = resolved;
    this.unresolvedLinks = unresolved;
  }
}

const EMPTY_PICTURE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  webm: "audio/webm",
  mp4: "video/mp4",
};

/** The type of a decrypted file. Not for .html and the like: opened from memory, it would run as a part of this app. */
export function saveToDevice(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  // The Android app cannot see the name that a link gives to a file.
  (window as { notesVaultFileName?: string }).notesVaultFileName = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** For what the server makes: the browser saves it while it comes, so it may be larger than the memory. */
export function saveFromServer(address: string) {
  const link = document.createElement("a");
  link.href = address;
  link.download = "";
  link.click();
}

export const safeType = (path: string) => TYPES[extension(path)] ?? "application/octet-stream";
