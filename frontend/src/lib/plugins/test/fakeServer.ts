// An in-memory stand-in for the vault API, served through a stubbed fetch, so the plugin layer can be tested
// against the real VaultStore and api client.

import { vi } from "vitest";

interface Item {
  kind: "file" | "folder";
  content: string;
  version: number;
  ctime: number;
  mtime: number;
  bytes?: Uint8Array;
}

export class FakeServer {
  items = new Map<string, Item>();
  /** POST /api/vaults/{id}/plugins writes these files for the requested plugin id. */
  releases = new Map<string, Record<string, string>>();
  requests: string[] = [];

  constructor(public vaultId = "v1") {}

  put(path: string, content: string) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const folder = parts.slice(0, i).join("/");
      if (!this.items.has(folder)) this.items.set(folder, { kind: "folder", content: "", version: 1, ctime: 1, mtime: 1 });
    }
    const old = this.items.get(path);
    this.items.set(path, { kind: "file", content, version: (old?.version ?? 0) + 1, ctime: old?.ctime ?? 1, mtime: Date.now() });
    return this.stat(path);
  }

  read(path: string) {
    return this.items.get(path)?.content;
  }

  stat(path: string) {
    const item = this.items.get(path)!;
    return { path, kind: item.kind, size: item.content.length, ctime: item.ctime, mtime: item.mtime, version: item.version, binary: !!item.bytes };
  }

  install() {
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => Promise.resolve(this.handle(url, init)));
  }

  private json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }

  private handle(url: string, init?: RequestInit): Response {
    const method = init?.method ?? "GET";
    const u = new URL(url, "http://localhost");
    const path = u.searchParams.get("path") ?? "";
    const base = `/api/vaults/${this.vaultId}`;
    this.requests.push(`${method} ${u.pathname}${path ? `?${path}` : ""}`);

    if (u.pathname === `${base}/entries` && method === "GET") return this.json([...this.items.keys()].map((p) => this.stat(p)));
    if (u.pathname === `${base}/files` && method === "GET") {
      const item = this.items.get(path);
      return item ? this.json({ ...this.stat(path), content: item.content }) : this.json({ title: "Not found" }, 404);
    }
    if (u.pathname === `${base}/files` && method === "PUT") {
      const body = JSON.parse(String(init!.body));
      if (body.expectedVersion !== undefined && body.expectedVersion !== (this.items.get(body.path)?.version ?? 0)) {
        return this.json({ title: "Changed by another client" }, 409);
      }
      const stat = this.put(body.path, body.content);
      return this.json({ ...stat, content: body.content });
    }
    if (u.pathname === `${base}/raw` && method === "GET") {
      const item = this.items.get(path);
      return item ? new Response(item.bytes?.slice() ?? item.content) : this.json({ title: "Not found" }, 404);
    }
    if (u.pathname === `${base}/raw` && method === "PUT") {
      this.put(path, "");
      this.items.get(path)!.bytes = new Uint8Array(init!.body as ArrayBuffer);
      return this.json(this.stat(path));
    }
    if (u.pathname === `${base}/folders` && method === "POST") {
      const body = JSON.parse(String(init!.body));
      this.items.set(body.path, { kind: "folder", content: "", version: 1, ctime: 1, mtime: 1 });
      return this.json(this.stat(body.path));
    }
    if (u.pathname === `${base}/entries` && method === "DELETE") {
      for (const p of [...this.items.keys()]) if (p === path || p.startsWith(path + "/")) this.items.delete(p);
      return new Response(null, { status: 204 });
    }
    if (u.pathname === `${base}/rename` && method === "POST") {
      const { from, to } = JSON.parse(String(init!.body));
      for (const [p, item] of [...this.items]) {
        if (p !== from && !p.startsWith(from + "/")) continue;
        this.items.delete(p);
        this.items.set(to + p.slice(from.length), item);
      }
      return this.json(this.stat(to));
    }
    if (u.pathname === `${base}/plugins` && method === "POST") {
      const { id } = JSON.parse(String(init!.body));
      const files = this.releases.get(id);
      if (!files) return this.json({ title: "No such plugin" }, 404);
      for (const [name, content] of Object.entries(files)) this.put(`.obsidian/plugins/${id}/${name}`, content);
      return this.json(JSON.parse(files["manifest.json"]));
    }
    return this.json({ title: `Unexpected ${method} ${u.pathname}` }, 500);
  }
}
