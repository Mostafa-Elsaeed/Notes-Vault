import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VaultChange } from "@/lib/api";
import { mergeTexts } from "@/lib/merge";
import { FakeServer } from "@/lib/plugins/test/fakeServer";
import { followVault, saveNote } from "./live";
import { SaveQueue } from "./SaveQueue";
import { VaultStore } from "./VaultStore";

let server: FakeServer;
let vault: VaultStore;
let saves: SaveQueue;
let problems: unknown[];

beforeEach(async () => {
  server = new FakeServer();
  server.install();
  server.put("A.md", "one\ntwo\n");
  server.put("Trips/Rome.md", "see [[A]]");
  vault = new VaultStore("v1", "Test");
  await vault.load();
  problems = [];
  saves = new SaveQueue((path, content) => saveNote(vault, path, content, mergeTexts), (_, e) => problems.push(e), 10_000);
});
afterEach(() => vi.unstubAllGlobals());

const receive = (change: Partial<VaultChange>) => vault.receiveChanges({ at: "x", changed: [], renamed: [], relist: false, ...change }, saves);

describe("changes from other devices", () => {
  it("loads only what is new", async () => {
    const events: string[] = [];
    for (const name of ["create", "modify", "delete", "rename"]) vault.on(name, (e) => events.push(`${name} ${e.path}`));
    const own = await vault.modify("A.md", "mine\n");
    events.length = server.requests.length = 0;
    await receive({ changed: [own, server.stat("Trips/Rome.md")] });
    expect([events, server.requests]).toEqual([[], []]);

    const changed = [server.put("A.md", "theirs #tag\n"), server.put("New/B.md", "[[A]]"), server.stat("New")];
    await receive({ changed });
    expect(vault.cachedRead("A.md")).toBe("theirs #tag\n");
    expect(events.sort()).toEqual(["create New", "create New/B.md", "modify A.md"]);
    expect(vault.getBacklinks("A.md").map((b) => b.source)).toEqual(["New/B.md", "Trips/Rome.md"]);
    // Older news that arrives late.
    await receive({ changed: [{ ...own }] });
    expect(vault.cachedRead("A.md")).toBe("theirs #tag\n");
  });

  it("follows moves and removals", async () => {
    const moved: string[] = [];
    vault.on("rename", (e, from) => moved.push(`${from} > ${e.path}`));
    server.items.set("Travel", server.items.get("Trips")!);
    server.items.set("Travel/Rome.md", server.items.get("Trips/Rome.md")!);
    server.items.delete("Trips");
    server.items.delete("Trips/Rome.md");
    await receive({ renamed: [{ from: "Trips/Rome.md", to: "Travel/Rome.md" }, { from: "Trips", to: "Travel" }], changed: [server.stat("Travel")] });
    expect(moved.sort()).toEqual(["Trips > Travel", "Trips/Rome.md > Travel/Rome.md"]);
    expect(vault.cachedRead("Travel/Rome.md")).toBe("see [[A]]");

    server.items.delete("A.md");
    await receive({ relist: true });
    expect(vault.getFiles().map((f) => f.path)).toEqual(["Travel/Rome.md"]);
  });

  it("does not bring back an old text when a slow answer comes after saving", async () => {
    const real = fetch;
    const slow = new VaultStore("v1", "Test");
    let first = true;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const answer = await real(url, init);
      if (first && url.includes("path=A.md")) {
        first = false;
        await slow.modify("A.md", "just typed");
      }
      return answer;
    });
    await slow.load();
    expect(slow.cachedRead("A.md")).toBe("just typed");
  });

  it("does not remove what was written here while the list was loading", async () => {
    const list = server.stat("A.md");
    const real = fetch;
    let first = true;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (first && url.endsWith("/entries")) {
        first = false;
        const old = await real(url, init);
        await vault.create("Mine.md", "x");
        return old;
      }
      return real(url, init);
    });
    await receive({ relist: true, changed: [list] });
    expect(vault.exists("Mine.md")).toBe(true);
  });

  it("merges what waits to be saved", async () => {
    saves.schedule("A.md", "one\ntwo\nmine\n");
    await receive({ changed: [server.put("A.md", "zero\none\ntwo\n")] });
    expect(server.read("A.md")).toBe("zero\none\ntwo\nmine\n");
    expect(vault.cachedRead("A.md")).toBe("zero\none\ntwo\nmine\n");
    expect(problems).toEqual([]);
  });

  it("leaves merging to an open editor", async () => {
    const release = vault.watchEditor("A.md");
    vault.on("modify", () => saves.schedule("A.md", "from the editor"));
    server.put("A.md", "theirs");
    saves.schedule("A.md", "mine");
    await saves.flush();
    expect(server.read("A.md")).toBe("theirs");
    await saves.flush();
    expect(server.read("A.md")).toBe("from the editor");
    release();
    expect(vault.isEdited("A.md")).toBe(false);
  });

  it("keeps a text that was deleted elsewhere while it was changed here", async () => {
    server.items.delete("A.md");
    saves.schedule("A.md", "one\ntwo\nmine\n");
    await saves.flush();
    expect(server.read("A.md")).toBe("one\ntwo\nmine\n");
  });

  it("saves again what failed without a connection", async () => {
    const real = fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    saves.schedule("A.md", "one\ntwo\noffline\n");
    await saves.flush();
    expect(problems).toHaveLength(1);
    vi.stubGlobal("fetch", real);
    server.put("A.md", "one\ntwo\n!\n");
    await saves.retry();
    expect(server.read("A.md")).toContain("offline");
    expect(server.read("A.md")).toContain("!");
    server.requests.length = 0;
    await saves.retry();
    expect(server.requests).toEqual([]);
  });

  it("closes a folder that was locked, and opens one that was freed", async () => {
    const other = new VaultStore("v1", "Other device");
    await other.load();
    await other.addLock("Trips", "correct horse");
    await receive({ relist: true });
    expect(vault.isClosed("Trips/Rome.md")).toBe(true);
    expect(vault.cachedRead("Trips/Rome.md")).toBeUndefined();
    await other.removeLock("Trips", "correct horse");
    await receive({ relist: true });
    expect(vault.cachedRead("Trips/Rome.md")).toBe("see [[A]]");
  }, 30_000);

  it("connects again with the last known state", async () => {
    const real = fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!url.includes("/changes")) return real(url, init);
      asked.push(url.split("since=")[1]);
      if (asked.length === 3) return new Response("", { status: 401 });
      const change: VaultChange = { at: `s${asked.length}`, changed: [server.put("A.md", `text ${asked.length}`)], renamed: [], relist: false };
      return new Response(`\n${JSON.stringify(change)}\n`);
    });
    const stop = followVault(vault, saves);
    await vi.waitFor(() => expect(asked).toEqual(["", "s1", "s2"]), 5000);
    expect(vault.cachedRead("A.md")).toBe("text 2");
    await new Promise((r) => setTimeout(r, 400));
    expect(asked).toHaveLength(3); // signed out: no more tries
    stop();
  });
});

describe("hidden folders", () => {
  const inUse = { files: [".obsidian/x.json"], read: (textOf: (file: string) => string) => [(JSON.parse(textOf(".obsidian/x.json")) as { folder?: string }).folder ?? "Tasks"] };
  const names = (of: { path: string }[]) => of.map((e) => e.path).sort();

  it("are read when they are in use, and only shown on request", async () => {
    server.put(".tasks/Milk.md", "#shop");
    server.put(".trash/Old.md", "#old");
    server.put(".tasks/.inner/No.md", "#no");
    server.put(".obsidian/x.json", '{"folder":".tasks"}');
    const other = new VaultStore("v1", "Test", inUse);
    await other.load();
    expect(names(other.getMarkdownFiles())).toEqual([".tasks/Milk.md", "A.md", "Trips/Rome.md"]);
    expect(other.getTags().map(([tag]) => tag)).toContain("#shop");
    expect(other.getTags().map(([tag]) => tag)).not.toContain("#old");
    expect(names(other.getFiles())).toEqual(["A.md", "Trips/Rome.md"]);
    expect(names(other.getFiles(true))).toEqual([".tasks/.inner/No.md", ".tasks/Milk.md", ".trash/Old.md", "A.md", "Trips/Rome.md"]);
    expect(other.getFirstLinkpathDest("Milk", "A.md")?.path).toBe(".tasks/Milk.md");
  });

  it("are read once the settings name them, here or on another device", async () => {
    server.put(".tasks/Milk.md", "#shop");
    server.put(".jobs/Bins.md", "#bins");
    const other = new VaultStore("v1", "Test", inUse);
    await other.load();
    expect(other.cachedRead(".tasks/Milk.md")).toBeUndefined();
    await other.create(".obsidian/x.json", '{"folder":".tasks"}');
    expect(other.cachedRead(".tasks/Milk.md")).toBe("#shop");
    await other.receiveChanges({ at: "x", changed: [server.put(".obsidian/x.json", '{"folder":".jobs"}')], renamed: [], relist: false }, saves);
    expect(other.cachedRead(".jobs/Bins.md")).toBe("#bins");
    expect(names(other.getMarkdownFiles())).toEqual([".jobs/Bins.md", "A.md", "Trips/Rome.md"]);
  });
});
