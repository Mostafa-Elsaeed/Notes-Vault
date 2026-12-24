// Obsidian's Component: something with a lifecycle that cleans up everything it registered when unloaded.

import type { EventRef } from "@/lib/vault/events";

export class Component {
  _loaded = false;
  private children: Component[] = [];
  private cleanups: (() => unknown)[] = [];

  load() {
    if (this._loaded) return;
    this._loaded = true;
    this.onload();
    for (const child of this.children) child.load();
  }

  onload(): void | Promise<void> {}

  unload() {
    if (!this._loaded) return;
    this._loaded = false;
    for (const child of this.children.splice(0)) child.unload();
    for (const cleanup of this.cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        console.error("Error while unloading", error);
      }
    }
    this.onunload();
  }

  onunload(): void {}

  addChild<T extends Component>(child: T): T {
    this.children.push(child);
    if (this._loaded) child.load();
    return child;
  }

  removeChild<T extends Component>(child: T): T {
    const i = this.children.indexOf(child);
    if (i >= 0) {
      this.children.splice(i, 1);
      child.unload();
    }
    return child;
  }

  register(cb: () => unknown) {
    this.cleanups.push(cb);
  }

  registerEvent(ref: EventRef) {
    this.register(() => ref.e.offref(ref));
  }

  registerDomEvent(el: EventTarget, type: string, callback: (ev: Event) => unknown, options?: boolean | AddEventListenerOptions) {
    el.addEventListener(type, callback as EventListener, options);
    this.register(() => el.removeEventListener(type, callback as EventListener, options));
  }

  registerScopeEvent(handler: unknown) {
    void handler;
  }

  registerInterval(id: number) {
    this.register(() => window.clearInterval(id));
    return id;
  }
}
