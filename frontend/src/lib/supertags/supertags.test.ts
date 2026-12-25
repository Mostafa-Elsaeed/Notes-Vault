import { describe, expect, it } from "vitest";
import { parseMetadata } from "@/lib/vault/metadata";
import { byDay, columnsOf, firstWeekday, isoDay, type Item, matches, monthDays, pictureOf, sorted } from "./items";
import { newNoteText, onDay, setProperty, type Value, valueOf } from "./properties";
import { cleanTag, type Field, fieldProblem, hasTag, isWithin, parseSupertags, tagProblem, TEMPLATES, writeSupertags } from "./schema";

const read = (note: string, field: Field) => valueOf(field, parseMetadata(note).frontmatter);
const text = (name: string): Field => ({ name, type: "text" });

describe("properties", () => {
  it("changes one and leaves everything else as it is", () => {
    const note = "---\n# my comment\ntitle: 'A'\nstatus: Old\naliases:\n  - x\n\ndue: 2026-01-01\n---\n\nText\nstatus: not this\n";
    expect(setProperty(note, "status", "New")).toBe(note.replace("Old", "New"));
    expect(setProperty(note, "Status", "New")).toBe(note.replace("Old", "New"));
    expect(setProperty(note, "aliases", ["y", "z"])).toBe(note.replace("  - x\n", "  - y\n  - z\n"));
    expect(setProperty(note, "due", null)).toBe(note.replace("due: 2026-01-01\n", ""));
    expect(setProperty(note, "rating", 4)).toBe(note.replace("due: 2026-01-01\n", "due: 2026-01-01\nrating: 4\n"));
  });

  it("puts properties into a note without any, and takes the last one away with its frame", () => {
    expect(setProperty("Text", "a", "b")).toBe("---\na: b\n---\nText");
    expect(setProperty("---\na: b\n---\nText", "a", "")).toBe("Text");
    expect(setProperty("Text", "a", null)).toBe("Text");
    expect(setProperty("---\n---\nText", "a", true)).toBe("---\na: true\n---\nText");
    expect(setProperty("---\r\na: b\r\n---\r\nText\r\n", "c", "d")).toBe("---\r\na: b\r\nc: d\r\n---\r\nText\r\n");
  });

  it("takes a value over several lines away completely", () => {
    expect(setProperty("---\na: |\n  one\n\n  two\nb: 1\n---\n", "a", "x")).toBe("---\na: x\nb: 1\n---\n");
    expect(setProperty("---\ntags:\n- one\n- two\nb: 1\n---\n", "tags", ["three"])).toBe("---\ntags:\n  - three\nb: 1\n---\n");
  });

  it.each<[string, Field["type"], Value]>([
    ["He said: \"it's\" #1", "text", "He said: \"it's\" #1"], ["'quoted'", "text", "'quoted'"], ["back\\slash: x", "text", "back\\slash: x"],
    ["[[Cover.png]]", "image", "[[Cover.png]]"], ["true", "text", "true"], ["نجيب محفوظ", "text", "نجيب محفوظ"], ["- x", "text", "- x"],
    ["", "number", 4.5], ["", "checkbox", true], ["", "checkbox", false], ["", "list", ["a, b", "c: d", "#e"]], ["", "date", "2026-12-25"],
  ])("comes back as it was written: %s %s", (_, type, value) => {
    const field: Field = { name: "تاريخ الشراء", type };
    expect(read(setProperty("Text", field.name, value), field)).toEqual(value);
    expect(read(newNoteText("book", { [field.name]: value }), field)).toEqual(value);
  });

  it("a new note has the tag", () => {
    const meta = parseMetadata(newNoteText("book", { status: "Read", author: null }));
    expect(meta.frontmatter).toEqual({ tags: ["book"], status: "Read" });
    expect(hasTag(meta, "Book")).toBe(true);
  });

  it("reads what people write by hand", () => {
    const note = "---\nRating: 4 \nDone: yes\npeople: Ann, Bob\nempty:\ndue: 2026-12-25T10:00\n---\n";
    expect(read(note, { name: "rating", type: "rating" })).toBe(4);
    expect(read(note, { name: "done", type: "checkbox" })).toBe(true);
    expect(read(note, { name: "people", type: "list" })).toEqual(["Ann", "Bob"]);
    expect(read(note, text("empty"))).toBeNull();
    expect(read(note, text("missing"))).toBeNull();
    expect(onDay(read(note, { name: "due", type: "date" }), "2027-01-02")).toBe("2027-01-02T10:00");
  });
});

describe("the list of supertags", () => {
  it("is written and read", () => {
    const all = TEMPLATES.map(({ tag, fields }) => ({ tag, fields, folder: "Things" }));
    expect(parseSupertags(writeSupertags(all))).toEqual([...all].sort((a, b) => a.tag.localeCompare(b.tag)));
    expect(parseSupertags("")).toEqual([]);
    expect(() => parseSupertags("[]")).toThrow();
    expect(parseSupertags('{"supertags":{"a":{"fields":[{"name":"x","type":"new"},{"name":"tags"},5]},"1":{},"b":null}}')).toEqual([
      { tag: "a", folder: "", fields: [{ name: "x", type: "text" }] },
    ]);
  });

  it("checks names", () => {
    expect(cleanTag(" #To Read ")).toBe("To-Read");
    expect([tagProblem("كتاب"), tagProblem("a/b"), fieldProblem("Due date"), fieldProblem("المؤلف")]).toEqual([null, null, null, null]);
    for (const bad of ["", "12", "a b", "a.b"]) expect(tagProblem(bad)).not.toBeNull();
    for (const bad of ["", "tags", "a: b", "- a", "#a", "true", "null", "1a", " a"]) expect(fieldProblem(bad)).not.toBeNull();
    expect([isWithin("Book/novel", "book"), isWithin("bookshop", "book")]).toEqual([true, false]);
  });
});

describe("arranging", () => {
  const item = (title: string, properties = {}, mtime = 0): Item => ({ path: `${title}.md`, title, mtime, properties, embeds: [] });
  const status: Field = { name: "status", type: "select", options: ["Idea", "Active", "Done"] };
  const names = (items: Item[]) => items.map((i) => i.title).join("");

  it("sorts, with empty ones last", () => {
    const all = [item("a", { status: "Done", n: "10" }, 3), item("b", {}, 1), item("c", { status: "Idea", n: "9" }, 2)];
    expect(names(sorted(all, { by: "status", down: false }, [status]))).toBe("cab");
    expect(names(sorted(all, { by: "status", down: true }, [status]))).toBe("acb");
    expect(names(sorted(all, { by: "n", down: false }, [{ name: "n", type: "number" }]))).toBe("cab");
    expect(names(sorted(all, { by: "*", down: true }, []))).toBe("acb");
    expect(names(sorted(all, { by: "gone", down: true }, []))).toBe("cba");
  });

  it("makes columns, also for what is not a choice", () => {
    const columns = columnsOf([item("a", { status: "done" }), item("b", { status: "Lost" }), item("c")], status);
    expect(columns.map((c) => [c.name, names(c.items)])).toEqual([["No status", "c"], ["Idea", ""], ["Active", ""], ["Done", "a"], ["Lost", "b"]]);
    expect(columnsOf([item("a"), item("b", { ok: "true" })], { name: "ok", type: "checkbox" }).map((c) => [c.value, names(c.items)])).toEqual([[false, "a"], [true, "b"]]);
  });

  it("shows whole weeks", () => {
    const days = monthDays(2026, 1, 1).map(isoDay);
    expect([days[0], days.at(-1), days.length]).toEqual(["2026-01-26", "2026-03-01", 35]);
    expect(monthDays(2026, 1, 0).map(isoDay)).toHaveLength(28);
    expect(firstWeekday("not a language!")).toBe(1);
  });

  it("puts notes on their day", () => {
    const { days, undated } = byDay([item("a", { d: "2026-02-03T09:00" }), item("b", { d: "soon" })], { name: "d", type: "date" });
    expect([names(days.get("2026-02-03")!), names(undated)]).toEqual(["a", "b"]);
  });

  it("filters by title and fields", () => {
    const a = item("Garden plan", { status: "Active" });
    expect([matches(a, [status], "plan act"), matches(a, [status], "plan done"), matches(a, [], "")]).toEqual([true, false, true]);
  });

  it("finds a picture", () => {
    const vault = { getFirstLinkpathDest: (n: string) => (n === "x.pdf" ? { path: "x.pdf" } : n === "c.png" ? { path: "Pics/c.png" } : undefined), fileUrl: (p: string) => `/${p}` } as never;
    const isImage = (p: string) => p.endsWith(".png");
    const cover: Field[] = [{ name: "cover", type: "image" }];
    expect(pictureOf(item("a", { cover: "[[c.png|100]]" }), cover, vault, isImage)).toBe("/Pics/c.png");
    expect(pictureOf(item("a", { cover: "javascript:x" }), cover, vault, isImage)).toBeNull();
    expect(pictureOf({ ...item("a"), embeds: [{ link: "x.pdf" }, { link: "c.png" }] as never }, cover, vault, isImage)).toBe("/Pics/c.png");
  });
});
