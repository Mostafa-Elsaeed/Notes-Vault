// The `obsidian` module that community plugins `require`. It mirrors the public API of Obsidian
// (https://docs.obsidian.md/Reference/TypeScript+API) on top of the app's VaultStore and workspace.

/* eslint-disable @typescript-eslint/no-unused-vars -- stubs keep Obsidian's signatures */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { Prec, StateField, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import DOMPurify from "dompurify";
import moment from "moment";
import { parse as yamlParse, stringify as yamlStringify } from "yaml";
import { api, type EntryStat } from "@/lib/api";
import { renderMarkdown } from "@/lib/markdown";
import { Events, type EventRef } from "@/lib/vault/events";
import { parseLinktext as parseLinktextRaw, type CachedMetadata as RawMetadata } from "@/lib/vault/metadata";
import { basename, extension, isHidden, isMarkdown, key, parentOf, stem } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { Component } from "./component";
import { Editor } from "./editor";
import { Notice, Scope, setIcon } from "./ui";
import type { EditorPosition } from "./editor";

export { Component, Editor, Events };
export type { EventRef };
export * from "./editor";
export * from "./ui";

function removeFrom<T>(list: T[], item: T) {
  const i = list.indexOf(item);
  if (i >= 0) list.splice(i, 1);
}

export const apiVersion = "1.8.7";

export function requireApiVersion(version: string) {
  const a = apiVersion.split(".").map(Number);
  const b = version.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

// ---------- the bridge to the app ----------

/** What the plugin API needs from the React workspace. Implemented in Workspace.tsx. */
export interface AppBridge {
  vault: VaultStore;
  /** Path of the note in the active tab, if any. */
  activePath(): string | null;
  activeLeafId(): string;
  activeMode(): "source" | "preview";
  /** The CodeMirror view of the active tab, when it is in editing mode. */
  activeEditorView(): EditorView | null;
  openFile(path: string, newLeaf: boolean): void;
  openLink(linktext: string, sourcePath: string, newLeaf: boolean): Promise<void>;
  setMode(mode: "source" | "preview"): void;
  openSettings(tabId?: string): void;
  closeSettings(): void;
  /** The app's own commands, so plugins can list and run them. */
  appCommands(): { id: string; name: string; run: () => void }[];
  /** Something plugins show in the UI changed (ribbon, status bar, views, settings tabs). */
  changed(): void;
  /** Shows the right sidebar, with the given plugin leaf when there is one. */
  revealSidebar(leafId?: string): void;
}

// ---------- files ----------

export abstract class TAbstractFile {
  vault!: Vault;
  path = "";
  name = "";
  parent: TFolder | null = null;
}

export interface FileStats {
  ctime: number;
  mtime: number;
  size: number;
}

export class TFile extends TAbstractFile {
  stat: FileStats = { ctime: 0, mtime: 0, size: 0 };
  basename = "";
  extension = "";
}

export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];

  isRoot() {
    return this.path === "/" || this.path === "";
  }
}

export function normalizePath(path: string) {
  let p = path.replace(/[\\/]+/g, "/").replace(/ | /g, " ").normalize("NFC");
  p = p.replace(/^\/+|\/+$/g, "");
  return p === "" ? "/" : p;
}

// ---------- Vault ----------

export interface DataWriteOptions {
  ctime?: number;
  mtime?: number;
}

export class DataAdapter {
  constructor(private vault: Vault) {}

  private get store() {
    return this.vault.store;
  }

  getName() {
    return this.store.name;
  }

  /** Nothing in a locked folder is for plugins. */
  private allowed(path: string) {
    const p = normalizePath(path);
    if (this.store.lockOf(p)) throw new Error(`"${p}" is in a locked folder, which plugins cannot use.`);
    return p;
  }

  async exists(path: string, _sensitive?: boolean) {
    return this.store.exists(normalizePath(path));
  }

  async stat(path: string) {
    const e = this.store.getEntry(normalizePath(path));
    return e ? { type: e.kind, ctime: e.ctime, mtime: e.mtime, size: e.size } : null;
  }

  async list(path: string) {
    const folder = normalizePath(path);
    const prefix = folder === "/" ? "" : key(folder) + "/";
    const files: string[] = [];
    const folders: string[] = [];
    for (const e of this.store.getAllEntries()) {
      if (this.store.lockOf(e.path)) continue;
      const k = key(e.path);
      if (!k.startsWith(prefix) || k.slice(prefix.length).includes("/") || k === key(folder)) continue;
      (e.kind === "folder" ? folders : files).push(e.path);
    }
    return { files, folders };
  }

  async read(path: string) {
    const p = this.allowed(path);
    if (!isHidden(p)) return this.store.read(p);
    return (await api.files.read(this.store.id, p)).content;
  }

  async readBinary(path: string) {
    const response = await fetch(api.files.rawUrl(this.store.id, this.allowed(path)), { credentials: "same-origin" });
    if (!response.ok) throw new Error(`Could not read ${path}`);
    return response.arrayBuffer();
  }

  async write(path: string, data: string, _options?: DataWriteOptions) {
    const p = this.allowed(path);
    if (!isHidden(p)) {
      if (this.store.exists(p)) await this.store.modify(p, data);
      else await this.store.create(p, data);
      return;
    }
    const file = await api.files.write(this.store.id, p, data);
    const { path: saved, size, ctime, mtime, version } = file;
    this.store.noteHiddenEntry(p, { path: saved, size, ctime, mtime, version, kind: "file", binary: false });
  }

  async append(path: string, data: string) {
    const current = (await this.exists(path)) ? await this.read(path) : "";
    await this.write(path, current + data);
  }

  async process(path: string, fn: (data: string) => string) {
    const result = fn(await this.read(path));
    await this.write(path, result);
    return result;
  }

  async writeBinary(path: string, data: ArrayBuffer) {
    const p = this.allowed(path);
    const stat = await api.files.writeRaw(this.store.id, p, data);
    this.store.noteHiddenEntry(p, stat);
  }

  async mkdir(path: string) {
    const p = normalizePath(path);
    if (this.store.exists(p)) return;
    if (!isHidden(p)) {
      await this.store.createFolder(p);
      return;
    }
    const stat = await api.files.createFolder(this.store.id, p);
    this.store.noteHiddenEntry(p, stat);
  }

  async remove(path: string) {
    const p = this.allowed(path);
    if (!isHidden(p)) return this.store.delete(p);
    await api.files.remove(this.store.id, p);
    this.store.noteHiddenEntry(p, null);
  }

  async rmdir(path: string, _recursive: boolean) {
    await this.remove(path);
  }

  async trashSystem(path: string) {
    await this.remove(path);
    return true;
  }

  async trashLocal(path: string) {
    await this.remove(path);
  }

  async rename(from: string, to: string) {
    const a = this.allowed(from);
    const b = this.allowed(to);
    if (!isHidden(a) && !isHidden(b)) return this.store.rename(a, b);
    const stat = await api.files.rename(this.store.id, a, b);
    this.store.noteHiddenEntry(a, null);
    this.store.noteHiddenEntry(b, stat);
  }

  async copy(from: string, to: string) {
    await this.write(to, await this.read(from));
  }

  getResourcePath(path: string) {
    return api.files.rawUrl(this.store.id, normalizePath(path));
  }
}

export class Vault extends Events {
  adapter: DataAdapter;
  configDir = ".obsidian";
  private files = new Map<string, TAbstractFile>();
  private root: TFolder;

  constructor(public store: VaultStore) {
    super();
    this.adapter = new DataAdapter(this);
    this.root = new TFolder();
    this.root.vault = this;
    this.root.path = "/";
    this.root.name = "";
    this.sync();
    store.on("create", (e: EntryStat) => {
      this.sync();
      const f = this.getAbstractFileByPath(e.path);
      if (f) this.trigger("create", f);
    });
    store.on("modify", (e: EntryStat) => {
      this.sync();
      const f = this.getAbstractFileByPath(e.path);
      if (f) this.trigger("modify", f);
    });
    store.on("delete", (e: EntryStat) => {
      const f = this.files.get(key(e.path));
      this.sync();
      if (f) this.trigger("delete", f);
    });
    store.on("lock", () => {
      const before = [...this.files.values()];
      this.sync();
      for (const f of before) if (!this.files.has(key(f.path))) this.trigger("delete", f);
    });
    store.on("rename", (e: EntryStat | undefined, oldPath: string) => {
      const f = this.files.get(key(oldPath));
      if (f && e) {
        this.files.delete(key(oldPath));
        this.files.set(key(e.path), f);
      }
      this.sync();
      if (f) this.trigger("rename", f, oldPath);
    });
  }

  /** Brings the TFile / TFolder objects in line with the store, keeping each object's identity. */
  sync() {
    const seen = new Set<string>();
    // Without locked folders, open or not: plugins can send what they see anywhere.
    const entries = this.store.getVisibleEntries().filter((e) => !this.store.lockOf(e.path)).sort((a, b) => a.path.length - b.path.length);
    for (const e of entries) {
      const k = key(e.path);
      seen.add(k);
      let f = this.files.get(k);
      if (!f || (e.kind === "folder") !== f instanceof TFolder) {
        f = e.kind === "folder" ? new TFolder() : new TFile();
        f.vault = this;
        this.files.set(k, f);
      }
      f.path = e.path;
      f.name = basename(e.path);
      if (f instanceof TFile) {
        f.basename = stem(e.path);
        f.extension = extension(e.path);
        f.stat = { ctime: e.ctime, mtime: e.mtime, size: e.size };
      }
    }
    for (const k of [...this.files.keys()]) if (!seen.has(k)) this.files.delete(k);
    this.root.children = [];
    for (const f of this.files.values()) if (f instanceof TFolder) f.children = [];
    for (const f of this.files.values()) {
      const parentPath = parentOf(f.path);
      const parent = parentPath ? (this.files.get(key(parentPath)) as TFolder | undefined) : this.root;
      f.parent = parent ?? this.root;
      f.parent.children.push(f);
    }
  }

  getName() {
    return this.store.name;
  }

  getRoot() {
    return this.root;
  }

  getAbstractFileByPath(path: string): TAbstractFile | null {
    const p = normalizePath(path);
    if (p === "/") return this.root;
    return this.files.get(key(p)) ?? null;
  }

  getFileByPath(path: string): TFile | null {
    const f = this.getAbstractFileByPath(path);
    return f instanceof TFile ? f : null;
  }

  getFolderByPath(path: string): TFolder | null {
    const f = this.getAbstractFileByPath(path);
    return f instanceof TFolder ? f : null;
  }

  getAllLoadedFiles() {
    return [this.root, ...this.files.values()];
  }

  getAllFolders(includeRoot?: boolean) {
    const folders = [...this.files.values()].filter((f): f is TFolder => f instanceof TFolder);
    return includeRoot ? [this.root, ...folders] : folders;
  }

  getFiles() {
    return [...this.files.values()].filter((f): f is TFile => f instanceof TFile);
  }

  getMarkdownFiles() {
    return this.getFiles().filter((f) => f.extension === "md");
  }

  async read(file: TFile) {
    return this.store.read(file.path);
  }

  async cachedRead(file: TFile) {
    return this.store.cachedRead(file.path) ?? this.store.read(file.path);
  }

  async readBinary(file: TFile) {
    return this.adapter.readBinary(file.path);
  }

  getResourcePath(file: TFile) {
    return this.adapter.getResourcePath(file.path);
  }

  async create(path: string, data: string, _options?: DataWriteOptions) {
    const stat = await this.store.create(normalizePath(path), data);
    this.sync();
    return this.getFileByPath(stat.path)!;
  }

  async createBinary(path: string, data: ArrayBuffer) {
    const p = normalizePath(path);
    const name = basename(p);
    const stat = await this.store.upload(parentOf(p), new File([data], name));
    this.sync();
    return this.getFileByPath(stat.path)!;
  }

  async createFolder(path: string) {
    await this.store.createFolder(normalizePath(path));
    this.sync();
    return this.getFolderByPath(path)!;
  }

  async modify(file: TFile, data: string, _options?: DataWriteOptions) {
    await this.store.modify(file.path, data);
  }

  async modifyBinary(file: TFile, data: ArrayBuffer) {
    await api.files.writeRaw(this.store.id, file.path, data);
    this.trigger("modify", file);
  }

  async append(file: TFile, data: string) {
    await this.modify(file, (await this.read(file)) + data);
  }

  async process(file: TFile, fn: (data: string) => string) {
    const result = fn(await this.read(file));
    await this.modify(file, result);
    return result;
  }

  async delete(file: TAbstractFile, _force?: boolean) {
    await this.store.delete(file.path);
  }

  async trash(file: TAbstractFile, _system: boolean) {
    await this.store.delete(file.path);
  }

  async rename(file: TAbstractFile, newPath: string) {
    await this.store.rename(file.path, normalizePath(newPath));
  }

  async copy<T extends TAbstractFile>(file: T, newPath: string): Promise<T> {
    if (!(file instanceof TFile)) throw new Error("Only files can be copied.");
    return (await this.create(newPath, await this.read(file))) as unknown as T;
  }

  getConfig(_key: string) {
    return undefined;
  }

  static recurseChildren(root: TFolder, cb: (file: TAbstractFile) => any) {
    for (const child of root.children) {
      cb(child);
      if (child instanceof TFolder) Vault.recurseChildren(child, cb);
    }
  }
}

// ---------- MetadataCache ----------

export interface Loc {
  line: number;
  col: number;
  offset: number;
}

export interface Pos {
  start: Loc;
  end: Loc;
}

export interface CachedMetadata {
  links?: { link: string; original: string; displayText?: string; position: Pos }[];
  embeds?: { link: string; original: string; displayText?: string; position: Pos }[];
  headings?: { heading: string; level: number; position: Pos }[];
  tags?: { tag: string; position: Pos }[];
  frontmatter?: Record<string, any>;
  frontmatterPosition?: Pos;
  sections?: { type: string; position: Pos }[];
  listItems?: unknown[];
  blocks?: Record<string, unknown>;
}

function toPos(p: { line: number; col: number }, length = 0): Pos {
  return { start: { line: p.line, col: p.col, offset: 0 }, end: { line: p.line, col: p.col + length, offset: 0 } };
}

function convertMetadata(raw: RawMetadata | undefined, content: string | undefined): CachedMetadata | null {
  if (!raw) return null;
  const meta: CachedMetadata = {
    links: raw.links.map((l) => ({ ...l, position: toPos(l.position, l.original.length) })),
    embeds: raw.embeds.map((l) => ({ ...l, position: toPos(l.position, l.original.length) })),
    headings: raw.headings.map((h) => ({ ...h, position: toPos(h.position, h.heading.length + h.level + 1) })),
    tags: raw.tags.map((t) => ({ ...t, position: toPos(t.position, t.tag.length) })),
  };
  for (const k of ["links", "embeds", "headings", "tags"] as const) if (!meta[k]?.length) delete meta[k];
  if (raw.frontmatter) {
    meta.frontmatter = raw.frontmatter;
    const end = content?.split("\n").findIndex((l, i) => i > 0 && l.trim() === "---") ?? -1;
    if (end > 0) meta.frontmatterPosition = { start: { line: 0, col: 0, offset: 0 }, end: { line: end, col: 3, offset: 0 } };
  }
  return meta;
}

export class MetadataCache extends Events {
  constructor(private vault: Vault) {
    super();
    vault.store.on("changed", (e: EntryStat | undefined, content: string) => {
      const file = e && vault.getFileByPath(e.path);
      if (file) this.trigger("changed", file, content, this.getFileCache(file));
    });
    vault.store.on("delete", (e: EntryStat) => this.trigger("deleted", e, null));
    vault.store.on("resolved", () => this.trigger("resolved"));
  }

  get resolvedLinks() {
    return this.vault.store.resolvedLinks;
  }

  get unresolvedLinks() {
    return this.vault.store.unresolvedLinks;
  }

  /** Paths of the notes the cache knows about. */
  getCachedFiles() {
    return this.vault.getMarkdownFiles().map((f) => f.path);
  }

  getLinkSuggestions() {
    return this.vault.getFiles().map((file) => ({ file, path: file.path, alias: undefined as string | undefined }));
  }

  getFileCache(file: TFile): CachedMetadata | null {
    return this.getCache(file.path);
  }

  getCache(path: string): CachedMetadata | null {
    if (this.vault.store.lockOf(path)) return null;
    return convertMetadata(this.vault.store.getFileCache(path), this.vault.store.cachedRead(path));
  }

  getFirstLinkpathDest(linkpath: string, sourcePath: string): TFile | null {
    const e = this.vault.store.getFirstLinkpathDest(linkpath, sourcePath);
    return e ? this.vault.getFileByPath(e.path) : null;
  }

  fileToLinktext(file: TFile, sourcePath: string, omitMdExtension = true) {
    const text = this.vault.store.linkText(file.path, sourcePath);
    return omitMdExtension || !isMarkdown(file.path) ? text : `${text}.md`;
  }

  getBacklinksForFile(file: TFile) {
    const data = new Map<string, unknown[]>();
    for (const b of this.vault.store.getBacklinks(file.path)) data.set(b.source, []);
    return { data, keys: () => [...data.keys()], get: (k: string) => data.get(k) };
  }

  getTags() {
    return Object.fromEntries(this.vault.store.getTags().map(([t, n]) => [t, n]));
  }
}

// ---------- frontmatter / yaml helpers ----------

export function parseYaml(text: string) {
  return yamlParse(text);
}

export function stringifyYaml(value: unknown) {
  return yamlStringify(value);
}

export function getFrontMatterInfo(content: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
  if (!match) return { exists: false, frontmatter: "", from: 0, to: 0, contentStart: 0 };
  return { exists: true, frontmatter: match[1], from: 4, to: 4 + match[1].length, contentStart: match[0].length };
}

export function parseFrontMatterEntry(frontmatter: any, k: string | RegExp) {
  if (!frontmatter) return null;
  if (typeof k === "string") return frontmatter[k] ?? null;
  for (const [name, value] of Object.entries(frontmatter)) if (k.test(name)) return value;
  return null;
}

function listValue(value: unknown): string[] | null {
  if (value == null) return null;
  const list = Array.isArray(value) ? value : String(value).split(/[,\s]+/);
  return list.map(String).filter(Boolean);
}

export function parseFrontMatterTags(frontmatter: any) {
  const tags = listValue(frontmatter?.tags ?? frontmatter?.tag);
  return tags ? tags.map((t) => (t.startsWith("#") ? t : `#${t}`)) : null;
}

export function parseFrontMatterAliases(frontmatter: any) {
  return listValue(frontmatter?.aliases ?? frontmatter?.alias);
}

export function parseFrontMatterStringArray(frontmatter: any, k: string | RegExp) {
  return listValue(parseFrontMatterEntry(frontmatter, k));
}

export function getAllTags(cache: CachedMetadata) {
  const tags = [...(parseFrontMatterTags(cache.frontmatter) ?? []), ...(cache.tags ?? []).map((t) => t.tag)];
  return tags.length ? tags : null;
}

export function parseLinktext(linktext: string) {
  const { path, subpath } = parseLinktextRaw(linktext);
  return { path, subpath };
}

export function getLinkpath(linktext: string) {
  return parseLinktextRaw(linktext).path;
}

export function stripHeading(heading: string) {
  return heading.replace(/[!"#$%&()*+,.:;<=>?@^`{|}~/[\]\\]/g, " ").replace(/\s+/g, " ").trim();
}

export function stripHeadingForLink(heading: string) {
  return stripHeading(heading);
}

export function resolveSubpath(cache: CachedMetadata, subpath: string) {
  const name = subpath.replace(/^#/, "").toLowerCase();
  const heading = cache.headings?.find((h) => h.heading.toLowerCase() === name);
  return heading ? { type: "heading" as const, current: heading, next: null, start: heading.position.start, end: null } : null;
}

// ---------- FileManager ----------

export class FileManager {
  constructor(private app: App) {}

  getNewFileParent(_sourcePath: string, _newFilePath?: string) {
    return this.app.vault.getRoot();
  }

  async renameFile(file: TAbstractFile, newPath: string) {
    await this.app.vault.rename(file, newPath);
  }

  async trashFile(file: TAbstractFile) {
    await this.app.vault.delete(file);
  }

  generateMarkdownLink(file: TFile, sourcePath: string, subpath = "", alias = "") {
    const text = this.app.metadataCache.fileToLinktext(file, sourcePath);
    return `[[${text}${subpath}${alias ? `|${alias}` : ""}]]`;
  }

  async processFrontMatter(file: TFile, fn: (frontmatter: any) => void) {
    await this.app.vault.process(file, (content) => {
      const info = getFrontMatterInfo(content);
      const data = (info.exists ? parseYaml(info.frontmatter) : {}) ?? {};
      fn(data);
      const yaml = Object.keys(data).length ? stringifyYaml(data).trimEnd() : "";
      const body = content.slice(info.contentStart);
      return yaml ? `---\n${yaml}\n---\n${body}` : body;
    });
  }

  async getAvailablePathForAttachment(filename: string, _sourcePath?: string) {
    const ext = extension(filename);
    return this.app.vault.store.getAvailablePath("", stem(filename), ext);
  }
}

// ---------- markdown rendering ----------

export interface MarkdownPostProcessorContext {
  docId: string;
  sourcePath: string;
  frontmatter: any;
  addChild(child: Component): void;
  getSectionInfo(el: HTMLElement): { text: string; lineStart: number; lineEnd: number } | null;
}

export type MarkdownPostProcessor = ((el: HTMLElement, ctx: MarkdownPostProcessorContext) => Promise<any> | void) & {
  sortOrder?: number;
};

export class MarkdownRenderChild extends Component {
  constructor(public containerEl: HTMLElement) {
    super();
  }
}

export class MarkdownRenderer {
  static async render(app: App, markdown: string, el: HTMLElement, sourcePath: string, component: Component) {
    el.insertAdjacentHTML("beforeend", renderMarkdown(markdown, sourcePath, app.vault.store));
    await app.plugins.postProcess(el, sourcePath, markdown, component);
  }

  static async renderMarkdown(markdown: string, el: HTMLElement, sourcePath: string, component: Component) {
    const app = currentApp;
    if (!app) throw new Error("No app.");
    return MarkdownRenderer.render(app, markdown, el, sourcePath, component);
  }
}

export class MarkdownPreviewRenderer {
  static registerPostProcessor(processor: MarkdownPostProcessor, sortOrder?: number) {
    currentApp?.plugins.postProcessors.push(Object.assign(processor, { sortOrder }));
  }

  static unregisterPostProcessor(processor: MarkdownPostProcessor) {
    if (currentApp) removeFrom(currentApp.plugins.postProcessors, processor);
  }

  static createCodeBlockPostProcessor(language: string, handler: (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => any) {
    return codeBlockProcessor(language, handler);
  }
}

function codeBlockProcessor(language: string, handler: (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => any) {
  const processor: MarkdownPostProcessor = async (el, ctx) => {
    for (const code of el.querySelectorAll<HTMLElement>(`pre > code.language-${CSS.escape(language)}`)) {
      const pre = code.parentElement!;
      const block = createDiv({ cls: `block-language-${language}` });
      pre.replaceWith(block);
      await handler((code.textContent ?? "").replace(/\n$/, ""), block, ctx);
    }
  };
  processor.sortOrder = -100;
  return processor;
}

export function sanitizeHTMLToDom(html: string) {
  return DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true }) as DocumentFragment;
}

export function htmlToMarkdown(html: string | HTMLElement | Document | DocumentFragment) {
  const el = typeof html === "string" ? sanitizeHTMLToDom(html) : html;
  return (el.textContent ?? "").trim();
}

// ---------- views and leaves ----------

export interface ViewState {
  type: string;
  state?: Record<string, unknown>;
  active?: boolean;
  pinned?: boolean;
}

export abstract class View extends Component {
  app: App;
  icon = "document";
  navigation = false;
  containerEl: HTMLElement;
  scope: Scope | null = null;

  constructor(public leaf: WorkspaceLeaf) {
    super();
    this.app = leaf.app;
    this.containerEl = createDiv({ cls: "workspace-leaf-content" });
  }

  abstract getViewType(): string;

  abstract getDisplayText(): string;

  getIcon() {
    return this.icon;
  }

  getState(): Record<string, unknown> {
    return {};
  }

  async setState(_state: unknown, _result: unknown) {}

  getEphemeralState(): Record<string, unknown> {
    return {};
  }

  setEphemeralState(_state: unknown) {}

  onResize() {}

  onPaneMenu(_menu: unknown, _source: string) {}

  async onOpen(): Promise<void> {}

  async onClose(): Promise<void> {}
}

export abstract class ItemView extends View {
  contentEl: HTMLElement;
  private actionsEl: HTMLElement;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    const header = this.containerEl.createDiv({ cls: "view-header" });
    this.actionsEl = header.createDiv({ cls: "view-actions" });
    this.contentEl = this.containerEl.createDiv({ cls: "view-content" });
  }

  addAction(icon: string, title: string, callback: (evt: MouseEvent) => any) {
    const el = this.actionsEl.createEl("a", { cls: "clickable-icon view-action", attr: { "aria-label": title, title } });
    setIcon(el, icon);
    el.addEventListener("click", callback);
    return el;
  }
}

export abstract class FileView extends ItemView {
  file: TFile | null = null;
  allowNoFile = false;
}

export abstract class TextFileView extends FileView {
  data = "";
  requestSave = () => {};

  abstract getViewData(): string;

  abstract setViewData(data: string, clear: boolean): void;

  abstract clear(): void;
}

/** The note in a tab: Obsidian's MarkdownView, backed by the app's editor. */
export class MarkdownView extends TextFileView {
  editor: Editor;
  previewMode = { rerender: (_full?: boolean) => {}, containerEl: createDiv() };
  currentMode: { type: string } = { type: "source" };

  constructor(leaf: WorkspaceLeaf, cm: EditorView | null, file: TFile | null) {
    super(leaf);
    this.file = file;
    this.editor = cm ? new Editor(cm) : (null as unknown as Editor);
    this.currentMode = { type: this.getMode() };
  }

  getViewType() {
    return "markdown";
  }

  getDisplayText() {
    return this.file?.basename ?? "";
  }

  getMode() {
    return this.app.bridge.activeMode();
  }

  async setMode(mode: { type: string } | string) {
    this.app.bridge.setMode((typeof mode === "string" ? mode : mode.type) === "preview" ? "preview" : "source");
  }

  getViewData() {
    return this.editor ? this.editor.getValue() : (this.file && this.app.vault.store.cachedRead(this.file.path)) || "";
  }

  setViewData(data: string, _clear: boolean) {
    this.editor?.setValue(data);
  }

  clear() {}

  showSearch(_replace?: boolean) {}
}

export class WorkspaceLeaf extends Events {
  view: View;
  parent: unknown = null;
  /** Leaves that plugins open for their own views live in the right sidebar. */
  sidebar = true;
  private viewState: ViewState = { type: "empty" };

  constructor(
    public app: App,
    public id = `leaf-${Math.random().toString(36).slice(2)}`,
  ) {
    super();
    this.view = new EmptyView(this);
  }

  getViewState() {
    return this.viewState;
  }

  async setViewState(state: ViewState, _result?: unknown) {
    const ws = this.app.workspace;
    if (state.type === "markdown" && typeof state.state?.file === "string") {
      this.app.bridge.openFile(state.state.file, false);
      return;
    }
    const creator = this.app.plugins.viewCreators.get(state.type);
    if (!creator) {
      console.warn(`No view of type "${state.type}" is registered.`);
      return;
    }
    await this.closeView();
    this.viewState = state;
    this.view = creator(this);
    if (!ws.sidebarLeaves.includes(this)) ws.sidebarLeaves.push(this);
    this.view.load();
    await this.view.onOpen();
    if (state.state) await this.view.setState(state.state, {});
    if (state.active) ws.revealLeaf(this);
    this.app.bridge.changed();
    ws.trigger("layout-change");
  }

  private async closeView() {
    if (this.view instanceof EmptyView) return;
    try {
      await this.view.onClose();
    } finally {
      this.view.unload();
      this.view.containerEl.remove();
    }
  }

  async open(view: View) {
    await this.closeView();
    this.view = view;
    view.load();
    await view.onOpen();
    return view;
  }

  async openFile(file: TFile, _openState?: unknown) {
    this.app.bridge.openFile(file.path, false);
  }

  getDisplayText() {
    return this.view.getDisplayText();
  }

  getIcon() {
    return this.view.getIcon();
  }

  setPinned(_pinned: boolean) {}

  togglePinned() {}

  setGroup(_group: string) {}

  async loadIfDeferred() {}

  get isDeferred() {
    return false;
  }

  detach() {
    const ws = this.app.workspace;
    removeFrom(ws.sidebarLeaves, this);
    void this.closeView();
    this.view = new EmptyView(this);
    this.app.bridge.changed();
    ws.trigger("layout-change");
  }
}

class EmptyView extends View {
  getViewType() {
    return "empty";
  }

  getDisplayText() {
    return "";
  }
}

// ---------- Workspace ----------

export class Workspace extends Events {
  layoutReady = false;
  containerEl = createDiv();
  sidebarLeaves: WorkspaceLeaf[] = [];
  /** The sidebar leaf whose view is showing. */
  revealedLeaf: WorkspaceLeaf | null = null;
  leftSplit = { collapsed: false, expand() {}, collapse() {} };
  rightSplit = { collapsed: false, expand: () => this.app.bridge.revealSidebar(), collapse() {} };
  rootSplit = {};
  private markdownViews = new Map<string, MarkdownView>();
  private layoutReadyCallbacks: (() => any)[] = [];

  constructor(private app: App) {
    super();
  }

  onLayoutReady(callback: () => any) {
    if (this.layoutReady) setTimeout(callback);
    else this.layoutReadyCallbacks.push(callback);
  }

  /** Called by the app when the vault has loaded. */
  ready() {
    this.layoutReady = true;
    for (const cb of this.layoutReadyCallbacks.splice(0)) {
      try {
        cb();
      } catch (error) {
        console.error(error);
      }
    }
    this.trigger("layout-ready");
  }

  getActiveFile(): TFile | null {
    const path = this.app.bridge.activePath();
    return path ? this.app.vault.getFileByPath(path) : null;
  }

  /** The active note as a MarkdownView (one object per tab and file). */
  private activeMarkdownView(): MarkdownView | null {
    const file = this.getActiveFile();
    if (!file || file.extension !== "md") return null;
    const leafId = this.app.bridge.activeLeafId();
    const cm = this.app.bridge.activeEditorView();
    const cached = this.markdownViews.get(leafId);
    if (cached && cached.file === file && (cached.editor?.cm ?? null) === cm) return cached;
    const leaf = new WorkspaceLeaf(this.app, leafId);
    leaf.sidebar = false;
    const view = new MarkdownView(leaf, cm, file);
    leaf.view = view;
    this.markdownViews.set(leafId, view);
    return view;
  }

  get activeLeaf(): WorkspaceLeaf | null {
    return this.activeMarkdownView()?.leaf ?? this.revealedLeaf;
  }

  get activeEditor() {
    const view = this.activeMarkdownView();
    return view?.editor ? { editor: view.editor, file: view.file } : null;
  }

  getActiveViewOfType<T extends View>(type: abstract new (...args: any[]) => T): T | null {
    const view = this.activeMarkdownView();
    if (view instanceof type) return view as unknown as T;
    const side = this.revealedLeaf?.view;
    return side instanceof type ? (side as T) : null;
  }

  getMostRecentLeaf() {
    return this.activeLeaf;
  }

  getLeaf(newLeaf?: boolean | "tab" | "split" | "window") {
    const leaf = new WorkspaceLeaf(this.app);
    leaf.sidebar = !!newLeaf && false;
    // Opening a file in it goes to the main area; a plugin view goes to the sidebar.
    return leaf;
  }

  /** Deprecated in Obsidian, still used by older plugins. */
  getUnpinnedLeaf() {
    return this.getLeaf(false);
  }

  getLeafById(id: string) {
    return this.sidebarLeaves.find((l) => l.id === id) ?? (this.activeLeaf?.id === id ? this.activeLeaf : null);
  }

  getRightLeaf(_split: boolean) {
    return new WorkspaceLeaf(this.app);
  }

  getLeftLeaf(_split: boolean) {
    return new WorkspaceLeaf(this.app);
  }

  ensureSideLeaf(type: string, _side: "left" | "right", options?: { active?: boolean; state?: any; reveal?: boolean }) {
    const existing = this.getLeavesOfType(type)[0];
    if (existing) {
      if (options?.reveal !== false) this.revealLeaf(existing);
      return Promise.resolve(existing);
    }
    const leaf = new WorkspaceLeaf(this.app);
    return leaf.setViewState({ type, active: options?.active ?? true, state: options?.state }).then(() => leaf);
  }

  getLeavesOfType(type: string) {
    const leaves = this.sidebarLeaves.filter((l) => l.getViewState().type === type);
    if (type === "markdown") {
      const active = this.activeMarkdownView();
      if (active) leaves.push(active.leaf);
    }
    return leaves;
  }

  detachLeavesOfType(type: string) {
    for (const leaf of this.getLeavesOfType(type)) if (leaf.sidebar) leaf.detach();
  }

  async revealLeaf(leaf: WorkspaceLeaf) {
    if (!leaf.sidebar) return;
    this.revealedLeaf = leaf;
    this.app.bridge.revealSidebar(leaf.id);
    this.app.bridge.changed();
  }

  setActiveLeaf(leaf: WorkspaceLeaf, _params?: unknown) {
    void this.revealLeaf(leaf);
  }

  iterateAllLeaves(cb: (leaf: WorkspaceLeaf) => any) {
    for (const leaf of this.getLeavesOfType("markdown")) cb(leaf);
    for (const leaf of this.sidebarLeaves) cb(leaf);
  }

  iterateRootLeaves(cb: (leaf: WorkspaceLeaf) => any) {
    for (const leaf of this.getLeavesOfType("markdown")) cb(leaf);
  }

  async openLinkText(linktext: string, sourcePath: string, newLeaf?: boolean | string, _openViewState?: unknown) {
    await this.app.bridge.openLink(linktext, sourcePath, !!newLeaf);
  }

  getLastOpenFiles() {
    const file = this.getActiveFile();
    return file ? [file.path] : [];
  }

  updateOptions() {}

  registerHoverLinkSource(_id: string, _info: unknown) {}

  unregisterHoverLinkSource(_id: string) {}

  requestSaveLayout() {}

  changeLayout(_layout: unknown) {
    return Promise.resolve();
  }

  getLayout() {
    return {};
  }

  onActiveLeafChanged() {
    this.trigger("active-leaf-change", this.activeLeaf);
    this.trigger("file-open", this.getActiveFile());
  }
}

// ---------- CodeMirror fields Obsidian exposes ----------

export const editorInfoField = StateField.define<MarkdownView | null>({
  create: () => currentApp?.workspace.getActiveViewOfType(MarkdownView) ?? null,
  update: (value) => value,
});
export const editorViewField = editorInfoField;
export const editorEditorField = StateField.define<EditorView | null>({
  create: () => currentApp?.bridge.activeEditorView() ?? null,
  update: (value) => value,
});
export const editorLivePreviewField = StateField.define<boolean>({
  create: () => true,
  update: (value) => value,
});

// ---------- Plugin ----------

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  minAppVersion?: string;
  description?: string;
  author?: string;
  authorUrl?: string;
  isDesktopOnly?: boolean;
  dir?: string;
}

export interface Hotkey {
  modifiers: string[];
  key: string;
}

export interface Command {
  id: string;
  name: string;
  icon?: string;
  hotkeys?: Hotkey[];
  repeatable?: boolean;
  callback?: () => any;
  checkCallback?: (checking: boolean) => boolean | void;
  editorCallback?: (editor: Editor, ctx: MarkdownView) => any;
  editorCheckCallback?: (checking: boolean, editor: Editor, ctx: MarkdownView) => boolean | void;
  /** The plugin's name, shown before the command name. */
  pluginName?: string;
}

export interface RibbonItem {
  pluginId: string;
  title: string;
  el: HTMLElement;
}

export abstract class PluginSettingTab {
  containerEl: HTMLElement;
  id: string;
  name: string;
  icon = "settings";

  constructor(
    public app: App,
    public plugin: Plugin,
  ) {
    this.containerEl = createDiv({ cls: "plugin-setting-tab" });
    this.id = plugin.manifest.id;
    this.name = plugin.manifest.name;
  }

  abstract display(): void;

  hide() {
    this.containerEl.empty();
  }
}

export abstract class SettingTab extends PluginSettingTab {}

export class Plugin extends Component {
  constructor(
    public app: App,
    public manifest: PluginManifest,
  ) {
    super();
  }

  private get dataPath() {
    return `${this.app.vault.configDir}/plugins/${this.manifest.id}/data.json`;
  }

  async loadData(): Promise<any> {
    if (!(await this.app.vault.adapter.exists(this.dataPath))) return null;
    try {
      return JSON.parse(await this.app.vault.adapter.read(this.dataPath));
    } catch {
      return null;
    }
  }

  async saveData(data: unknown) {
    await this.app.vault.adapter.write(this.dataPath, JSON.stringify(data, null, 2));
  }

  onExternalSettingsChange() {}

  onUserEnable() {}

  addCommand(command: Command) {
    const full: Command = { ...command, id: `${this.manifest.id}:${command.id}`, pluginName: this.manifest.name };
    this.app.commands.commands[full.id] = full;
    this.register(() => delete this.app.commands.commands[full.id]);
    this.app.bridge.changed();
    return full;
  }

  removeCommand(commandId: string) {
    delete this.app.commands.commands[`${this.manifest.id}:${commandId}`];
    this.app.bridge.changed();
  }

  addRibbonIcon(icon: string, title: string, callback: (evt: MouseEvent) => any) {
    const el = createDiv({ cls: "clickable-icon side-dock-ribbon-action", attr: { "aria-label": title, title } });
    setIcon(el, icon);
    el.addEventListener("click", callback);
    const item: RibbonItem = { pluginId: this.manifest.id, title, el };
    this.app.plugins.ribbon.push(item);
    this.register(() => {
      removeFrom(this.app.plugins.ribbon, item);
      el.remove();
      this.app.bridge.changed();
    });
    this.app.bridge.changed();
    return el;
  }

  addStatusBarItem() {
    const el = createDiv({ cls: "status-bar-item plugin-status-bar-item" });
    this.app.plugins.statusBar.push(el);
    this.register(() => {
      removeFrom(this.app.plugins.statusBar, el);
      el.remove();
      this.app.bridge.changed();
    });
    this.app.bridge.changed();
    return el;
  }

  addSettingTab(tab: PluginSettingTab) {
    this.app.plugins.settingTabs.set(this.manifest.id, tab);
    this.register(() => {
      this.app.plugins.settingTabs.delete(this.manifest.id);
      this.app.bridge.changed();
    });
    this.app.bridge.changed();
  }

  registerView(type: string, creator: (leaf: WorkspaceLeaf) => View) {
    this.app.plugins.viewCreators.set(type, creator);
    this.register(() => {
      this.app.workspace.detachLeavesOfType(type);
      this.app.plugins.viewCreators.delete(type);
    });
  }

  registerHoverLinkSource(_id: string, _info: unknown) {}

  registerExtensions(_extensions: string[], _viewType: string) {}

  registerMarkdownPostProcessor(processor: MarkdownPostProcessor, sortOrder?: number) {
    if (sortOrder !== undefined) processor.sortOrder = sortOrder;
    this.app.plugins.postProcessors.push(processor);
    this.register(() => removeFrom(this.app.plugins.postProcessors, processor));
    return processor;
  }

  registerMarkdownCodeBlockProcessor(
    language: string,
    handler: (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => Promise<any> | void,
    sortOrder?: number,
  ) {
    const processor = codeBlockProcessor(language, handler);
    if (sortOrder !== undefined) processor.sortOrder = sortOrder;
    return this.registerMarkdownPostProcessor(processor);
  }

  registerEditorExtension(extension: unknown) {
    this.app.plugins.editorExtensions.push(extension);
    this.app.plugins.editorExtensionsChanged();
    this.register(() => {
      removeFrom(this.app.plugins.editorExtensions, extension);
      this.app.plugins.editorExtensionsChanged();
    });
  }

  registerEditorSuggest(suggest: EditorSuggest<unknown>) {
    this.app.plugins.editorSuggests.push(suggest);
    this.register(() => {
      suggest.close();
      removeFrom(this.app.plugins.editorSuggests, suggest);
    });
  }

  registerObsidianProtocolHandler(_action: string, _handler: unknown) {}

  registerCliHandler() {}
}

// ---------- the plugin registry kept by App ----------

export class PluginRegistry {
  plugins: Record<string, Plugin> = {};
  manifests: Record<string, PluginManifest> = {};
  enabledPlugins = new Set<string>();
  ribbon: RibbonItem[] = [];
  statusBar: HTMLElement[] = [];
  settingTabs = new Map<string, PluginSettingTab>();
  viewCreators = new Map<string, (leaf: WorkspaceLeaf) => View>();
  postProcessors: MarkdownPostProcessor[] = [];
  editorExtensions: unknown[] = [];
  editorSuggests: EditorSuggest<unknown>[] = [];
  private editorListeners = new Set<() => void>();

  getPlugin(id: string) {
    return this.plugins[id] ?? null;
  }

  onEditorExtensionsChange(fn: () => void) {
    this.editorListeners.add(fn);
    return () => this.editorListeners.delete(fn);
  }

  editorExtensionsChanged() {
    for (const fn of this.editorListeners) fn();
  }

  /** Runs every registered post processor over rendered markdown (code block processors first). */
  async postProcess(el: HTMLElement, sourcePath: string, source: string, component?: Component) {
    const processors = [...this.postProcessors].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    if (!processors.length) return;
    const lines = source.split("\n");
    const frontmatterInfo = getFrontMatterInfo(source);
    const ctx: MarkdownPostProcessorContext = {
      docId: sourcePath,
      sourcePath,
      frontmatter: frontmatterInfo.exists ? (parseYaml(frontmatterInfo.frontmatter) ?? {}) : {},
      addChild: (child) => (component ? component.addChild(child) : child.load()),
      getSectionInfo: () => ({ text: source, lineStart: 0, lineEnd: lines.length - 1 }),
    };
    for (const processor of processors) {
      try {
        await processor(el, ctx);
      } catch (error) {
        console.error("Markdown post processor failed", error);
      }
    }
  }
}

// ---------- App ----------

let currentApp: App | null = null;

function setCurrentApp(app: App | null) {
  currentApp = app;
  if (!app && typeof window !== "undefined") delete (window as { app?: unknown }).app;
}

/** Forgets the app when the vault closes, so modules that reach for it see none. */
export function clearCurrentApp(app: App) {
  if (currentApp === app) setCurrentApp(null);
}

export class App {
  vault: Vault;
  metadataCache: MetadataCache;
  workspace: Workspace;
  fileManager: FileManager;
  plugins = new PluginRegistry();
  keymap = { pushScope() {}, popScope() {} };
  scope = new Scope();
  lastEvent: UIEvent | null = null;
  isMobile: boolean;
  commands: {
    commands: Record<string, Command>;
    executeCommandById: (id: string) => boolean;
    listCommands: () => Command[];
    findCommand: (id: string) => Command | undefined;
  };
  setting: { open: () => void; close: () => void; openTabById: (id: string) => void };
  internalPlugins = { getPluginById: (_id: string) => null, getEnabledPluginById: (_id: string) => null, plugins: {} };
  /** Obsidian remembers folded headings per file; nothing to remember here. */
  foldManager = { load: async (_file: TFile) => null, save: async (_file: TFile, _folds: unknown) => {} };

  constructor(public bridge: AppBridge) {
    setCurrentApp(this);
    // Many plugins use these globals, as Obsidian provides them.
    Object.assign(window, { app: this, moment });
    // Some plugins still touch CodeMirror 5's global (Obsidian keeps one for old modes); a harmless stand-in.
    (window as { CodeMirror?: unknown }).CodeMirror ??= { modes: {}, mimeModes: {}, defineMode() {}, defineMIME() {}, getMode: () => ({}) };
    this.vault = new Vault(bridge.vault);
    this.metadataCache = new MetadataCache(this.vault);
    this.workspace = new Workspace(this);
    this.fileManager = new FileManager(this);
    this.isMobile = Platform.isMobile;
    const commands: Record<string, Command> = {};
    this.commands = {
      commands,
      executeCommandById: (id) => this.executeCommand(id),
      listCommands: () => [
        ...bridge.appCommands().map((c) => ({ id: c.id, name: c.name, callback: c.run })),
        ...Object.values(commands),
      ],
      findCommand: (id) => commands[id] ?? this.commands.listCommands().find((c) => c.id === id),
    };
    this.setting = {
      open: () => bridge.openSettings(),
      close: () => bridge.closeSettings(),
      openTabById: (id) => bridge.openSettings(id),
    };
  }

  /** Whether a command can run right now (what Obsidian's command palette shows). */
  isCommandAvailable(command: Command) {
    try {
      if (command.checkCallback) return !!command.checkCallback(true);
      if (command.editorCheckCallback || command.editorCallback) {
        const view = this.workspace.getActiveViewOfType(MarkdownView);
        if (!view?.editor || view.getMode() !== "source") return false;
        return command.editorCheckCallback ? !!command.editorCheckCallback(true, view.editor, view) : true;
      }
      return true;
    } catch (error) {
      console.error(`Command ${command.id} failed its check`, error);
      return false;
    }
  }

  executeCommand(id: string): boolean {
    const command = this.commands.findCommand(id);
    if (!command || !this.isCommandAvailable(command)) return false;
    try {
      if (command.callback) command.callback();
      else if (command.checkCallback) command.checkCallback(false);
      else {
        const view = this.workspace.getActiveViewOfType(MarkdownView)!;
        if (command.editorCheckCallback) command.editorCheckCallback(false, view.editor, view);
        else command.editorCallback?.(view.editor, view);
      }
      return true;
    } catch (error) {
      console.error(`Command ${id} failed`, error);
      new Notice(`"${command.name}" failed: ${(error as Error).message}`);
      return false;
    }
  }

  loadLocalStorage(k: string) {
    const raw = localStorage.getItem(`${this.vault.store.id}-${k}`);
    try {
      return raw === null ? null : JSON.parse(raw);
    } catch {
      return null;
    }
  }

  saveLocalStorage(k: string, data: unknown) {
    const name = `${this.vault.store.id}-${k}`;
    if (data == null) localStorage.removeItem(name);
    else localStorage.setItem(name, JSON.stringify(data));
  }

  getTheme() {
    return document.body.classList.contains("theme-light") ? "moonstone" : "obsidian";
  }

  getAccentColor() {
    return getComputedStyle(document.body).getPropertyValue("--interactive-accent").trim();
  }
}

// ---------- environment and small utilities ----------

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

export const Platform = {
  isDesktop: !touch,
  isMobile: !!touch,
  isDesktopApp: false,
  isMobileApp: false,
  isIosApp: false,
  isAndroidApp: false,
  isPhone: !!touch && typeof window !== "undefined" && window.innerWidth < 700,
  isTablet: !!touch && typeof window !== "undefined" && window.innerWidth >= 700,
  isMacOS: /Mac/.test(ua),
  isWin: /Windows/.test(ua),
  isLinux: /Linux/.test(ua) && !/Android/.test(ua),
  isSafari: /Safari/.test(ua) && !/Chrome/.test(ua),
  resourcePathPrefix: "",
};

export { moment };

export interface Debouncer<T extends unknown[], V> {
  (...args: T): Debouncer<T, V>;
  cancel(): Debouncer<T, V>;
  run(): V | void;
}

export function debounce<T extends unknown[], V>(cb: (...args: T) => V, timeout = 0, resetTimer = false): Debouncer<T, V> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: T | null = null;
  const run = () => {
    timer = null;
    if (!lastArgs) return;
    const args = lastArgs;
    lastArgs = null;
    return cb(...args);
  };
  const fn = ((...args: T) => {
    lastArgs = args;
    if (timer && resetTimer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!timer) timer = setTimeout(run, timeout);
    return fn;
  }) as Debouncer<T, V>;
  fn.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastArgs = null;
    return fn;
  };
  fn.run = () => {
    if (timer) clearTimeout(timer);
    return run();
  };
  return fn;
}

export interface RequestUrlParam {
  url: string;
  method?: string;
  contentType?: string;
  body?: string | ArrayBuffer;
  headers?: Record<string, string>;
  throw?: boolean;
}

/**
 * Obsidian's requestUrl skips the browser's cross-origin rules; in a browser it cannot, so sites that do not
 * allow cross-origin requests fail here.
 */
export function requestUrl(request: RequestUrlParam | string) {
  const params = typeof request === "string" ? { url: request } : request;
  const promise = (async () => {
    const headers = { ...(params.headers ?? {}) };
    if (params.contentType) headers["Content-Type"] = params.contentType;
    const response = await fetch(params.url, { method: params.method ?? "GET", headers, body: params.body });
    const buffer = await response.arrayBuffer();
    const text = new TextDecoder().decode(buffer);
    const result = {
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      arrayBuffer: buffer,
      text,
      get json() {
        return JSON.parse(text);
      },
    };
    if (params.throw !== false && response.status >= 400) {
      throw Object.assign(new Error(`Request failed, status ${response.status}`), { status: response.status });
    }
    return result;
  })();
  return Object.assign(promise, {
    json: promise.then((r) => r.json),
    text: promise.then((r) => r.text),
    arrayBuffer: promise.then((r) => r.arrayBuffer),
  });
}

export async function request(request: RequestUrlParam | string) {
  return (await requestUrl(request)).text;
}

export function arrayBufferToBase64(buffer: ArrayBuffer) {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export function arrayBufferToHex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function hexToArrayBuffer(hex: string) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes.buffer;
}

export function getBlobArrayBuffer(blob: Blob) {
  return blob.arrayBuffer();
}

export function iterateCacheRefs(cache: CachedMetadata, cb: (ref: { link: string }) => boolean | void) {
  for (const ref of [...(cache.links ?? []), ...(cache.embeds ?? [])]) if (cb(ref)) return true;
  return false;
}

export function loadMathJax() {
  return Promise.resolve();
}

export function renderMath(source: string, _display: boolean) {
  const el = document.createElement("span");
  el.className = "math";
  el.textContent = source;
  return el;
}

export function finishRenderMath() {
  return Promise.resolve();
}

export function loadMermaid() {
  return Promise.reject(new Error("Mermaid is not available."));
}

export function loadPdfJs() {
  return Promise.reject(new Error("PDF.js is not available."));
}

export function loadPrism() {
  return Promise.reject(new Error("Prism is not available."));
}

export function displayTooltip(el: HTMLElement, text: string) {
  el.title = text;
}

// ---------- EditorSuggest: suggestions that pop up while typing (e.g. "@today" → a date) ----------

export interface EditorSuggestTriggerInfo {
  start: EditorPosition;
  end: EditorPosition;
  query: string;
}

export interface EditorSuggestContext extends EditorSuggestTriggerInfo {
  editor: Editor;
  file: TFile | null;
}

export abstract class PopoverSuggest<T> {
  scope = new Scope();
  suggestEl: HTMLElement;
  protected listEl: HTMLElement;
  private instructionsEl: HTMLElement;
  protected values: T[] = [];
  protected selected = 0;

  constructor(public app: App) {
    this.suggestEl = createDiv({ cls: "suggestion-container mod-editor-suggest" });
    this.listEl = this.suggestEl.createDiv({ cls: "suggestion" });
    this.instructionsEl = this.suggestEl.createDiv({ cls: "prompt-instructions" });
  }

  get isOpen() {
    return this.suggestEl.isConnected;
  }

  setInstructions(instructions: { command: string; purpose: string }[]) {
    this.instructionsEl.empty();
    for (const i of instructions) {
      const el = this.instructionsEl.createDiv({ cls: "prompt-instruction" });
      el.createSpan({ cls: "prompt-instruction-command", text: i.command });
      el.createSpan({ text: ` ${i.purpose}` });
    }
  }

  protected show(values: T[], at: { left: number; bottom: number }) {
    this.values = values;
    this.listEl.empty();
    values.forEach((value, i) => {
      const el = this.listEl.createDiv({ cls: "suggestion-item" });
      this.renderSuggestion(value, el);
      el.addEventListener("mousemove", () => this.select(i));
      el.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.choose(i, e);
      });
    });
    if (!this.isOpen) document.body.appendChild(this.suggestEl);
    const width = this.suggestEl.offsetWidth || 300;
    Object.assign(this.suggestEl.style, {
      position: "fixed",
      left: `${Math.max(4, Math.min(at.left, window.innerWidth - width - 8))}px`,
      top: `${at.bottom + 4}px`,
      zIndex: "300",
    });
    this.select(0);
  }

  protected select(i: number) {
    const els = [...this.listEl.querySelectorAll(".suggestion-item")];
    if (!els.length) return;
    this.selected = (i + els.length) % els.length;
    els.forEach((el, j) => el.toggleClass("is-selected", j === this.selected));
    els[this.selected].scrollIntoView?.({ block: "nearest" });
  }

  protected choose(i: number, evt: MouseEvent | KeyboardEvent) {
    const value = this.values[i];
    if (value !== undefined) this.selectSuggestion(value, evt);
  }

  /** Keyboard handling while open; true when the key was used. */
  handleKey(evt: KeyboardEvent) {
    if (!this.isOpen) return false;
    if (this.scope.handle(evt) === false) return true;
    if (evt.key === "ArrowDown" || evt.key === "ArrowUp") {
      this.select(this.selected + (evt.key === "ArrowDown" ? 1 : -1));
      return true;
    }
    if ((evt.key === "Enter" || evt.key === "Tab") && !evt.shiftKey && !evt.isComposing) {
      this.choose(this.selected, evt);
      return true;
    }
    if (evt.key === "Escape") {
      this.close();
      return true;
    }
    return false;
  }

  open() {}

  close() {
    this.suggestEl.remove();
  }

  abstract renderSuggestion(value: T, el: HTMLElement): void;

  abstract selectSuggestion(value: T, evt: MouseEvent | KeyboardEvent): void;
}

export abstract class EditorSuggest<T> extends PopoverSuggest<T> {
  context: EditorSuggestContext | null = null;
  limit = 100;
  private request = 0;

  abstract onTrigger(cursor: EditorPosition, editor: Editor, file: TFile | null): EditorSuggestTriggerInfo | null;

  abstract getSuggestions(context: EditorSuggestContext): T[] | Promise<T[]>;

  /** Asks the plugin whether to suggest at the cursor, and shows the suggestions. Returns whether it did. */
  async update(editor: Editor, file: TFile | null): Promise<boolean> {
    const id = ++this.request;
    const info = this.onTrigger(editor.getCursor(), editor, file);
    if (!info) {
      this.close();
      return false;
    }
    this.context = { ...info, editor, file };
    const values = (await this.getSuggestions(this.context))?.slice(0, this.limit) ?? [];
    if (id !== this.request) return true;
    if (!values.length) {
      this.close();
      return false;
    }
    const coords = editor.cm.coordsAtPos(editor.posToOffset(info.start));
    this.show(values, { left: coords?.left ?? 0, bottom: coords?.bottom ?? 0 });
    return true;
  }

  protected choose(i: number, evt: MouseEvent | KeyboardEvent) {
    super.choose(i, evt);
    this.close();
  }

  close() {
    super.close();
    this.context = null;
  }
}

/** Runs the plugins' EditorSuggests as the user types, and gives them the keyboard while they are open. */
export function editorSuggestExtension(app: App): Extension {
  const active = () => app.plugins.editorSuggests.find((s) => s.isOpen);
  return [
    EditorView.updateListener.of((update) => {
      if (!app.plugins.editorSuggests.length) return;
      const typed = update.transactions.some((tr) => tr.isUserEvent("input") || tr.isUserEvent("delete"));
      if (!typed) {
        // Moving the cursor, or a change that was not typed (e.g. a suggestion being inserted), ends suggesting.
        if (update.selectionSet || update.docChanged) for (const s of app.plugins.editorSuggests) s.close();
        return;
      }
      const editor = new Editor(update.view);
      const file = app.workspace.getActiveFile();
      void (async () => {
        let shown = false;
        for (const s of app.plugins.editorSuggests) {
          if (shown) s.close();
          else {
            try {
              shown = await s.update(editor, file);
            } catch (error) {
              console.error("Editor suggestion failed", error);
              s.close();
            }
          }
        }
      })();
    }),
    Prec.highest(
      EditorView.domEventHandlers({
        keydown: (event) => {
          const s = active();
          if (s && s.handleKey(event)) {
            event.preventDefault();
            return true;
          }
          return false;
        },
        blur: () => {
          for (const s of app.plugins.editorSuggests) s.close();
        },
      }),
    ),
  ];
}

export function isMarkdownFile(file: TAbstractFile) {
  return file instanceof TFile && file.extension === "md";
}
