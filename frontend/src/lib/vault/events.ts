// Same shape as Obsidian's `Events` class (on / off / offref / trigger), so the future plugin shim can
// hand these objects straight to plugins that call `this.registerEvent(app.vault.on("modify", ...))`.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Callback = (...data: any[]) => unknown;

export interface EventRef {
  e: Events;
  name: string;
  fn: Callback;
}

export class Events {
  private handlers = new Map<string, Set<EventRef>>();

  on(name: string, fn: Callback): EventRef {
    const ref: EventRef = { e: this, name, fn };
    if (!this.handlers.has(name)) this.handlers.set(name, new Set());
    this.handlers.get(name)!.add(ref);
    return ref;
  }

  off(name: string, fn: Callback) {
    for (const ref of this.handlers.get(name) ?? []) {
      if (ref.fn === fn) this.handlers.get(name)!.delete(ref);
    }
  }

  offref(ref: EventRef) {
    this.handlers.get(ref.name)?.delete(ref);
  }

  trigger(name: string, ...data: unknown[]) {
    for (const ref of [...(this.handlers.get(name) ?? [])]) {
      try {
        ref.fn(...data);
      } catch (error) {
        console.error(`Error in "${name}" handler`, error);
      }
    }
  }
}
