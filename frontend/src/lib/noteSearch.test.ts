import { describe, expect, it } from "vitest";
import { history } from "./chat";
import { NoteSearch, type NoteText, sections, words } from "./noteSearch";

const note = (path: string, text: string, mtime = 0): NoteText => ({ path, text, mtime });
const filler = (n: number) => Array.from({ length: n }, (_, i) => note(`Filler/${i}.md`, `Notes about gardening and soup number ${i}. `.repeat(20)));
const paths = (found: { path: string }[]) => found.map((n) => n.path);

describe("words", () => {
  it("matches common forms of a word, in several languages", () => {
    expect(words("Flights")).toEqual(words("flight"));
    expect(words("الرحلة")).toEqual(words("رحلة"));
    expect(words("Café")).toEqual(words("cafe"));
    expect(words("東京旅行")).toEqual(expect.arrayContaining(words("旅行")));
  });
});

describe("sections", () => {
  it("keeps every character, in parts of limited size", () => {
    const text = `# One\n\n${"word ".repeat(900)}\n\n## Two\n\nshort\r\n\r\nlast ${"x".repeat(4000)}`;
    const parts = sections(text);
    expect(parts.join("")).toBe(text);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(1500);
  });
});

describe("picking notes for a question", () => {
  it("finds the note by its text or its name, and stays within the limit", () => {
    const notes = [...filler(200), note("Trips/Cairo.md", "The hotel is near the river."), note("Work.md", "Invoice for the hotel in Rome.")];
    const search = new NoteSearch();
    expect(paths(search.pick("Which hotel is by the river?", [], notes, null, 5000))[0]).toBe("Trips/Cairo.md");
    expect(paths(search.pick("cairo", [], notes, null, 5000))[0]).toBe("Trips/Cairo.md");
    const found = search.pick("soup", [], notes, null, 5000);
    expect(found.reduce((n, f) => n + f.text.length, 0)).toBeLessThanOrEqual(5000);
    expect(found.length).toBeGreaterThan(1);
  });

  it("sends the open note first, and the parts of a long note that matter", () => {
    const long = `# Diary\n\n${"Nothing happened today. ".repeat(400)}\n\n## Dentist\n\nThe dentist is called Miller.\n\n${"Rain again. ".repeat(400)}`;
    const notes = [...filler(50), note("Diary.md", long), note("Open.md", "On the screen")];
    const found = new NoteSearch().pick("Who is my dentist?", [], notes, "Open.md", 4000);
    expect(found[0]).toMatchObject({ path: "Open.md", text: "On the screen" });
    const diary = found.find((n) => n.path === "Diary.md")!;
    expect(diary.text).toContain("Miller");
    expect(diary.text).toContain("[…]");
  });

  it("uses the earlier questions, and the newest notes when no word fits", () => {
    const notes = [...filler(200), note("Cairo.md", "Leaves at nine."), note("Newest.md", "Bought paint", 5)];
    const search = new NoteSearch();
    expect(paths(search.pick("And when?", ["Tell me about Cairo"], notes, null, 4000))).toContain("Cairo.md");
    expect(paths(search.pick("zzz?", [], notes, null, 4000))).toContain("Newest.md");
  });

  it("notices a changed note", () => {
    const search = new NoteSearch();
    search.pick("x", [], [note("A.md", "old")], null, 1000);
    expect(search.pick("x", [], [note("A.md", "new")], "A.md", 1000)[0].text).toBe("new");
  });
});

describe("chat history", () => {
  it("leaves out unanswered questions and the oldest turns, so roles always alternate", () => {
    const turn = (question: string, answer: string) => ({ question, answer, sources: [] });
    const sent = history([turn("1", "x".repeat(50)), turn("2", "b"), turn("3", ""), turn("4", "d")], 20);
    expect(sent.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(sent[0].content).toBe("2");
  });
});
