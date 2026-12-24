// Types for the DOM helpers installed by dom.ts (Obsidian's API). Only plugin code relies on them, and only
// after installDomHelpers() has run.

import type { DomElementInfo } from "./dom";

declare global {
  interface Node {
    createEl<K extends keyof HTMLElementTagNameMap>(
      tag: K,
      info?: DomElementInfo | string,
      callback?: (el: HTMLElementTagNameMap[K]) => void,
    ): HTMLElementTagNameMap[K];
    createDiv(info?: DomElementInfo | string, callback?: (el: HTMLDivElement) => void): HTMLDivElement;
    createSpan(info?: DomElementInfo | string, callback?: (el: HTMLSpanElement) => void): HTMLSpanElement;
    empty(): void;
    detach(): void;
    appendText(text: string): void;
  }

  interface Element {
    setText(text: string | DocumentFragment): void;
    addClass(...classes: string[]): void;
    removeClass(...classes: string[]): void;
    toggleClass(classes: string | string[], value: boolean): void;
    hasClass(cls: string): boolean;
    setAttr(name: string, value: string | number | boolean | null): void;
    getText(): string;
  }

  function createDiv(info?: DomElementInfo | string, callback?: (el: HTMLDivElement) => void): HTMLDivElement;
  function createEl<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    info?: DomElementInfo | string,
    callback?: (el: HTMLElementTagNameMap[K]) => void,
  ): HTMLElementTagNameMap[K];
}
