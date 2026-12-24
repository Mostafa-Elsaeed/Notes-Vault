// Loads and runs Obsidian community plugins for one open vault.
// Plugins live in the vault as in Obsidian: .obsidian/plugins/<id>/{manifest.json,main.js,styles.css,data.json},
// and the list of enabled ones in .obsidian/community-plugins.json, so a vault synced with Obsidian keeps them.
// Whether plugins run at all in this browser ("restricted mode") is kept per browser, off by default, because a
// plugin is code with full access to the page.

/* eslint-disable @typescript-eslint/no-explicit-any */

import * as cmAutocomplete from "@codemirror/autocomplete";
import * as cmCommands from "@codemirror/commands";
import * as cmLanguage from "@codemirror/language";
import * as cmSearch from "@codemirror/search";
import * as cmState from "@codemirror/state";
import * as cmView from "@codemirror/view";
import * as lezerCommon from "@lezer/common";
import * as lezerHighlight from "@lezer/highlight";
import * as lezerLr from "@lezer/lr";
import { api } from "@/lib/api";
import { CONFIG_DIR } from "@/lib/vault/paths";
import { installDomHelpers } from "./dom";
import * as obsidian from "./obsidian";
import { App, type AppBridge, type Plugin, type PluginManifest, clearCurrentApp } from "./obsidian";

export const PLUGINS_DIR = `${CONFIG_DIR}/plugins`;
export const ENABLED_FILE = `${CONFIG_DIR}/community-plugins.json`;
const RESTRICTED_KEY = "notes-vault:plugins-allowed";

const MODULES: Record<string, unknown> = {
  obsidian,
  "@codemirror/autocomplete": cmAutocomplete,
  "@codemirror/commands": cmCommands,
  "@codemirror/language": cmLanguage,
  "@codemirror/search": cmSearch,
  "@codemirror/state": cmState,
  "@codemirror/view": cmView,
  "@lezer/common": lezerCommon,
  "@lezer/highlight": lezerHighlight,
  "@lezer/lr": lezerLr,
};

export function pluginRequire(name: string) {
  if (name in MODULES) return MODULES[name];
  throw new Error(`Module "${name}" is not available to plugins here.`);
}

export interface InstalledPlugin {
  manifest: PluginManifest;
  enabled: boolean;
  loaded: boolean;
  error?: string;
}

/** Whether this browser runs community plugins (Obsidian's "restricted mode" turned off). */
export function pluginsAllowedHere() {
  try {
    return localStorage.getItem(RESTRICTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setPluginsAllowedHere(allowed: boolean) {
  if (allowed) localStorage.setItem(RESTRICTED_KEY, "1");
  else localStorage.removeItem(RESTRICTED_KEY);
}

/** Evaluates a plugin's main.js (CommonJS) and returns its default export, the Plugin subclass. */
export function evaluatePlugin(code: string, id: string): new (app: App, manifest: PluginManifest) => Plugin {
  const mod = { exports: {} as any };
  const fn = new Function("module", "exports", "require", `${code}\n//# sourceURL=plugin:${encodeURIComponent(id)}`);
  fn(mod, mod.exports, pluginRequire);
  const exported = mod.exports?.default ?? mod.exports;
  if (typeof exported !== "function") throw new Error("The plugin does not export a Plugin class.");
  return exported;
}

export class PluginHost {
  app: App;
  private installed = new Map<string, InstalledPlugin>();
  private styles = new Map<string, HTMLStyleElement>();
  private listeners = new Set<() => void>();
  private version = 0;
  private disposed = false;

  constructor(bridge: Omit<AppBridge, "changed">) {
    installDomHelpers();
    this.app = new App({ ...bridge, changed: () => this.notify() });
  }

  // ---------- React subscription ----------

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.version;

  notify() {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  // ---------- state ----------

  private get adapter() {
    return this.app.vault.adapter;
  }

  list(): InstalledPlugin[] {
    return [...this.installed.values()].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }

  get(id: string) {
    return this.installed.get(id);
  }

  /** Reads the installed plugins' manifests and the enabled list from the vault. */
  async refresh() {
    const store = this.app.vault.store;
    const manifests = store
      .getAllEntries()
      .filter((e) => e.kind === "file" && /^\.obsidian\/plugins\/[^/]+\/manifest\.json$/i.test(e.path));
    const enabled = new Set(await this.readEnabled());
    const next = new Map<string, InstalledPlugin>();
    for (const entry of manifests) {
      try {
        const manifest = JSON.parse(await this.adapter.read(entry.path)) as PluginManifest;
        const folder = entry.path.slice(0, -"/manifest.json".length);
        manifest.dir = folder;
        if (!manifest.id) continue;
        const old = this.installed.get(manifest.id);
        next.set(manifest.id, {
          manifest,
          enabled: enabled.has(manifest.id),
          loaded: !!this.app.plugins.plugins[manifest.id],
          error: old?.error,
        });
      } catch (error) {
        console.warn(`Could not read ${entry.path}`, error);
      }
    }
    this.installed = next;
    this.app.plugins.manifests = Object.fromEntries([...next].map(([id, p]) => [id, p.manifest]));
    this.app.plugins.enabledPlugins = new Set([...next.values()].filter((p) => p.enabled).map((p) => p.manifest.id));
    this.notify();
  }

  private async readEnabled(): Promise<string[]> {
    if (!(await this.adapter.exists(ENABLED_FILE))) return [];
    try {
      const list = JSON.parse(await this.adapter.read(ENABLED_FILE));
      return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
    } catch {
      return [];
    }
  }

  private async writeEnabled() {
    const ids = [...this.installed.values()].filter((p) => p.enabled).map((p) => p.manifest.id);
    await this.adapter.write(ENABLED_FILE, JSON.stringify(ids, null, 2));
  }

  // ---------- lifecycle ----------

  /** Loads every enabled plugin, when this browser allows plugins. */
  async start() {
    await this.refresh();
    if (pluginsAllowedHere()) {
      for (const p of this.list()) if (p.enabled) await this.load(p.manifest.id);
    }
    this.app.workspace.ready();
  }

  async load(id: string) {
    const entry = this.installed.get(id);
    if (!entry || this.app.plugins.plugins[id] || this.disposed) return;
    const dir = entry.manifest.dir ?? `${PLUGINS_DIR}/${id}`;
    try {
      const code = await this.adapter.read(`${dir}/main.js`);
      const PluginClass = evaluatePlugin(code, id);
      const plugin = new PluginClass(this.app, entry.manifest);
      this.app.plugins.plugins[id] = plugin;
      if (await this.adapter.exists(`${dir}/styles.css`)) {
        const style = document.createElement("style");
        style.dataset.plugin = id;
        style.textContent = await this.adapter.read(`${dir}/styles.css`);
        document.head.appendChild(style);
        this.styles.set(id, style);
      }
      // Obsidian awaits onload; load() on Component calls it without waiting, so do both.
      plugin._loaded = true;
      await plugin.onload();
      entry.loaded = true;
      entry.error = undefined;
    } catch (error) {
      console.error(`Plugin ${id} failed to load`, error);
      entry.error = (error as Error).message || String(error);
      await this.unload(id);
    }
    this.notify();
  }

  async unload(id: string) {
    const plugin = this.app.plugins.plugins[id];
    delete this.app.plugins.plugins[id];
    try {
      plugin?.unload();
    } catch (error) {
      console.error(`Plugin ${id} failed to unload`, error);
    }
    this.styles.get(id)?.remove();
    this.styles.delete(id);
    const entry = this.installed.get(id);
    if (entry) entry.loaded = false;
    this.notify();
  }

  async enable(id: string) {
    const entry = this.installed.get(id);
    if (!entry) return;
    entry.enabled = true;
    this.app.plugins.enabledPlugins.add(id);
    await this.writeEnabled();
    if (pluginsAllowedHere()) await this.load(id);
    this.app.plugins.plugins[id]?.onUserEnable();
    this.notify();
  }

  async disable(id: string) {
    const entry = this.installed.get(id);
    if (!entry) return;
    entry.enabled = false;
    entry.error = undefined;
    this.app.plugins.enabledPlugins.delete(id);
    await this.unload(id);
    await this.writeEnabled();
    this.notify();
  }

  /** Downloads a plugin from Obsidian's community directory into the vault (or updates it). */
  async install(id: string) {
    const wasLoaded = !!this.app.plugins.plugins[id];
    if (wasLoaded) await this.unload(id);
    const manifest = await api.plugins.install(this.app.vault.store.id, id);
    await this.app.vault.store.load();
    this.app.vault.sync();
    await this.refresh();
    if (wasLoaded) await this.load(id);
    return manifest;
  }

  async uninstall(id: string) {
    await this.disable(id);
    const dir = this.installed.get(id)?.manifest.dir ?? `${PLUGINS_DIR}/${id}`;
    await this.adapter.remove(dir);
    this.installed.delete(id);
    delete this.app.plugins.manifests[id];
    this.notify();
  }

  /** Turns plugins on or off in this browser, loading or unloading the enabled ones. */
  async setAllowedHere(allowed: boolean) {
    setPluginsAllowedHere(allowed);
    for (const p of this.list()) {
      if (!p.enabled) continue;
      if (allowed) await this.load(p.manifest.id);
      else await this.unload(p.manifest.id);
    }
    this.notify();
  }

  /** Commands added by plugins. */
  commands() {
    return Object.values(this.app.commands.commands);
  }

  /** Lets plugins add items to a file's context menu ("file-menu" event). */
  fileMenu(path: string, source: string) {
    const file = this.app.vault.getAbstractFileByPath(path);
    const menu = new obsidian.Menu();
    if (file) this.app.workspace.trigger("file-menu", menu, file, source, this.app.workspace.activeLeaf);
    return menu;
  }

  /** Lets plugins add items to the editor's context menu ("editor-menu" event). */
  editorMenu() {
    const menu = new obsidian.Menu();
    const view = this.app.workspace.getActiveViewOfType(obsidian.MarkdownView);
    if (view?.editor) this.app.workspace.trigger("editor-menu", menu, view.editor, view);
    return menu;
  }

  /** Called when the text in the active editor changes. */
  editorChanged() {
    const view = this.app.workspace.getActiveViewOfType(obsidian.MarkdownView);
    if (view?.editor) this.app.workspace.trigger("editor-change", view.editor, view);
  }

  /** Editor extensions registered by plugins. */
  private suggestExtension: import("@codemirror/state").Extension | null = null;

  extensions = {
    get: () => [(this.suggestExtension ??= obsidian.editorSuggestExtension(this.app)), ...(this.app.plugins.editorExtensions.flat(Infinity as 1) as import("@codemirror/state").Extension[])],
    subscribe: (fn: () => void) => this.app.plugins.onEditorExtensionsChange(fn),
  };

  dispose() {
    this.disposed = true;
    for (const id of Object.keys(this.app.plugins.plugins)) void this.unload(id);
    clearCurrentApp(this.app);
    this.listeners.clear();
  }
}
