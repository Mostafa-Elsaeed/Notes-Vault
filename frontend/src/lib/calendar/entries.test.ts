import { describe, expect, it } from "vitest";
import { parseMetadata } from "@/lib/vault/metadata";
import { dueDay, entriesByDay, marksOf, plainTask } from "./entries";

describe("the day of a task", () => {
  it("is the one marked as due, or else the first in its text", () => {
    expect(dueDay("Call before 2026-12-30")).toBe("2026-12-30");
    expect(dueDay("About 2026-01-01 📅 2026-12-30")).toBe("2026-12-30");
    expect(dueDay("Tiles [due:: 2026-12-30]")).toBe("2026-12-30");
    expect(dueDay("No day")).toBeNull();
  });

  it("is not when it was made or done, and not a part of an address or number", () => {
    expect(dueDay("Call ➕ 2026-12-01 📅 2026-12-30 ✅ 2026-12-29")).toBe("2026-12-30");
    expect(dueDay("Call ➕ 2026-12-01")).toBeNull();
    expect(dueDay("Read https://example.org/2026-12-01/news")).toBeNull();
    expect(dueDay("Part 12026-12-011")).toBeNull();
  });

  it("is left out of its text, like the marks of Markdown", () => {
    expect(plainTask("**Call** [[People/Omar|Omar]] about [this](x.md) ➕ 2026-12-01 📅 2026-12-30")).toBe("Call Omar about this");
    expect(plainTask("Order [[Tiles]] (due: 2026-12-30)")).toBe("Order Tiles");
  });
});

describe("the days of a vault", () => {
  const vault = (notes: Record<string, string>, locked = "") => {
    const metas = new Map(Object.entries(notes).map(([path, text]) => [path, parseMetadata(text)]));
    return {
      getMarkdownFiles: () => Object.keys(notes).map((path) => ({ path })) as never,
      getFileCache: (path: string) => metas.get(path),
      cachedRead: (path: string) => notes[path],
      lockOf: (path: string) => (locked && path.startsWith(locked) ? locked : null),
    };
  };

  it("have notes with a date in a property, and tasks", () => {
    const days = entriesByDay(vault({ "Kitchen.md": '---\ndue: "2026-12-30"\nstart: 2026-12-30T10:00\n---\n- [x] Paint 2026-12-30\n- [ ] Plan\n- [ ] Tiles 📅 2026-12-30' }));
    expect([...days.keys()]).toEqual(["2026-12-30"]);
    expect(days.get("2026-12-30")!.map((e) => [e.kind, e.title, e.from, e.task, e.done])).toEqual([
      ["note", "Kitchen", "due", undefined, undefined],
      ["task", "Tiles", "Kitchen", 2, false],
      ["task", "Paint 2026-12-30", "Kitchen", 0, true],
    ]);
  });

  it("do not have when a file was written, nor what is in a locked folder", () => {
    expect(entriesByDay(vault({ "a.md": "---\ncreated: 2026-12-30\npublished: 2026-12-01\n---" })).size).toBe(0);
    expect(entriesByDay(vault({ "Private/a.md": "---\ndue: 2026-12-30\n---" }, "Private")).size).toBe(0);
  });

  it("get a mark for each kind, and for what is done only when there is nothing else", () => {
    const task = (done: boolean) => ({ kind: "task" as const, path: "a.md", title: "a", from: "a", done, task: 0 });
    expect(marksOf([task(false), task(true)], true, false)).toEqual(["note", "task"]);
    expect(marksOf([task(false)], false, true)).toEqual(["late"]);
    expect(marksOf([task(true)], false, true)).toEqual(["done"]);
    expect(marksOf([], false, false)).toEqual([]);
  });
});
