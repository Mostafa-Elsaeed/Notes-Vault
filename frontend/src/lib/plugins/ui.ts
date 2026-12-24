// Obsidian's UI building blocks for plugins: icons, Notice, Modal, Setting and its controls, Menu and the
// suggestion modals. They build plain DOM with the same class names as Obsidian, which the app's CSS styles.

/* eslint-disable @typescript-eslint/no-unused-vars -- stubs keep Obsidian's signatures */

/* eslint-disable @typescript-eslint/no-explicit-any */

import { createElement as createLucide, icons as lucideIcons } from "lucide";
import { Component } from "./component";

// ---------- icons ----------

const customIcons = new Map<string, string>();

function pascal(name: string) {
  return name
    .replace(/^lucide-/, "")
    .split(/[-_ ]/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join("");
}

// Obsidian's own names for a few common icons.
const ALIASES: Record<string, string> = {
  "dice": "dice-5",
  "document": "file-text",
  "documents": "files",
  "pencil": "pencil",
  "gear": "settings",
  "cross": "x",
  "checkmark": "check",
  "check-small": "check",
  "right-arrow": "arrow-right",
  "left-arrow": "arrow-left",
  "up-arrow-with-tail": "arrow-up",
  "down-arrow-with-tail": "arrow-down",
  "go-to-file": "file-search",
  "create-new": "file-plus",
  "trash": "trash-2",
  "search": "search",
  "info": "info",
  "help": "help-circle",
  "calendar-with-checkmark": "calendar-check",
  "sheets-in-box": "archive",
  "vertical-three-dots": "more-vertical",
  "three-horizontal-bars": "menu",
  "reset": "rotate-ccw",
  "sync": "refresh-cw",
  "link": "link",
  "lines-of-text": "align-left",
  "bullet-list": "list",
  "star": "star",
  "popup-open": "external-link",
  "clock": "clock",
};

export function getIcon(name: string): SVGSVGElement | null {
  const custom = customIcons.get(name);
  if (custom) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.classList.add("svg-icon", name);
    svg.innerHTML = custom;
    return svg;
  }
  const node = (lucideIcons as Record<string, any>)[pascal(ALIASES[name] ?? name)];
  if (!node) return null;
  const svg = createLucide(node) as unknown as SVGSVGElement;
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.classList.add("svg-icon", name.startsWith("lucide-") ? name : `lucide-${name}`);
  return svg;
}

export function setIcon(parent: HTMLElement, name: string, _size?: number) {
  parent.empty();
  const svg = getIcon(name);
  if (svg) parent.appendChild(svg);
}

export function addIcon(name: string, svgContent: string) {
  customIcons.set(name, svgContent);
}

export function removeIcon(name: string) {
  customIcons.delete(name);
}

export function getIconIds() {
  return [...customIcons.keys(), ...Object.keys(lucideIcons).map((k) => `lucide-${k.replace(/[A-Z]/g, (c, i) => (i ? "-" : "") + c.toLowerCase())}`)];
}

export function setTooltip(el: HTMLElement, tooltip: string, _options?: unknown) {
  el.setAttribute("aria-label", tooltip);
  el.title = tooltip;
}

// ---------- Notice ----------

function noticeContainer() {
  let container = document.querySelector<HTMLElement>(".notice-container.mod-plugins");
  if (!container) {
    container = document.body.createDiv({ cls: "notice-container mod-plugins" });
  }
  return container;
}

export class Notice {
  noticeEl: HTMLElement;
  containerEl: HTMLElement;
  messageEl: HTMLElement;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(message: string | DocumentFragment, duration?: number) {
    this.containerEl = noticeContainer();
    this.noticeEl = this.containerEl.createDiv({ cls: "notice" });
    this.messageEl = this.noticeEl.createDiv({ cls: "notice-message" });
    this.setMessage(message);
    this.noticeEl.addEventListener("click", () => this.hide());
    if (duration !== 0) this.timer = setTimeout(() => this.hide(), duration ?? 5000);
  }

  setMessage(message: string | DocumentFragment) {
    this.messageEl.setText(message);
    return this;
  }

  hide() {
    if (this.timer) clearTimeout(this.timer);
    this.noticeEl.remove();
  }
}

// ---------- Scope / Keymap ----------

export class Scope {
  private keys: { modifiers: string[]; key: string | null; func: (evt: KeyboardEvent) => any }[] = [];

  constructor(public parent?: Scope) {}

  register(modifiers: string[] | null, key: string | null, func: (evt: KeyboardEvent, ctx: unknown) => any) {
    const handler = { modifiers: modifiers ?? [], key, func: (e: KeyboardEvent) => func(e, { key, modifiers }) };
    this.keys.push(handler);
    return handler;
  }

  unregister(handler: unknown) {
    this.keys = this.keys.filter((k) => k !== handler);
  }

  /** Returns false when a handler consumed the event. */
  handle(evt: KeyboardEvent): boolean {
    for (const k of this.keys) {
      if (k.key !== null && k.key.toLowerCase() !== evt.key.toLowerCase()) continue;
      if (!Keymap.matchModifiers(evt, k.modifiers)) continue;
      if (k.func(evt) === false) return false;
    }
    return true;
  }
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "");

export const Keymap = {
  isModifier(evt: MouseEvent | KeyboardEvent, modifier: string) {
    switch (modifier) {
      case "Mod":
        return isMac ? evt.metaKey : evt.ctrlKey;
      case "Ctrl":
        return evt.ctrlKey;
      case "Meta":
        return evt.metaKey;
      case "Shift":
        return evt.shiftKey;
      case "Alt":
        return evt.altKey;
      default:
        return false;
    }
  },
  isModEvent(evt?: MouseEvent | KeyboardEvent | null): boolean | "tab" | "split" | "window" {
    if (!evt) return false;
    return (isMac ? evt.metaKey : evt.ctrlKey) || (evt as MouseEvent).button === 1 ? "tab" : false;
  },
  matchModifiers(evt: MouseEvent | KeyboardEvent, modifiers: string[]) {
    const wanted = new Set(modifiers.map((m) => (m === "Mod" ? (isMac ? "Meta" : "Ctrl") : m)));
    return (
      evt.ctrlKey === wanted.has("Ctrl") &&
      evt.metaKey === wanted.has("Meta") &&
      evt.shiftKey === wanted.has("Shift") &&
      evt.altKey === wanted.has("Alt")
    );
  },
};

// ---------- Modal ----------

export class Modal {
  app: any;
  scope = new Scope();
  containerEl: HTMLElement;
  bgEl: HTMLElement;
  modalEl: HTMLElement;
  titleEl: HTMLElement;
  contentEl: HTMLElement;
  shouldRestoreSelection = true;
  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (this.scope.handle(e) === false) {
      e.preventDefault();
    }
  };

  constructor(app: any) {
    this.app = app;
    this.containerEl = createDiv({ cls: "modal-container mod-dim" });
    this.bgEl = this.containerEl.createDiv({ cls: "modal-bg" });
    this.modalEl = this.containerEl.createDiv({ cls: "modal" });
    const close = this.modalEl.createDiv({ cls: "modal-close-button", attr: { "aria-label": "Close" } });
    close.setText("×");
    close.addEventListener("click", () => this.close());
    this.titleEl = this.modalEl.createDiv({ cls: "modal-title" });
    this.contentEl = this.modalEl.createDiv({ cls: "modal-content" });
    this.bgEl.addEventListener("mousedown", () => this.close());
  }

  open() {
    document.body.appendChild(this.containerEl);
    window.addEventListener("keydown", this.onKey, true);
    this.onOpen();
  }

  close() {
    if (!this.containerEl.isConnected) return;
    window.removeEventListener("keydown", this.onKey, true);
    this.containerEl.remove();
    this.onClose();
  }

  setTitle(title: string) {
    this.titleEl.setText(title);
    return this;
  }

  setContent(content: string | DocumentFragment) {
    this.contentEl.setText(content);
    return this;
  }

  onOpen(): void | Promise<void> {}

  onClose(): void {}
}

// ---------- Setting and its controls ----------

export class BaseComponent {
  disabled = false;

  then(cb: (component: this) => any) {
    cb(this);
    return this;
  }

  setDisabled(disabled: boolean) {
    this.disabled = disabled;
    return this;
  }
}

export abstract class ValueComponent<T> extends BaseComponent {
  registerOptionListener(listeners: Record<string, (value?: T) => T>, key: string) {
    listeners[key] = (value?: T) => {
      if (value !== undefined) this.setValue(value);
      return this.getValue();
    };
    return this;
  }

  abstract getValue(): T;

  abstract setValue(value: T): this;
}

abstract class InputComponent<T, E extends HTMLInputElement | HTMLTextAreaElement> extends ValueComponent<string> {
  protected changeCallback?: (value: string) => any;

  constructor(public inputEl: E) {
    super();
    inputEl.addEventListener("input", () => this.changeCallback?.(inputEl.value));
  }

  getValue() {
    return this.inputEl.value;
  }

  setValue(value: string) {
    this.inputEl.value = value ?? "";
    return this;
  }

  setPlaceholder(placeholder: string) {
    this.inputEl.placeholder = placeholder;
    return this;
  }

  onChange(callback: (value: string) => any) {
    this.changeCallback = callback;
    return this;
  }

  onChanged() {
    this.changeCallback?.(this.getValue());
  }

  setDisabled(disabled: boolean) {
    super.setDisabled(disabled);
    this.inputEl.disabled = disabled;
    return this;
  }

  protected unused?: T;
}

export class TextComponent extends InputComponent<string, HTMLInputElement> {
  constructor(containerEl: HTMLElement) {
    super(containerEl.createEl("input", { type: "text", cls: "setting-input" }));
  }
}

export class SearchComponent extends TextComponent {
  clearButtonEl: HTMLElement;

  constructor(containerEl: HTMLElement) {
    super(containerEl);
    this.inputEl.type = "search";
    this.clearButtonEl = containerEl.createDiv({ cls: "search-input-clear-button" });
    this.clearButtonEl.addEventListener("click", () => {
      this.setValue("");
      this.onChanged();
    });
  }
}

export class TextAreaComponent extends InputComponent<string, HTMLTextAreaElement> {
  constructor(containerEl: HTMLElement) {
    super(containerEl.createEl("textarea", { cls: "setting-input" }));
  }
}

export class MomentFormatComponent extends TextComponent {
  sampleEl?: HTMLElement;

  setDefaultFormat(format: string) {
    this.setPlaceholder(format);
    return this;
  }

  setSampleEl(el: HTMLElement) {
    this.sampleEl = el;
    return this;
  }
}

export class ToggleComponent extends ValueComponent<boolean> {
  toggleEl: HTMLElement;
  private value = false;
  private changeCallback?: (value: boolean) => any;

  constructor(containerEl: HTMLElement) {
    super();
    this.toggleEl = containerEl.createDiv({ cls: "checkbox-container", attr: { role: "switch", tabindex: 0 } });
    this.toggleEl.createEl("input", { type: "checkbox", attr: { tabindex: -1 } });
    const flip = () => {
      if (this.disabled) return;
      this.setValue(!this.value);
      this.changeCallback?.(this.value);
    };
    this.toggleEl.addEventListener("click", flip);
    this.toggleEl.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        flip();
      }
    });
  }

  getValue() {
    return this.value;
  }

  setValue(on: boolean) {
    this.value = !!on;
    this.toggleEl.toggleClass("is-enabled", this.value);
    this.toggleEl.setAttribute("aria-checked", String(this.value));
    return this;
  }

  setTooltip(tooltip: string) {
    setTooltip(this.toggleEl, tooltip);
    return this;
  }

  onClick() {
    this.toggleEl.click();
  }

  onChange(callback: (value: boolean) => any) {
    this.changeCallback = callback;
    return this;
  }

  setDisabled(disabled: boolean) {
    super.setDisabled(disabled);
    this.toggleEl.toggleClass("is-disabled", disabled);
    return this;
  }
}

export class DropdownComponent extends ValueComponent<string> {
  selectEl: HTMLSelectElement;
  private changeCallback?: (value: string) => any;

  constructor(containerEl: HTMLElement) {
    super();
    this.selectEl = containerEl.createEl("select", { cls: "dropdown" });
    this.selectEl.addEventListener("change", () => this.changeCallback?.(this.selectEl.value));
  }

  addOption(value: string, display: string) {
    this.selectEl.createEl("option", { value, text: display });
    return this;
  }

  addOptions(options: Record<string, string>) {
    for (const [value, display] of Object.entries(options)) this.addOption(value, display);
    return this;
  }

  getValue() {
    return this.selectEl.value;
  }

  setValue(value: string) {
    this.selectEl.value = value;
    return this;
  }

  onChange(callback: (value: string) => any) {
    this.changeCallback = callback;
    return this;
  }

  setDisabled(disabled: boolean) {
    super.setDisabled(disabled);
    this.selectEl.disabled = disabled;
    return this;
  }
}

export class SliderComponent extends ValueComponent<number> {
  sliderEl: HTMLInputElement;
  private changeCallback?: (value: number) => any;

  constructor(containerEl: HTMLElement) {
    super();
    this.sliderEl = containerEl.createEl("input", { type: "range", cls: "slider" });
    this.sliderEl.addEventListener("input", () => this.changeCallback?.(this.getValue()));
  }

  setLimits(min: number | null, max: number | null, step: number | "any") {
    if (min !== null) this.sliderEl.min = String(min);
    if (max !== null) this.sliderEl.max = String(max);
    this.sliderEl.step = String(step);
    return this;
  }

  setDynamicTooltip() {
    this.sliderEl.addEventListener("input", () => (this.sliderEl.title = this.sliderEl.value));
    return this;
  }

  showTooltip() {}

  setInstant(_instant: boolean) {
    return this;
  }

  getValue() {
    return Number(this.sliderEl.value);
  }

  setValue(value: number) {
    this.sliderEl.value = String(value);
    this.sliderEl.title = String(value);
    return this;
  }

  getValuePretty() {
    return this.sliderEl.value;
  }

  onChange(callback: (value: number) => any) {
    this.changeCallback = callback;
    return this;
  }

  setDisabled(disabled: boolean) {
    super.setDisabled(disabled);
    this.sliderEl.disabled = disabled;
    return this;
  }
}

export class ColorComponent extends ValueComponent<string> {
  colorPickerEl: HTMLInputElement;
  private changeCallback?: (value: string) => any;

  constructor(containerEl: HTMLElement) {
    super();
    this.colorPickerEl = containerEl.createEl("input", { type: "color" });
    this.colorPickerEl.addEventListener("input", () => this.changeCallback?.(this.colorPickerEl.value));
  }

  getValue() {
    return this.colorPickerEl.value;
  }

  setValue(value: string) {
    this.colorPickerEl.value = value;
    return this;
  }

  getValueRgb() {
    const hex = this.colorPickerEl.value.replace("#", "");
    return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) };
  }

  getValueHsl() {
    return { h: 0, s: 0, l: 0 };
  }

  setValueRgb(rgb: { r: number; g: number; b: number }) {
    return this.setValue("#" + [rgb.r, rgb.g, rgb.b].map((n) => n.toString(16).padStart(2, "0")).join(""));
  }

  setValueHsl(_hsl: unknown) {
    return this;
  }

  onChange(callback: (value: string) => any) {
    this.changeCallback = callback;
    return this;
  }
}

export class ButtonComponent extends BaseComponent {
  buttonEl: HTMLButtonElement;

  constructor(containerEl: HTMLElement) {
    super();
    this.buttonEl = containerEl.createEl("button");
  }

  setButtonText(name: string) {
    this.buttonEl.setText(name);
    return this;
  }

  setIcon(icon: string) {
    setIcon(this.buttonEl, icon);
    return this;
  }

  setTooltip(tooltip: string) {
    setTooltip(this.buttonEl, tooltip);
    return this;
  }

  setCta() {
    this.buttonEl.addClass("mod-cta");
    return this;
  }

  removeCta() {
    this.buttonEl.removeClass("mod-cta");
    return this;
  }

  setWarning() {
    this.buttonEl.addClass("mod-warning");
    return this;
  }

  setClass(cls: string) {
    this.buttonEl.addClass(cls);
    return this;
  }

  onClick(callback: (evt: MouseEvent) => any) {
    this.buttonEl.addEventListener("click", (e) => {
      if (!this.disabled) callback(e);
    });
    return this;
  }

  setDisabled(disabled: boolean) {
    super.setDisabled(disabled);
    this.buttonEl.disabled = disabled;
    return this;
  }
}

export class ExtraButtonComponent extends BaseComponent {
  extraSettingsEl: HTMLElement;

  constructor(containerEl: HTMLElement) {
    super();
    this.extraSettingsEl = containerEl.createDiv({ cls: "clickable-icon extra-setting-button" });
  }

  setIcon(icon: string) {
    setIcon(this.extraSettingsEl, icon);
    return this;
  }

  setTooltip(tooltip: string) {
    setTooltip(this.extraSettingsEl, tooltip);
    return this;
  }

  onClick(callback: () => any) {
    this.extraSettingsEl.addEventListener("click", () => {
      if (!this.disabled) callback();
    });
    return this;
  }
}

export class ProgressBarComponent extends ValueComponent<number> {
  progressBar: HTMLElement;
  private value = 0;

  constructor(containerEl: HTMLElement) {
    super();
    this.progressBar = containerEl.createDiv({ cls: "setting-progress-bar" });
  }

  getValue() {
    return this.value;
  }

  setValue(value: number) {
    this.value = value;
    this.progressBar.style.width = `${value}%`;
    return this;
  }
}

export class Setting {
  settingEl: HTMLElement;
  infoEl: HTMLElement;
  nameEl: HTMLElement;
  descEl: HTMLElement;
  controlEl: HTMLElement;
  components: BaseComponent[] = [];

  constructor(containerEl: HTMLElement) {
    this.settingEl = containerEl.createDiv({ cls: "setting-item" });
    this.infoEl = this.settingEl.createDiv({ cls: "setting-item-info" });
    this.nameEl = this.infoEl.createDiv({ cls: "setting-item-name" });
    this.descEl = this.infoEl.createDiv({ cls: "setting-item-description" });
    this.controlEl = this.settingEl.createDiv({ cls: "setting-item-control" });
  }

  setName(name: string | DocumentFragment) {
    this.nameEl.setText(name);
    return this;
  }

  setDesc(desc: string | DocumentFragment) {
    this.descEl.setText(desc);
    return this;
  }

  setClass(cls: string) {
    this.settingEl.addClass(cls);
    return this;
  }

  setTooltip(tooltip: string) {
    setTooltip(this.nameEl, tooltip);
    return this;
  }

  setHeading() {
    this.settingEl.addClass("setting-item-heading");
    return this;
  }

  setDisabled(disabled: boolean) {
    this.settingEl.toggleClass("is-disabled", disabled);
    for (const c of this.components) c.setDisabled(disabled);
    return this;
  }

  private add<T extends BaseComponent>(component: T, cb: (c: T) => any) {
    this.components.push(component);
    cb(component);
    return this;
  }

  addButton(cb: (c: ButtonComponent) => any) {
    return this.add(new ButtonComponent(this.controlEl), cb);
  }

  addExtraButton(cb: (c: ExtraButtonComponent) => any) {
    return this.add(new ExtraButtonComponent(this.controlEl), cb);
  }

  addToggle(cb: (c: ToggleComponent) => any) {
    return this.add(new ToggleComponent(this.controlEl), cb);
  }

  addText(cb: (c: TextComponent) => any) {
    return this.add(new TextComponent(this.controlEl), cb);
  }

  addSearch(cb: (c: SearchComponent) => any) {
    return this.add(new SearchComponent(this.controlEl), cb);
  }

  addTextArea(cb: (c: TextAreaComponent) => any) {
    return this.add(new TextAreaComponent(this.controlEl), cb);
  }

  addMomentFormat(cb: (c: MomentFormatComponent) => any) {
    return this.add(new MomentFormatComponent(this.controlEl), cb);
  }

  addDropdown(cb: (c: DropdownComponent) => any) {
    return this.add(new DropdownComponent(this.controlEl), cb);
  }

  addColorPicker(cb: (c: ColorComponent) => any) {
    return this.add(new ColorComponent(this.controlEl), cb);
  }

  addProgressBar(cb: (c: ProgressBarComponent) => any) {
    return this.add(new ProgressBarComponent(this.controlEl), cb);
  }

  addSlider(cb: (c: SliderComponent) => any) {
    return this.add(new SliderComponent(this.controlEl), cb);
  }

  then(cb: (setting: this) => any) {
    cb(this);
    return this;
  }

  clear() {
    this.controlEl.empty();
    this.components = [];
    return this;
  }
}

// ---------- Menu ----------

export class MenuItem {
  title: string | DocumentFragment = "";
  icon: string | null = null;
  section = "";
  checked: boolean | null = null;
  disabled = false;
  warning = false;
  isLabel = false;
  callback?: (evt: MouseEvent | KeyboardEvent) => any;
  submenu?: Menu;

  setTitle(title: string | DocumentFragment) {
    this.title = title;
    return this;
  }

  setIcon(icon: string | null) {
    this.icon = icon;
    return this;
  }

  setSection(section: string) {
    this.section = section;
    return this;
  }

  setChecked(checked: boolean | null) {
    this.checked = checked;
    return this;
  }

  setDisabled(disabled: boolean) {
    this.disabled = disabled;
    return this;
  }

  setWarning(warning: boolean) {
    this.warning = warning;
    return this;
  }

  setIsLabel(isLabel: boolean) {
    this.isLabel = isLabel;
    return this;
  }

  onClick(callback: (evt: MouseEvent | KeyboardEvent) => any) {
    this.callback = callback;
    return this;
  }

  setSubmenu() {
    this.submenu = new Menu();
    return this.submenu;
  }
}

export class Menu extends Component {
  items: (MenuItem | "separator")[] = [];
  dom: HTMLElement;
  private hideCallbacks: (() => any)[] = [];
  private onOutside = (e: Event) => {
    if (e instanceof KeyboardEvent && e.key !== "Escape") return;
    if (e.type === "mousedown" && this.dom.contains(e.target as Node)) return;
    this.hide();
  };

  constructor() {
    super();
    this.dom = createDiv({ cls: "menu", attr: { role: "menu" } });
  }

  setNoIcon() {
    return this;
  }

  setUseNativeMenu(_native: boolean) {
    return this;
  }

  addItem(cb: (item: MenuItem) => any) {
    const item = new MenuItem();
    cb(item);
    this.items.push(item);
    return this;
  }

  addSeparator() {
    this.items.push("separator");
    return this;
  }

  /** Items of a submenu are shown in place, after a separator. */
  flatten(): (MenuItem | "separator")[] {
    const out: (MenuItem | "separator")[] = [];
    let section: string | null = null;
    for (const item of this.items) {
      if (item === "separator") {
        out.push(item);
        continue;
      }
      if (section !== null && item.section !== section && out.length && out[out.length - 1] !== "separator") out.push("separator");
      section = item.section;
      out.push(item);
      if (item.submenu) out.push("separator", ...item.submenu.flatten());
    }
    return out;
  }

  showAtMouseEvent(evt: MouseEvent) {
    evt.preventDefault?.();
    return this.showAtPosition({ x: evt.clientX, y: evt.clientY });
  }

  showAtPosition(position: { x: number; y: number; width?: number; overlap?: boolean; left?: boolean }) {
    this.dom.empty();
    for (const item of this.flatten()) {
      if (item === "separator") {
        this.dom.createDiv({ cls: "menu-separator" });
        continue;
      }
      const el = this.dom.createDiv({ cls: "menu-item", attr: { role: "menuitem" } });
      el.toggleClass("is-warning", item.warning);
      el.toggleClass("is-disabled", item.disabled || item.isLabel);
      const icon = el.createSpan({ cls: "menu-item-icon" });
      if (item.checked) setIcon(icon, "check");
      else if (item.icon) setIcon(icon, item.icon);
      el.createSpan({ cls: "menu-item-title" }).setText(item.title);
      el.addEventListener("click", (e) => {
        if (item.disabled || item.isLabel) return;
        this.hide();
        item.callback?.(e);
      });
    }
    document.body.appendChild(this.dom);
    const { width, height } = this.dom.getBoundingClientRect();
    this.dom.style.left = `${Math.max(4, Math.min(position.x, window.innerWidth - width - 8))}px`;
    this.dom.style.top = `${Math.max(4, Math.min(position.y, window.innerHeight - height - 8))}px`;
    setTimeout(() => {
      window.addEventListener("mousedown", this.onOutside, true);
      window.addEventListener("keydown", this.onOutside, true);
    });
    this.load();
    return this;
  }

  hide() {
    if (!this.dom.isConnected) return this;
    window.removeEventListener("mousedown", this.onOutside, true);
    window.removeEventListener("keydown", this.onOutside, true);
    this.dom.remove();
    this.unload();
    for (const cb of this.hideCallbacks) cb();
    return this;
  }

  close() {
    this.hide();
  }

  onHide(callback: () => any) {
    this.hideCallbacks.push(callback);
  }

  static forEvent(evt: MouseEvent) {
    const menu = new Menu();
    setTimeout(() => {
      if (menu.items.length) menu.showAtMouseEvent(evt);
    });
    return menu;
  }
}

// ---------- fuzzy search + suggestion modals ----------

export interface SearchResult {
  score: number;
  matches: [number, number][];
}

export interface FuzzyMatch<T> {
  item: T;
  match: SearchResult;
}

export function prepareFuzzySearch(query: string): (text: string) => SearchResult | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  return (text: string) => {
    if (!q) return { score: 0, matches: [] };
    const t = text.toLowerCase();
    const matches: [number, number][] = [];
    let ti = 0;
    let score = 0;
    for (const ch of q) {
      const found = t.indexOf(ch, ti);
      if (found < 0) return null;
      if (matches.length && matches[matches.length - 1][1] === found) matches[matches.length - 1][1]++;
      else matches.push([found, found + 1]);
      score -= found - ti;
      ti = found + 1;
    }
    return { score, matches };
  };
}

export function prepareSimpleSearch(query: string): (text: string) => SearchResult | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (text: string) => {
    const t = text.toLowerCase();
    const matches: [number, number][] = [];
    for (const w of words) {
      const i = t.indexOf(w);
      if (i < 0) return null;
      matches.push([i, i + w.length]);
    }
    return { score: -matches.reduce((s, m) => s + m[0], 0), matches };
  };
}

export function fuzzySearch(q: (text: string) => SearchResult | null, text: string) {
  return q(text);
}

export function renderMatches(el: HTMLElement | DocumentFragment, text: string, matches: [number, number][] | null, offset = 0) {
  let at = 0;
  for (const [a, b] of matches ?? []) {
    const start = a + offset;
    const end = b + offset;
    if (start < at || start < 0) continue;
    if (start > at) el.appendChild(document.createTextNode(text.slice(at, start)));
    (el as HTMLElement).createSpan?.({ cls: "suggestion-highlight", text: text.slice(start, end) });
    at = end;
  }
  if (at < text.length) el.appendChild(document.createTextNode(text.slice(at)));
}

export function renderResults(el: HTMLElement, text: string, result: SearchResult, offset?: number) {
  renderMatches(el, text, result.matches, offset);
}

export function sortSearchResults(results: { match: SearchResult }[]) {
  results.sort((a, b) => b.match.score - a.match.score);
}

export abstract class SuggestModal<T> extends Modal {
  limit = 100;
  emptyStateText = "No results found.";
  inputEl: HTMLInputElement;
  resultContainerEl: HTMLElement;
  private instructionsEl: HTMLElement;
  private items: T[] = [];
  private selected = 0;

  constructor(app: any) {
    super(app);
    this.modalEl.className = "prompt";
    this.containerEl.addClass("mod-prompt");
    this.modalEl.empty();
    const inputContainer = this.modalEl.createDiv({ cls: "prompt-input-container" });
    this.inputEl = inputContainer.createEl("input", { cls: "prompt-input", attr: { enterkeyhint: "done" } });
    this.resultContainerEl = this.modalEl.createDiv({ cls: "prompt-results" });
    this.instructionsEl = this.modalEl.createDiv({ cls: "prompt-instructions" });
    this.inputEl.addEventListener("input", () => this.updateSuggestions());
    this.inputEl.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        this.select(this.selected + (e.key === "ArrowDown" ? 1 : -1));
      } else if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        this.choose(this.selected, e);
      }
    });
  }

  setPlaceholder(placeholder: string) {
    this.inputEl.placeholder = placeholder;
  }

  setInstructions(instructions: { command: string; purpose: string }[]) {
    this.instructionsEl.empty();
    for (const i of instructions) {
      const el = this.instructionsEl.createDiv({ cls: "prompt-instruction" });
      el.createSpan({ cls: "prompt-instruction-command", text: i.command });
      el.createSpan({ text: ` ${i.purpose}` });
    }
  }

  onOpen() {
    this.inputEl.focus();
    void this.updateSuggestions();
  }

  async updateSuggestions() {
    const items = await this.getSuggestions(this.inputEl.value);
    this.items = items.slice(0, this.limit);
    this.resultContainerEl.empty();
    if (this.items.length === 0) {
      this.resultContainerEl.createDiv({ cls: "suggestion-empty", text: this.emptyStateText });
      return;
    }
    this.items.forEach((item, i) => {
      const el = this.resultContainerEl.createDiv({ cls: "suggestion-item" });
      this.renderSuggestion(item, el);
      el.addEventListener("mousemove", () => this.select(i));
      el.addEventListener("click", (e) => this.choose(i, e));
    });
    this.select(0);
  }

  private select(i: number) {
    const els = [...this.resultContainerEl.querySelectorAll(".suggestion-item")];
    if (!els.length) return;
    this.selected = (i + els.length) % els.length;
    els.forEach((el, j) => el.toggleClass("is-selected", j === this.selected));
    els[this.selected].scrollIntoView({ block: "nearest" });
  }

  private choose(i: number, evt: MouseEvent | KeyboardEvent) {
    const item = this.items[i];
    if (item === undefined) return;
    this.selectSuggestion(item, evt);
  }

  selectSuggestion(value: T, evt: MouseEvent | KeyboardEvent) {
    this.close();
    this.onChooseSuggestion(value, evt);
  }

  abstract getSuggestions(query: string): T[] | Promise<T[]>;

  abstract renderSuggestion(value: T, el: HTMLElement): void;

  abstract onChooseSuggestion(item: T, evt: MouseEvent | KeyboardEvent): void;
}

export abstract class FuzzySuggestModal<T> extends SuggestModal<FuzzyMatch<T>> {
  getSuggestions(query: string): FuzzyMatch<T>[] {
    const search = prepareFuzzySearch(query);
    const results: FuzzyMatch<T>[] = [];
    for (const item of this.getItems()) {
      const match = search(this.getItemText(item));
      if (match) results.push({ item, match });
    }
    if (query) sortSearchResults(results);
    return results;
  }

  renderSuggestion(result: FuzzyMatch<T>, el: HTMLElement) {
    renderResults(el, this.getItemText(result.item), result.match);
  }

  onChooseSuggestion(result: FuzzyMatch<T>, evt: MouseEvent | KeyboardEvent) {
    this.onChooseItem(result.item, evt);
  }

  abstract getItems(): T[];

  abstract getItemText(item: T): string;

  abstract onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;
}

/** Suggestions under a text input, e.g. a folder picker in a plugin's settings. */
export abstract class AbstractInputSuggest<T> {
  limit = 100;
  private el: HTMLElement;

  constructor(
    public app: any,
    public textInputEl: HTMLInputElement | HTMLDivElement,
  ) {
    this.el = createDiv({ cls: "suggestion-container" });
    textInputEl.addEventListener("input", () => void this.update());
    textInputEl.addEventListener("focus", () => void this.update());
    textInputEl.addEventListener("blur", () => setTimeout(() => this.close(), 150));
  }

  private value() {
    return this.textInputEl instanceof HTMLInputElement ? this.textInputEl.value : (this.textInputEl.textContent ?? "");
  }

  setValue(value: string) {
    if (this.textInputEl instanceof HTMLInputElement) this.textInputEl.value = value;
    else this.textInputEl.textContent = value;
  }

  getValue() {
    return this.value();
  }

  private async update() {
    const items = (await this.getSuggestions(this.value())).slice(0, this.limit);
    this.el.empty();
    if (!items.length) return this.close();
    for (const item of items) {
      const row = this.el.createDiv({ cls: "suggestion-item" });
      this.renderSuggestion(item, row);
      row.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.selectSuggestion(item, e);
      });
    }
    const rect = this.textInputEl.getBoundingClientRect();
    Object.assign(this.el.style, { position: "fixed", left: `${rect.left}px`, top: `${rect.bottom + 2}px`, width: `${rect.width}px`, zIndex: "200" });
    if (!this.el.isConnected) document.body.appendChild(this.el);
  }

  private selectCallback?: (value: T, evt: MouseEvent | KeyboardEvent) => any;

  onSelect(callback: (value: T, evt: MouseEvent | KeyboardEvent) => any) {
    this.selectCallback = callback;
    return this;
  }

  selectSuggestion(value: T, evt: MouseEvent | KeyboardEvent) {
    this.selectCallback?.(value, evt);
    this.close();
  }

  open() {
    void this.update();
  }

  close() {
    this.el.remove();
  }

  abstract getSuggestions(query: string): T[] | Promise<T[]>;

  abstract renderSuggestion(value: T, el: HTMLElement): void;
}
