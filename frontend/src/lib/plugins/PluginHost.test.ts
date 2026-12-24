import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VaultStore } from "@/lib/vault/VaultStore";
import { editorViews } from "./editors";
import { MarkdownView, TFile } from "./obsidian";
import { ENABLED_FILE, PluginHost, setPluginsAllowedHere } from "./PluginHost";
import { FakeServer } from "./test/fakeServer";
import { fixtureMain, fixtureManifest, fixtureStyles } from "./test/fixture-plugin";

const DIR = ".obsidian/plugins/fixture-plugin";

let server: FakeServer;
let state: { path: string | null; mode: "source" | "preview"; leafId: string };
let opened: string[];
let revealed: (string | undefined)[];

async function makeHost() {
  const vault = new VaultStore("v1", "Test vault");
  await vault.load();
  const host = new PluginHost({
    vault,
    activePath: () => state.path,
    activeLeafId: () => state.leafId,
    activeMode: () => state.mode,
    activeEditorView: () => (state.mode === "source" ? (editorViews.get(state.leafId) ?? null) : null),
    openFile: (path) => opened.push(path),
    openLink: async () => {},
    setMode: (mode) => (state.mode = mode),
    openSettings: () => {},
    closeSettings: () => {},
    appCommands: () => [{ id: "app:test", name: "App command", run: () => {} }],
    revealSidebar: (leafId) => revealed.push(leafId),
  });
  return { vault, host };
}

function installFixture() {
  server.put(`${DIR}/manifest.json`, JSON.stringify(fixtureManifest));
  server.put(`${DIR}/main.js`, fixtureMain);
  server.put(`${DIR}/styles.css`, fixtureStyles);
}

beforeEach(() => {
  server = new FakeServer();
  server.install();
  server.put("Welcome.md", "# Welcome\n\nSome **bold** text.\n");
  state = { path: "Welcome.md", mode: "source", leafId: "leaf-1" };
  opened = [];
  revealed = [];
  localStorage.clear();
  document.head.querySelectorAll("style[data-plugin]").forEach((s) => s.remove());
  (globalThis as Record<string, unknown>).__fixtureUnloaded = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const view of editorViews.values()) view.destroy();
  editorViews.clear();
});

describe("PluginHost", () => {
  it("lists installed plugins and keeps the enabled list in community-plugins.json", async () => {
    installFixture();
    const { host } = await makeHost();
    await host.start();

    expect(host.list().map((p) => p.manifest.id)).toEqual(["fixture-plugin"]);
    expect(host.get("fixture-plugin")?.enabled).toBe(false);

    await host.enable("fixture-plugin");
    expect(JSON.parse(server.read(ENABLED_FILE)!)).toEqual(["fixture-plugin"]);

    await host.disable("fixture-plugin");
    expect(JSON.parse(server.read(ENABLED_FILE)!)).toEqual([]);
  });

  it("does not run plugins in a browser that has not allowed them", async () => {
    installFixture();
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    const { host } = await makeHost();
    await host.start();

    expect(host.get("fixture-plugin")?.enabled).toBe(true);
    expect(host.get("fixture-plugin")?.loaded).toBe(false);
    expect(host.app.plugins.ribbon).toHaveLength(0);

    await host.setAllowedHere(true);
    expect(host.get("fixture-plugin")?.loaded).toBe(true);
    expect(host.app.plugins.ribbon).toHaveLength(1);
  });

  it("runs an enabled plugin: settings data, commands, ribbon, status bar, styles and settings tab", async () => {
    installFixture();
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    server.put(`${DIR}/data.json`, JSON.stringify({ greeting: "Howdy", count: 4 }));
    setPluginsAllowedHere(true);
    const { host } = await makeHost();
    await host.start();

    const entry = host.get("fixture-plugin")!;
    expect(entry.error).toBeUndefined();
    expect(entry.loaded).toBe(true);

    // loadData / saveData go through .obsidian/plugins/<id>/data.json
    expect(JSON.parse(server.read(`${DIR}/data.json`)!)).toEqual({ greeting: "Howdy", count: 5 });

    // Commands are namespaced by plugin id and listed with the app's own commands.
    const ids = host.app.commands.listCommands().map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["app:test", "fixture-plugin:insert-greeting", "fixture-plugin:notice"]));

    // Ribbon and status bar elements
    expect(host.app.plugins.ribbon[0].title).toBe("Fixture ribbon");
    expect(host.app.plugins.ribbon[0].el.querySelector("svg")).not.toBeNull();
    host.app.plugins.ribbon[0].el.click();
    expect((host.app.plugins.plugins["fixture-plugin"] as unknown as { ribbonClicks: number }).ribbonClicks).toBe(1);
    expect(host.app.plugins.statusBar[0].textContent).toBe("Fixture loaded");

    // styles.css is injected
    expect(document.head.querySelector('style[data-plugin="fixture-plugin"]')?.textContent).toContain("rebeccapurple");

    // The settings tab renders with Setting controls
    const tab = host.app.plugins.settingTabs.get("fixture-plugin")!;
    tab.display();
    expect(tab.containerEl.querySelectorAll(".setting-item")).toHaveLength(2);
    const input = tab.containerEl.querySelector<HTMLInputElement>("input[type=text]")!;
    expect(input.value).toBe("Howdy");
    input.value = "Salut";
    input.dispatchEvent(new Event("input"));
    await vi.waitFor(() => expect(JSON.parse(server.read(`${DIR}/data.json`)!).greeting).toBe("Salut"));
  });

  it("runs editor commands against the active CodeMirror editor and respects check callbacks", async () => {
    installFixture();
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    setPluginsAllowedHere(true);
    const { host } = await makeHost();
    await host.start();

    const cm = new EditorView({ doc: "Say: ", parent: document.body, extensions: host.extensions.get() });
    editorViews.set("leaf-1", cm);
    cm.dispatch({ selection: { anchor: 5 } });

    // The plugin's editor extension is active in the editor
    expect(cm.dom.classList.contains("fixture-editor")).toBe(true);

    const view = host.app.workspace.getActiveViewOfType(MarkdownView);
    expect(view?.file?.path).toBe("Welcome.md");
    expect(host.app.executeCommand("fixture-plugin:insert-greeting")).toBe(true);
    expect(cm.state.doc.toString()).toBe("Say: Hello!");

    // Editor commands are unavailable in reading view; checkCallback ones follow the plugin's answer.
    state.mode = "preview";
    const insert = host.app.commands.findCommand("fixture-plugin:insert-greeting")!;
    expect(host.app.isCommandAvailable(insert)).toBe(false);
    expect(host.app.executeCommand("fixture-plugin:only-with-file")).toBe(true);
    state.path = null;
    expect(host.app.executeCommand("fixture-plugin:only-with-file")).toBe(false);
  });

  it("lets plugins post-process the reading view and add to file menus", async () => {
    installFixture();
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    setPluginsAllowedHere(true);
    const { host } = await makeHost();
    await host.start();

    const el = document.createElement("div");
    el.innerHTML = '<p><strong>bold</strong></p><pre><code class="language-fixture">shout\n</code></pre>';
    await host.app.plugins.postProcess(el, "Welcome.md", "**bold**\n```fixture\nshout\n```");
    expect(el.querySelector(".fixture-block")?.textContent).toBe("SHOUT");
    expect(el.querySelector("strong")?.classList.contains("fixture-strong")).toBe(true);

    const menu = host.fileMenu("Welcome.md", "file-explorer-context-menu");
    const items = menu.flatten().filter((i) => i !== "separator");
    expect(items.map((i) => (i as { title: string }).title)).toEqual(["Fixture: Welcome.md"]);
  });

  it("gives plugins vault events with stable TFile objects", async () => {
    installFixture();
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    setPluginsAllowedHere(true);
    const { host } = await makeHost();
    await host.start();

    const file = await host.app.vault.create("Folder/New note.md", "text");
    expect(file).toBeInstanceOf(TFile);
    expect(file.basename).toBe("New note");
    expect(file.parent?.path).toBe("Folder");
    expect(host.app.vault.getFileByPath("Folder/New note.md")).toBe(file);

    const plugin = host.app.plugins.plugins["fixture-plugin"] as unknown as { created: TFile[] };
    expect(plugin.created).toContain(file);
    expect(await host.app.vault.read(file)).toBe("text");

    await host.app.fileManager.processFrontMatter(file, (fm) => {
      fm.tags = ["a", "b"];
    });
    expect(server.read("Folder/New note.md")).toBe("---\ntags:\n  - a\n  - b\n---\ntext");
  });

  it("opens plugin views in the sidebar", async () => {
    installFixture();
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    setPluginsAllowedHere(true);
    const { host } = await makeHost();
    await host.start();

    const leaf = host.app.workspace.getRightLeaf(false);
    await leaf.setViewState({ type: "fixture-view", active: true });
    expect(host.app.workspace.getLeavesOfType("fixture-view")).toEqual([leaf]);
    expect(leaf.view.containerEl.textContent).toContain("Fixture view open");
    expect(revealed).toEqual([leaf.id]);
  });

  it("cleans up everything a plugin registered when it is turned off", async () => {
    installFixture();
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    setPluginsAllowedHere(true);
    const { host } = await makeHost();
    await host.start();
    await host.app.workspace.getRightLeaf(false).setViewState({ type: "fixture-view" });

    await host.disable("fixture-plugin");

    expect((globalThis as Record<string, unknown>).__fixtureUnloaded).toBe(1);
    expect(Object.keys(host.app.commands.commands)).toEqual([]);
    expect(host.app.plugins.ribbon).toEqual([]);
    expect(host.app.plugins.statusBar).toEqual([]);
    expect(host.app.plugins.settingTabs.size).toBe(0);
    expect(host.app.plugins.postProcessors).toEqual([]);
    expect(host.app.plugins.editorExtensions).toEqual([]);
    expect(host.app.workspace.getLeavesOfType("fixture-view")).toEqual([]);
    expect(document.head.querySelector('style[data-plugin="fixture-plugin"]')).toBeNull();

    // Events registered with registerEvent are gone too.
    await host.app.vault.create("After.md", "");
    const created = (host as unknown as { app: { plugins: { plugins: Record<string, unknown> } } }).app.plugins.plugins["fixture-plugin"];
    expect(created).toBeUndefined();
  });

  it("shows a plugin's EditorSuggest while typing and inserts the chosen suggestion", async () => {
    server.put(`${DIR}/manifest.json`, JSON.stringify(fixtureManifest));
    server.put(
      `${DIR}/main.js`,
      `const o = require("obsidian");
      class Emoji extends o.EditorSuggest {
        onTrigger(cursor, editor) {
          const line = editor.getLine(cursor.line).slice(0, cursor.ch);
          const m = /:([a-z]*)$/.exec(line);
          return m ? { start: { line: cursor.line, ch: cursor.ch - m[0].length }, end: cursor, query: m[1] } : null;
        }
        getSuggestions(ctx) { return ["smile", "sad"].filter((s) => s.startsWith(ctx.query)); }
        renderSuggestion(value, el) { el.setText(value); }
        selectSuggestion(value) { this.context.editor.replaceRange(":" + value + ":", this.context.start, this.context.end); }
      }
      module.exports = class extends o.Plugin { onload() { this.registerEditorSuggest(new Emoji(this.app)); } };`,
    );
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    setPluginsAllowedHere(true);
    const { host } = await makeHost();
    await host.start();

    const cm = new EditorView({ doc: "Hi ", parent: document.body, extensions: host.extensions.get() });
    editorViews.set("leaf-1", cm);
    const type = (text: string) =>
      cm.dispatch({ changes: { from: cm.state.doc.length, insert: text }, selection: { anchor: cm.state.doc.length + text.length }, userEvent: "input.type" });

    type(":s");
    await vi.waitFor(() => expect([...document.querySelectorAll(".mod-editor-suggest .suggestion-item")].map((e) => e.textContent)).toEqual(["smile", "sad"]));
    type("m");
    await vi.waitFor(() => expect(document.querySelectorAll(".mod-editor-suggest .suggestion-item")).toHaveLength(1));

    cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(cm.state.doc.toString()).toBe("Hi :smile:");
    expect(document.querySelector(".mod-editor-suggest")).toBeNull();
  });

  it("records a plugin that fails to load instead of breaking the app", async () => {
    server.put(`${DIR}/manifest.json`, JSON.stringify(fixtureManifest));
    server.put(`${DIR}/main.js`, `module.exports = class extends require("obsidian").Plugin { onload() { require("fs"); } };`);
    server.put(ENABLED_FILE, JSON.stringify(["fixture-plugin"]));
    setPluginsAllowedHere(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { host } = await makeHost();
    await host.start();

    const entry = host.get("fixture-plugin")!;
    expect(entry.loaded).toBe(false);
    expect(entry.error).toContain('Module "fs" is not available');
    expect(host.app.workspace.layoutReady).toBe(true);
  });

  it("installs from the directory through the server, then can uninstall", async () => {
    server.releases.set("fixture-plugin", {
      "manifest.json": JSON.stringify(fixtureManifest),
      "main.js": fixtureMain,
    });
    const { host } = await makeHost();
    await host.start();
    expect(host.list()).toEqual([]);

    const manifest = await host.install("fixture-plugin");
    expect(manifest.version).toBe("1.0.0");
    expect(host.get("fixture-plugin")?.manifest.name).toBe("Fixture plugin");

    await host.uninstall("fixture-plugin");
    expect(host.list()).toEqual([]);
    expect(server.read(`${DIR}/main.js`)).toBeUndefined();
  });
});
