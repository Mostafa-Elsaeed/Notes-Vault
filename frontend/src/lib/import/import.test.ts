import { Blob as NodeBlob } from "node:buffer";
import { deflateRawSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { api, ApiError, type EntryStat } from "@/lib/api";
import { besides, compare, each, freeName, isPlugin, stepsFor, vaultsIn } from "./plan";
import { runImport } from "./run";
import { crc32, openZip } from "./zip";

const utf8 = (text: string) => new TextEncoder().encode(text);

/** A zip as other programs write it. */
function zipOf(files: Record<string, string | Uint8Array>, { comment = "", size, crc }: { comment?: string; size?: number; crc?: number } = {}): Blob {
  const parts: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let at = 0;
  for (const [path, content] of Object.entries(files)) {
    const bytes = typeof content === "string" ? utf8(content) : content;
    const name = utf8(path);
    const packed = bytes.length ? deflateRawSync(bytes) : bytes;
    const numbers = (view: DataView, o: number) => {
      view.setUint16(o + 2, bytes.length ? 8 : 0, true);
      view.setUint16(o + 4, (13 << 11) | (30 << 5), true);
      view.setUint16(o + 6, (40 << 9) | (5 << 5) | 7, true);
      view.setUint32(o + 8, crc ?? crc32(bytes), true);
      view.setUint32(o + 12, packed.length, true);
      view.setUint32(o + 16, size ?? bytes.length, true);
      view.setUint16(o + 20, name.length, true);
    };
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    numbers(head, 6);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    numbers(entry, 8);
    entry.setUint32(42, at, true);
    parts.push(new Uint8Array(head.buffer), name, packed);
    list.push(new Uint8Array(entry.buffer), name);
    at += 30 + name.length + packed.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, list.reduce((n, b) => n + b.length, 0), true);
  end.setUint32(16, at, true);
  end.setUint16(20, comment.length, true);
  // The one of the test browser cannot be read as a stream.
  return new NodeBlob([...parts, ...list, new Uint8Array(end.buffer), utf8(comment)] as Uint8Array<ArrayBuffer>[]) as Blob;
}

const found = async (files: Record<string, string | Uint8Array>, comment?: string) => vaultsIn(await openZip(zipOf(files, { comment })), "My notes.zip");
const stat = (path: string, size: number, kind: "file" | "folder" = "file"): EntryStat => ({ path, kind, size, ctime: 0, mtime: 0, version: 3, binary: false });
async function compared(theirs: Record<string, string>, mine: Record<string, string>, folders: string[] = []) {
  const [vault] = await found({ ".obsidian/app.json": "{}", ...theirs });
  return compare(vault, [...Object.entries(mine).map(([p, t]) => stat(p, utf8(t).length)), ...folders.map((f) => stat(f, 0, "folder"))], async (p) => utf8(mine[p]));
}

afterEach(() => void vi.restoreAllMocks());

it("reads names, texts and dates", async () => {
  const { items, comment } = await openZip(zipOf({ "A/": "", "A/مرحبا.md": "Größe" }, { comment: "Quanta vaults" }));
  expect(comment).toBe("Quanta vaults");
  expect(items.map((i) => [i.path, i.isFolder])).toEqual([["A", true], ["A/مرحبا.md", false]]);
  expect(new TextDecoder().decode(await items[1].read())).toBe("Größe");
  expect(items[1].modified).toBe(Date.UTC(2020, 4, 7, 13, 30));
});

it("refuses what is not a zip, or damaged", async () => {
  await expect(openZip(new Blob(["# Hello"]))).rejects.toThrow("not a zip");
  await expect(openZip(zipOf({ "a.md": "abc" }).slice(20))).rejects.toThrow("damaged");
  for (const wrong of [{ size: 2 }, { size: 9 }, { crc: 1 }]) await expect((await openZip(zipOf({ "a.md": "abc" }, wrong))).items[0].read()).rejects.toThrow("damaged");
});

it("finds the vaults in it", async () => {
  const names = async (files: Record<string, string>, comment?: string) => (await found(files, comment)).map((v) => [v.name, ...v.files.map((f) => f.path)]);
  expect(await names({ "A/a.md": "", "B/x/b.md": "", "Empty/": "" }, "Quanta vaults")).toEqual([["A", "a.md"], ["B", "x/b.md"], ["Empty"]]);
  expect(await names({ "Brain/.obsidian/app.json": "", "Brain/a.md": "", "__MACOSX/Brain/._a.md": "" })).toEqual([["Brain", ".obsidian/app.json", "a.md"]]);
  expect(await names({ "Trips/a.md": "", "Work/b.md": "" })).toEqual([["My notes", "Trips/a.md", "Work/b.md"]]);
  expect(await names({ "a.md": "", "Work/b.md": "" })).toEqual([["My notes", "a.md", "Work/b.md"]]);
  expect(await names({})).toEqual([]);
});

it("takes no path out of the vault, and repairs names", async () => {
  const [vault] = await found({ "../evil.md": "", "/etc/x": "", "a/../../b.md": "", "What?.md": "", "ok.md": "" });
  expect(vault.files.map((f) => f.path)).toEqual(["What-.md", "ok.md"]);
});

it("names what is not there yet", () => {
  expect(freeName("Notes", ["notes", "Notes 2"])).toBe("Notes 3");
  expect(besides("a/Plan.v2.md")).toBe("a/Plan.v2 (imported).md");
  expect(besides(".hidden", 2)).toBe(".hidden (imported 2)");
  expect([".obsidian/plugins/x/main.js", ".obsidian/community-plugins.json", ".obsidian/app.json"].map(isPlugin)).toEqual([true, true, false]);
});

it("sees what is new, the same and different", async () => {
  const { files } = await compared({ "New.md": "n", "same.md": "s", "Plan.md": "theirs", "Plan (imported).md": "x" }, { "Same.md": "s", "Plan.md": "mine!!" });
  expect(files.map((f) => [f.path, f.state, f.copy])).toEqual([
    [".obsidian/app.json", "new", undefined],
    ["New.md", "new", undefined],
    ["same.md", "same", undefined],
    ["Plan.md", "different", "Plan (imported 2).md"],
    ["Plan (imported).md", "new", undefined],
  ]);
  const steps = (answer: "both" | "mine" | "theirs") => stepsFor(files.filter((f) => f.state !== "new"), () => answer).map((s) => [s.path, s.over?.version]);
  expect(steps("both")).toEqual([["Plan (imported 2).md", undefined]]);
  expect(steps("mine")).toEqual([]);
  expect(steps("theirs")).toEqual([["Plan.md", 3]]);
});

it("adds no second copy when the same is imported again", async () => {
  const { files } = await compared({ "Plan.md": "theirs" }, { "Plan.md": "mine", "Plan (imported).md": "theirs" });
  expect(files[1].state).toBe("same");
});

it("keeps both of two names that differ only in capitals", async () => {
  const { files } = await compared({ "Plan.md": "1", "plan.md": "2" }, {});
  expect(files.slice(1).map((f) => f.path)).toEqual(["Plan.md", "plan (imported).md"]);
});

it("does not double settings and the lists of tasks, and never replaces a folder", async () => {
  const { files } = await compared({ "Tasks/Home.md": "- [ ] [[Tasks/Home/Bins|Bins]]\n", "x": "file" }, { ".obsidian/app.json": "{1}", "Tasks/Home.md": "- [ ] [[Tasks/Home/Call|Call]]\n" }, ["x"]);
  expect(stepsFor(files, () => "both").map((s) => s.path)).toEqual(["x (imported)"]);
  expect(stepsFor(files, () => "theirs").map((s) => s.path)).toEqual([".obsidian/app.json", "Tasks/Home.md", "x (imported)"]);
});

it("does not mix locked folders with different keys", async () => {
  const lock = { "Secret/.locked.json": "key 1", "Secret/a.md": "xyz" };
  const paths = async (mine: Record<string, string>) => (await compared(lock, mine)).files.slice(1).map((f) => [f.path, f.state]);
  expect(await paths({ "Secret/.locked.json": "key 1", "Secret/a.md": "xyz" })).toEqual([["Secret/.locked.json", "same"], ["Secret/a.md", "same"]]);
  expect(await paths({ "Secret/.locked.json": "key 2" })).toEqual([["Secret (imported)/.locked.json", "new"], ["Secret (imported)/a.md", "new"]]);
  expect(await paths({ "Secret/a.md": "readable" })).toEqual([["Secret (imported)/.locked.json", "new"], ["Secret (imported)/a.md", "new"]]);
  expect((await compared({ "Secret/a.md": "readable" }, { "Secret/.locked.json": "key", "Secret/b.md": "" })).files[1].path).toBe("Secret (imported)/a.md");
  // Once more: into the same folder.
  expect(await paths({ "Secret/.locked.json": "key 2", "Secret (imported)/.locked.json": "key 1", "Secret (imported)/a.md": "xyz" })).toEqual([["Secret (imported)/.locked.json", "same"], ["Secret (imported)/a.md", "same"]]);
});

function server(there: EntryStat[] = []) {
  const calls: string[] = [];
  vi.spyOn(api.files, "list").mockResolvedValue(there);
  vi.spyOn(api.files, "createFolder").mockImplementation(async (_, path) => (calls.push(`folder ${path}`), stat(path, 0)));
  vi.spyOn(api.files, "rename").mockImplementation(async (_, from, to) => (calls.push(`${from} -> ${to}`), stat(to, 0)));
  vi.spyOn(api.files, "writeRaw").mockImplementation(async (_, path, _data, o) => (calls.push(`raw ${path} ${o?.expectedVersion}`), stat(path, 0)));
  const write = vi.spyOn(api.files, "write").mockImplementation(async (_, path, content, version) => (calls.push(`text ${path} ${version}`), { ...stat(path, 0), content }));
  return { calls, write };
}
const run = (steps: Parameters<typeof runImport>[1], signal = new AbortController().signal) => runImport("v", steps, ["Empty/in"], () => {}, signal);

it("writes folders and locks first, and keeps a replaced picture", async () => {
  const { calls } = server([stat("a.png", 1)]);
  const [vault] = await found({ "S/x.md": "x", "S/.locked.json": "k", "a.png": new Uint8Array([1, 0]), "b.md": "b", "top.md": "" });
  const over = { ...stat("a.png", 1), binary: true };
  const outcome = await run(vault.files.map((item) => ({ item, path: item.path, over: item.path === "a.png" ? over : item.path === "b.md" ? stat("b.md", 1) : undefined })));
  expect(calls.slice(0, 4)).toEqual(["folder Empty", "folder S", "folder Empty/in", "text S/.locked.json 0"]);
  expect(calls).toEqual(expect.arrayContaining(["text S/x.md 0", "text b.md 3", "a.png -> a (before import).png", "raw a.png 0"]));
  expect(outcome).toEqual({ written: 5, failed: [] });
});

it("goes on after a file that is refused, but not without the server", async () => {
  const { write } = server();
  const [vault] = await found({ "a.md": "a", "b.md": "b" });
  const steps = vault.files.map((item) => ({ item, path: item.path }));
  // Fail one named file, not "the first write": the two run at once, so which lands first is not fixed.
  write.mockImplementation(async (_, path, content) =>
    path === "a.md" ? Promise.reject(new ApiError(409, "Somebody changed it.")) : { ...stat(path, 0), content });
  expect(await run(steps)).toEqual({ written: 1, failed: [{ path: "a.md", why: "Somebody changed it." }] });
  write.mockRejectedValue(new ApiError(0, "Away"));
  await expect(run(steps)).rejects.toThrow("Away");
  await expect(run(steps, AbortSignal.abort())).rejects.toThrow();
});

it("ends after an error only when the rest is over", async () => {
  const done: number[] = [];
  const work = async (n: number) => {
    await new Promise((r) => setTimeout(r, n * 5));
    if (n === 1) throw new Error("no");
    done.push(n);
  };
  await expect(each([1, 3, 2, 4], work, 2)).rejects.toThrow("no");
  expect(done).toEqual([3]);
});
