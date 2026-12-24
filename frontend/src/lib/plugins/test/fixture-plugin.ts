// A small plugin built the way community plugins ship: CommonJS main.js that requires "obsidian" and the
// CodeMirror packages, exporting a Plugin subclass. It exercises the parts of the API most plugins use.

export const fixtureManifest = {
  id: "fixture-plugin",
  name: "Fixture plugin",
  version: "1.0.0",
  minAppVersion: "1.0.0",
  description: "Used by the tests.",
  author: "Tests",
  isDesktopOnly: false,
};

export const fixtureMain = `
"use strict";
var obsidian = require("obsidian");
var view = require("@codemirror/view");

var DEFAULTS = { greeting: "Hello", count: 0 };

class FixtureTab extends obsidian.PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    this.containerEl.empty();
    new obsidian.Setting(this.containerEl)
      .setName("Greeting")
      .setDesc("What to say")
      .addText((t) => t.setValue(this.plugin.settings.greeting).onChange(async (v) => {
        this.plugin.settings.greeting = v;
        await this.plugin.saveSettings();
      }));
    new obsidian.Setting(this.containerEl).setName("Loud").addToggle((t) => t.setValue(false));
  }
}

class FixtureView extends obsidian.ItemView {
  getViewType() { return "fixture-view"; }
  getDisplayText() { return "Fixture view"; }
  getIcon() { return "dice"; }
  async onOpen() { this.contentEl.createEl("h4", { text: "Fixture view open" }); }
}

class FixturePlugin extends obsidian.Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.settings.count++;
    await this.saveSettings();
    this.created = [];

    this.addCommand({
      id: "insert-greeting",
      name: "Insert greeting",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "g" }],
      editorCallback: (editor) => editor.replaceSelection(this.settings.greeting + "!"),
    });
    this.addCommand({
      id: "only-with-file",
      name: "Only with a file",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) this.lastFile = file.path;
        return true;
      },
    });
    this.addCommand({ id: "notice", name: "Show notice", callback: () => new obsidian.Notice("Hi from fixture") });

    this.addRibbonIcon("dice", "Fixture ribbon", () => { this.ribbonClicks = (this.ribbonClicks || 0) + 1; });
    this.status = this.addStatusBarItem();
    this.status.setText("Fixture loaded");
    this.addSettingTab(new FixtureTab(this.app, this));
    this.registerView("fixture-view", (leaf) => new FixtureView(leaf));

    this.registerEvent(this.app.vault.on("create", (file) => this.created.push(file)));
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      menu.addItem((item) => item.setTitle("Fixture: " + file.name).setIcon("dice").onClick(() => { this.menuClicked = file.path; }));
    }));
    this.registerMarkdownCodeBlockProcessor("fixture", (source, el) => {
      el.createDiv({ cls: "fixture-block", text: source.toUpperCase() });
    });
    this.registerMarkdownPostProcessor((el) => {
      el.querySelectorAll("strong").forEach((s) => s.addClass("fixture-strong"));
    });
    this.registerEditorExtension(view.EditorView.editorAttributes.of({ class: "fixture-editor" }));
  }
  onunload() { globalThis.__fixtureUnloaded = (globalThis.__fixtureUnloaded || 0) + 1; }
  async saveSettings() { await this.saveData(this.settings); }
}

module.exports = FixturePlugin;
`;

export const fixtureStyles = `.fixture-block { color: rebeccapurple; }`;
