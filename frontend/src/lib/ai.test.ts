import { afterEach, describe, expect, it, vi } from "vitest";
import { applyActionItems, applyRewrite, applySummary, applyTags, bodyRange, cleanAnswer, parseTags, runAi } from "./ai";
import { parseMetadata } from "./vault/metadata";

const tagsOf = (note: string) => parseMetadata(note).tags.map((t) => t.tag);

describe("putting an AI answer into a note", () => {
  it("leaves the properties out of what is rewritten", () => {
    const note = "---\ntags: [a]\n---\n\n# Title\nold text\n";
    expect(applyRewrite(note, bodyRange(note), "new")).toBe("---\ntags: [a]\n---\n\nnew\n");
    expect(bodyRange("no properties\n---\nx\n---\n").from).toBe(0);
  });

  it("only replaces the selection", () => {
    expect(applyRewrite("one two three", { from: 3, to: 8 }, "2")).toBe("one 2 three");
  });

  it("puts a summary below the title, or above the selected lines", () => {
    const note = "---\na: b\n---\n# Title\n\nText\nmore";
    expect(applySummary(note, bodyRange(note), false, "Short.\n- x")).toBe(
      "---\na: b\n---\n# Title\n\n> [!summary] Summary\n> Short.\n> - x\n\nText\nmore",
    );
    const from = note.indexOf("ore");
    expect(applySummary(note, { from, to: note.length }, true, "S")).toBe(
      "---\na: b\n---\n# Title\n\nText\n\n> [!summary] Summary\n> S\n\nmore",
    );
    expect(applySummary("Text", { from: 0, to: 4 }, false, "S")).toBe("> [!summary] Summary\n> S\n\nText");
  });

  it("adds action items at the end", () => {
    expect(applyActionItems("Text", "- [ ] a")).toBe("Text\n\n## Action items\n\n- [ ] a\n");
    expect(applyActionItems("Text\n", "- [ ] a")).toBe("Text\n\n## Action items\n\n- [ ] a\n");
  });

  it("adds tags in every style of properties without touching the rest", () => {
    expect(tagsOf(applyTags("Text", ["a", "b"]))).toEqual(["#a", "#b"]);
    for (const old of ["tags: [x, y]", "tags: x, y", "tags:\n  - x\n  - y", "tags:\n- x\n- y", "tag: x y"]) {
      const note = `---\ntitle: "Q: 1" # note\n${old}\ndate: 2026-01-01\n---\nText`;
      const result = applyTags(note, ["new"]);
      expect(tagsOf(result)).toEqual(["#x", "#y", "#new"]);
      expect(result).toContain('title: "Q: 1" # note\n');
      expect(result.endsWith("\ndate: 2026-01-01\n---\nText")).toBe(true);
    }
    expect(applyTags("---\ntitle: t\n---\nText", ["a"])).toBe("---\ntitle: t\ntags:\n  - a\n---\nText");
    expect(applyTags("---\n---\nText", ["a"])).toBe("---\ntags:\n  - a\n---\nText");
    expect(applyTags("Text", [])).toBe("Text");
  });

  it("reads tags from sloppy answers", () => {
    expect(parseTags("#Travel plans, food, 2026, `code`, Food\n- عربي", ["#food"])).toEqual(["Travel-plans", "code", "عربي"]);
  });

  it("removes reasoning and a fence around the whole answer", () => {
    expect(cleanAnswer("<think>hm</think>\nHello", "x")).toBe("Hello");
    expect(cleanAnswer("<think>still going", "x")).toBe("");
    expect(cleanAnswer("```markdown\nHello\n```", "x")).toBe("Hello");
    expect(cleanAnswer("```\ncode\n```", "```\nold\n```")).toBe("```\ncode\n```");
    expect(cleanAnswer("```\na\n```\ntext\n```\nb\n```", "x")).toBe("```\na\n```\ntext\n```\nb\n```");
  });
});

describe("runAi", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (...parts: string[]) => {
    const body = new ReadableStream({
      start(c) {
        for (const p of parts) c.enqueue(new TextEncoder().encode(p));
        c.close();
      },
    });
    vi.stubGlobal("fetch", async () => new Response(body));
    return runAi({ action: "summarize", text: "x" }, () => {}, new AbortController().signal);
  };

  it("joins the pieces, wherever the network splits them", async () => {
    expect(await answer('{"text":"He', 'llo"}\n\n{"text":" you"}\n{"do', 'ne":true}\n')).toBe("Hello you");
  });

  it("never takes an unfinished answer for a complete one", async () => {
    await expect(answer('{"text":"Half"}\n')).rejects.toThrow("connection was lost");
    await expect(answer('{"text":"Half"}\n{"error":"cut off"}\n')).rejects.toThrow("cut off");
  });
});
