import { api, ApiError, type EntryStat, type FileContent } from "@/lib/api";
import { Events } from "./events";
import { parseLinktext, parseMetadata, type CachedMetadata } from "./metadata";
import { basename, extension, isHidden, isMarkdown, isSameOrInside, join, key, parentOf, stem } from "./paths";

export type { EntryStat };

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

  constructor(
    public readonly id: string,
    public name: string,
  ) {
    super();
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

    const notes = entries.filter((e) => e.kind === "file" && isMarkdown(e.path) && !isHidden(e.path));
    await runLimited(notes, 6, async (e) => {
      const file = await api.files.read(this.id, e.path);
      this.contents.set(key(e.path), file.content);
      this.metadata.set(key(e.path), parseMetadata(file.content));
    });

    this.rebuildLinks();
    this.loaded = true;
    this.changed();
    this.trigger("resolved");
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

  /** Visible files and folders (what the file explorer shows). */
  getVisibleEntries() {
    return this.getAllEntries().filter((e) => !isHidden(e.path));
  }

  getFiles() {
    return this.getVisibleEntries().filter((e) => e.kind === "file");
  }

  getMarkdownFiles() {
    return this.getFiles().filter((e) => isMarkdown(e.path));
  }

  cachedRead(path: string) {
    return this.contents.get(key(path));
  }

  getFileCache(path: string) {
    return this.metadata.get(key(path));
  }

  async read(path: string) {
    const cached = this.contents.get(key(path));
    if (cached !== undefined) return cached;
    const file = await api.files.read(this.id, path);
    this.contents.set(key(path), file.content);
    return file.content;
  }

  /** Gets the text from the server, in case another device has changed it. Save pending changes first. */
  async refresh(path: string): Promise<string> {
    const before = this.getEntry(path)?.version;
    const file = await api.files.read(this.id, path);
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

    const withMd = extension(target) ? target : `${target}.md`;
    const candidates = [withMd, target];
    const relativeBase = parentOf(sourcePath);
    for (const candidate of candidates) {
      const direct = this.getEntry(candidate) ?? this.getEntry(join(relativeBase, candidate));
      if (direct?.kind === "file") return direct;
    }

    if (target.includes("/")) {
      const suffix = key("/" + withMd);
      return this.getFiles().find((f) => key("/" + f.path).endsWith(suffix));
    }

    const wantedName = key(basename(withMd));
    const matches = this.getFiles().filter((f) => key(basename(f.path)) === wantedName);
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
    for (const meta of this.metadata.values()) {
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

  async create(path: string, content = "") {
    if (this.exists(path)) throw new ApiError(409, `"${path}" already exists.`);
    const file = await api.files.write(this.id, path, content);
    this.ensureFoldersLocally(file.path);
    const stat: EntryStat = { ...file, kind: "file", binary: false };
    this.stats.set(key(file.path), stat);
    this.indexContent(file.path, content);
    this.trigger("create", stat);
    this.afterChange();
    return stat;
  }

  /** `keepRevision`: always keep the overwritten text as a version (for restoring an older one). */
  async modify(path: string, content: string, { keepRevision = false } = {}) {
    const stat = this.getEntry(path);
    const file = await api.files.write(this.id, path, content, stat?.version, keepRevision);
    const updated: EntryStat = { ...file, kind: "file", binary: false };
    this.stats.set(key(file.path), updated);
    this.indexContent(file.path, content);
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
    return this.receiveFile(await api.files.writeRaw(this.id, path, file));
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
    const stat = await api.files.createFolder(this.id, path);
    this.ensureFoldersLocally(stat.path);
    this.stats.set(key(stat.path), stat);
    this.trigger("create", stat);
    this.changed();
    return stat;
  }

  async rename(from: string, to: string) {
    const stat = await api.files.rename(this.id, from, to);
    this.ensureFoldersLocally(stat.path);

    const moved: [string, string][] = [];
    for (const entry of this.getAllEntries()) {
      if (!isSameOrInside(entry.path, from)) continue;
      const newPath = stat.path + entry.path.slice(from.length);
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
    this.afterChange();
    return stat;
  }

  async delete(path: string) {
    await api.files.remove(this.id, path);
    const removed = this.getAllEntries().filter((e) => isSameOrInside(e.path, path));
    for (const entry of removed) {
      this.stats.delete(key(entry.path));
      this.contents.delete(key(entry.path));
      this.metadata.delete(key(entry.path));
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
    if (!isMarkdown(path) || isHidden(path)) {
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

async function runLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (error) {
        console.error("Failed to load", item, error);
      }
    }
  });
  await Promise.all(workers);
}
