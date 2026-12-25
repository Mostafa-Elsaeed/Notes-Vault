import { key } from "./paths";

/**
 * Debounces editor saves and runs them one at a time per file, so each write carries the version
 * returned by the previous one (the API rejects stale versions with 409).
 */
export class SaveQueue {
  private pending = new Map<string, { path: string; content: string | (() => string); timer: ReturnType<typeof setTimeout> }>();
  /** Files whose last save did not work, with the text that is still to be saved. */
  private failed = new Map<string, { path: string; content: string; error: unknown }>();
  private chains = new Map<string, Promise<void>>();

  constructor(
    private save: (path: string, content: string) => Promise<unknown>,
    private onError: (path: string, error: unknown) => void,
    private delay = 600,
  ) {}

  /** @param content A function is asked for the text when it is saved: whiteboards are too large to write out at every change. */
  schedule(path: string, content: string | (() => string), delay = this.delay) {
    const k = key(path);
    const existing = this.pending.get(k);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => this.flushOne(k), delay);
    this.pending.set(k, { path, content, timer });
  }

  hasPending(path?: string) {
    return path ? this.pending.has(key(path)) : this.pending.size > 0;
  }

  /** The text that waits to be saved. */
  peek(path: string) {
    const content = this.pending.get(key(path))?.content;
    return typeof content === "string" ? content : undefined;
  }

  /** A file was moved: what waits for it goes to the new place. */
  move(from: string, to: string) {
    const item = this.pending.get(key(from));
    if (!item || key(from) === key(to)) return;
    clearTimeout(item.timer);
    this.pending.delete(key(from));
    this.schedule(to, item.content);
  }

  /** Tries again what failed because of the connection. What the server has refused would only be refused again. */
  async retry() {
    for (const [k, { path, content, error }] of [...this.failed]) {
      const status = (error as { status?: unknown } | null)?.status;
      if (typeof status === "number" && status >= 400 && status < 500) continue;
      if (!this.pending.has(k)) this.schedule(path, content);
      await this.flushOne(k);
    }
  }

  /** Whether something in a folder could not be saved. */
  hasFailed(folder: string) {
    return [...this.failed.keys()].some((k) => k.startsWith(key(folder) + "/"));
  }

  /** Saves the latest content of `path` (or of every file) right away. */
  async flush(path?: string) {
    const keys = path ? [key(path)] : [...this.pending.keys()];
    await Promise.all(keys.map((k) => this.flushOne(k)));
  }

  private flushOne(k: string): Promise<void> {
    const item = this.pending.get(k);
    if (!item) return this.chains.get(k) ?? Promise.resolve();
    clearTimeout(item.timer);
    this.pending.delete(k);

    const content = typeof item.content === "string" ? item.content : item.content();
    const previous = this.chains.get(k) ?? Promise.resolve();
    const next = previous
      .then(() => this.save(item.path, content))
      .then(
        () => void this.failed.delete(k),
        (error) => {
          this.failed.set(k, { path: item.path, content, error });
          this.onError(item.path, error);
        },
      );
    this.chains.set(k, next);
    return next;
  }
}
