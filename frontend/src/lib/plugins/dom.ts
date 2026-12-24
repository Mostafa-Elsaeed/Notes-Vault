// The helpers Obsidian adds to the DOM, which plugins use everywhere: el.createDiv({ cls, text }), el.empty(),
// el.setText(), el.addClass(), the global createEl(), Array.prototype.last(), and so on.
// They are installed once, as non-enumerable properties, only when plugins are loaded.

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface DomElementInfo {
  cls?: string | string[];
  text?: string | DocumentFragment;
  attr?: Record<string, string | number | boolean | null>;
  title?: string;
  parent?: Node;
  value?: string;
  type?: string;
  prepend?: boolean;
  placeholder?: string;
  href?: string;
}

type Callback<T> = ((el: T) => void) | undefined;

function applyInfo(el: HTMLElement, info?: DomElementInfo | string) {
  if (typeof info === "string") info = { cls: info };
  if (!info) return;
  if (info.cls) el.addClass(...(Array.isArray(info.cls) ? info.cls : info.cls.split(" ")).filter(Boolean));
  if (info.text !== undefined) {
    if (typeof info.text === "string") el.textContent = info.text;
    else el.appendChild(info.text);
  }
  if (info.attr) {
    for (const [k, v] of Object.entries(info.attr)) {
      if (v === null || v === false) el.removeAttribute(k);
      else el.setAttribute(k, String(v));
    }
  }
  if (info.title !== undefined) el.title = info.title;
  if (info.value !== undefined && "value" in el) (el as HTMLInputElement).value = info.value;
  if (info.type) el.setAttribute("type", info.type);
  if (info.placeholder) el.setAttribute("placeholder", info.placeholder);
  if (info.href) el.setAttribute("href", info.href);
  if (info.parent) {
    if (info.prepend) info.parent.insertBefore(el, info.parent.firstChild);
    else info.parent.appendChild(el);
  }
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  info?: DomElementInfo | string,
  callback?: Callback<HTMLElementTagNameMap[K]>,
) {
  const el = document.createElement(tag);
  applyInfo(el, info);
  callback?.(el);
  return el;
}

function define(target: object, name: string, value: unknown) {
  if (Object.prototype.hasOwnProperty.call(target, name)) return;
  Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: false });
}

let installed = false;

export function installDomHelpers(win: Window & typeof globalThis = window) {
  if (installed) return;
  installed = true;

  const createIn = function (this: Node, tag: any, info?: DomElementInfo | string, callback?: Callback<any>) {
    const el = makeEl(tag, info, undefined);
    const parent = typeof info === "object" && info?.parent;
    if (!parent) {
      if (typeof info === "object" && info?.prepend) this.insertBefore(el, this.firstChild);
      else this.appendChild(el);
    }
    callback?.(el);
    return el;
  };

  const nodeProto = win.Node.prototype;
  define(nodeProto, "createEl", createIn);
  define(nodeProto, "createDiv", function (this: Node, info?: DomElementInfo | string, cb?: Callback<HTMLDivElement>) {
    return createIn.call(this, "div", info, cb);
  });
  define(nodeProto, "createSpan", function (this: Node, info?: DomElementInfo | string, cb?: Callback<HTMLSpanElement>) {
    return createIn.call(this, "span", info, cb);
  });
  define(nodeProto, "createSvg", function (this: Node, tag: string, info?: { cls?: string; attr?: Record<string, string> }) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (info?.cls) el.classList.add(...info.cls.split(" ").filter(Boolean));
    for (const [k, v] of Object.entries(info?.attr ?? {})) el.setAttribute(k, v);
    this.appendChild(el);
    return el;
  });
  define(nodeProto, "empty", function (this: Node) {
    while (this.firstChild) this.removeChild(this.firstChild);
  });
  define(nodeProto, "detach", function (this: Node) {
    this.parentNode?.removeChild(this);
  });
  define(nodeProto, "appendText", function (this: Node, text: string) {
    this.appendChild(document.createTextNode(text));
  });
  define(nodeProto, "setChildrenInPlace", function (this: Node, children: Node[]) {
    (this as any).empty();
    for (const child of children) this.appendChild(child);
  });
  define(nodeProto, "instanceOf", function (this: Node, type: any) {
    return this instanceof type;
  });
  Object.defineProperty(nodeProto, "doc", { get: () => document, configurable: true });
  Object.defineProperty(nodeProto, "win", { get: () => window, configurable: true });

  const elProto = win.Element.prototype;
  define(elProto, "setText", function (this: Element, text: string | DocumentFragment) {
    if (typeof text === "string") this.textContent = text;
    else {
      (this as any).empty();
      this.appendChild(text);
    }
  });
  define(elProto, "addClass", function (this: Element, ...classes: string[]) {
    this.classList.add(...classes.flatMap((c) => c.split(" ")).filter(Boolean));
  });
  define(elProto, "addClasses", function (this: Element, classes: string[]) {
    (this as any).addClass(...classes);
  });
  define(elProto, "removeClass", function (this: Element, ...classes: string[]) {
    this.classList.remove(...classes.flatMap((c) => c.split(" ")).filter(Boolean));
  });
  define(elProto, "removeClasses", function (this: Element, classes: string[]) {
    (this as any).removeClass(...classes);
  });
  define(elProto, "toggleClass", function (this: Element, classes: string | string[], value: boolean) {
    for (const c of Array.isArray(classes) ? classes : [classes]) this.classList.toggle(c, value);
  });
  define(elProto, "hasClass", function (this: Element, cls: string) {
    return this.classList.contains(cls);
  });
  define(elProto, "setAttr", function (this: Element, name: string, value: string | number | boolean | null) {
    if (value === null || value === false) this.removeAttribute(name);
    else this.setAttribute(name, String(value));
  });
  define(elProto, "setAttrs", function (this: Element, attrs: Record<string, string | number | boolean | null>) {
    for (const [k, v] of Object.entries(attrs)) (this as any).setAttr(k, v);
  });
  define(elProto, "getAttr", function (this: Element, name: string) {
    return this.getAttribute(name);
  });
  define(elProto, "getText", function (this: Element) {
    return this.textContent ?? "";
  });
  define(elProto, "find", function (this: Element, selector: string) {
    return this.querySelector(selector);
  });
  define(elProto, "findAll", function (this: Element, selector: string) {
    return [...this.querySelectorAll(selector)];
  });
  define(elProto, "matchParent", function (this: Element, selector: string, last?: Element) {
    for (let el: Element | null = this as Element; el && el !== last; el = el.parentElement) {
      if (el.matches(selector)) return el;
    }
    return null;
  });

  const htmlProto = win.HTMLElement.prototype;
  define(htmlProto, "show", function (this: HTMLElement) {
    this.style.display = "";
  });
  define(htmlProto, "hide", function (this: HTMLElement) {
    this.style.display = "none";
  });
  define(htmlProto, "toggle", function (this: HTMLElement, show: boolean) {
    this.style.display = show ? "" : "none";
  });
  define(htmlProto, "toggleVisibility", function (this: HTMLElement, visible: boolean) {
    this.style.visibility = visible ? "" : "hidden";
  });
  define(htmlProto, "isShown", function (this: HTMLElement) {
    return this.style.display !== "none" && this.isConnected;
  });
  define(htmlProto, "setCssStyles", function (this: HTMLElement, styles: Partial<CSSStyleDeclaration>) {
    Object.assign(this.style, styles);
  });
  define(htmlProto, "setCssProps", function (this: HTMLElement, props: Record<string, string>) {
    for (const [k, v] of Object.entries(props)) this.style.setProperty(k, v);
  });
  define(htmlProto, "onClickEvent", function (this: HTMLElement, listener: (e: MouseEvent) => void, options?: AddEventListenerOptions) {
    this.addEventListener("click", listener, options);
    this.addEventListener("auxclick", listener, options);
  });
  // Delegated events: el.on("click", ".item", (e, target) => ...), on elements and documents.
  const on = function (this: HTMLElement | Document, type: string, selector: string, listener: (e: Event, target: Element) => void, options?: boolean | AddEventListenerOptions) {
    const handler = (e: Event) => {
      const target = (e.target as Element | null)?.closest?.(selector);
      if (target && this.contains(target)) listener(e, target);
    };
    const handlers: Map<string, EventListener> = ((listener as any).__delegated ??= new Map());
    handlers.set(`${type} ${selector}`, handler);
    this.addEventListener(type, handler, options);
  };
  const off = function (this: HTMLElement | Document, type: string, selector: string, listener: any, options?: boolean | AddEventListenerOptions) {
    const handler = listener?.__delegated?.get(`${type} ${selector}`);
    if (handler) this.removeEventListener(type, handler, options);
  };
  const trigger = function (this: EventTarget, type: string) {
    this.dispatchEvent(new Event(type));
  };
  for (const proto of [htmlProto, win.Document.prototype]) {
    define(proto, "on", on);
    define(proto, "off", off);
    define(proto, "trigger", trigger);
  }

  const fragProto = win.DocumentFragment.prototype;
  define(fragProto, "createEl", createIn);

  // Globals
  const g = win as any;
  define(g, "createEl", (tag: any, info?: DomElementInfo | string, cb?: Callback<any>) => makeEl(tag, info, cb));
  define(g, "createDiv", (info?: DomElementInfo | string, cb?: Callback<HTMLDivElement>) => makeEl("div", info, cb));
  define(g, "createSpan", (info?: DomElementInfo | string, cb?: Callback<HTMLSpanElement>) => makeEl("span", info, cb));
  define(g, "createSvg", (tag: string, info?: { cls?: string; attr?: Record<string, string> }) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (info?.cls) el.classList.add(...info.cls.split(" ").filter(Boolean));
    for (const [k, v] of Object.entries(info?.attr ?? {})) el.setAttribute(k, v);
    return el;
  });
  define(g, "createFragment", (cb?: (f: DocumentFragment) => void) => {
    const f = document.createDocumentFragment();
    cb?.(f);
    return f;
  });
  define(g, "activeDocument", document);
  define(g, "activeWindow", win);
  define(g, "sleep", (ms: number) => new Promise((r) => setTimeout(r, ms)));
  define(g, "nextFrame", () => new Promise((r) => requestAnimationFrame(() => r(undefined))));
  define(g, "isBoolean", (v: unknown) => typeof v === "boolean");
  define(g, "fish", (selector: string) => document.querySelector(selector));
  define(g, "fishAll", (selector: string) => [...document.querySelectorAll(selector)]);
  define(g, "ajax", () => {
    throw new Error("ajax() is not available; use requestUrl() from the obsidian module.");
  });

  define(win.Math, "clamp", (value: number, min: number, max: number) => Math.min(max, Math.max(min, value)));
  define(win.Math, "square", (value: number) => value * value);

  const arr = win.Array.prototype as any;
  define(arr, "first", function (this: unknown[]) {
    return this[0];
  });
  define(arr, "last", function (this: unknown[]) {
    return this[this.length - 1];
  });
  define(arr, "contains", function (this: unknown[], item: unknown) {
    return this.includes(item);
  });
  define(arr, "remove", function (this: unknown[], item: unknown) {
    const i = this.indexOf(item);
    if (i >= 0) this.splice(i, 1);
  });
  define(arr, "unique", function (this: unknown[]) {
    return [...new Set(this)];
  });
  define(arr, "findLastIndex", function (this: unknown[], fn: (v: unknown, i: number) => boolean) {
    for (let i = this.length - 1; i >= 0; i--) if (fn(this[i], i)) return i;
    return -1;
  });
  define(arr, "shuffle", function (this: unknown[]) {
    for (let i = this.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this[i], this[j]] = [this[j], this[i]];
    }
    return this;
  });

  const str = win.String.prototype as any;
  define(str, "contains", function (this: string, s: string) {
    return this.includes(s);
  });
  define(str, "format", function (this: string, ...args: string[]) {
    return this.replace(/{(\d+)}/g, (m, i) => args[Number(i)] ?? m);
  });
  define(win.Number, "isNumber", (v: unknown) => typeof v === "number" && !Number.isNaN(v));
  define(win.Object, "isEmpty", (o: object) => Object.keys(o).length === 0);
  define(win.Object, "each", (o: Record<string, unknown>, fn: (v: unknown, k: string) => void) => {
    for (const [k, v] of Object.entries(o)) fn(v, k);
  });
}
