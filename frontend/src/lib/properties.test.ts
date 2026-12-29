import { describe, expect, it } from "vitest";
import { parseMetadata } from "@/lib/vault/metadata";
import { setProperty, type Value } from "./properties";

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

  it.each<[Value]>([
    ["He said: \"it's\" #1"], ["'quoted'"], ["back\\slash: x"], ["[[Cover.png]]"], ["true"], ["نجيب محفوظ"], ["- x"],
    [4.5], [true], [false], [["a, b", "c: d", "#e"]], ["2026-12-25"],
  ])("comes back as it was written: %s", (value) => {
    // Properties are read as text.
    const name = "تاريخ الشراء";
    expect(parseMetadata(setProperty("Text", name, value)).frontmatter?.[name]).toEqual(Array.isArray(value) ? value : String(value));
  });
});
