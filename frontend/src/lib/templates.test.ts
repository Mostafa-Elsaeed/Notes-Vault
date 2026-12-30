import { describe, expect, it } from "vitest";
import { DATES, ensurePeriodNote, fillTemplate, matchTemplates, noteFromTemplate, onDay, periodFolder, periodTemplate, setPeriodFolder, setPeriodTemplate, templateSettings, templatesIn } from "./templates";
import { EXAMPLES, lookOf } from "./templateExamples";

const settings = templateSettings("{}");
const day = new Date(2026, 11, 30);
const now = new Date(2026, 0, 1, 9, 5);
const fill = (text: string) => fillTemplate(text, "Plan", day, settings, now);

function vaultOf(notes: Record<string, string>, locked = "-") {
  return {
    getMarkdownFiles: () => Object.keys(notes).filter((p) => p.endsWith(".md")).map((path) => ({ path })),
    lockOf: (path: string) => (path.startsWith(locked) ? locked : null),
    exists: (path: string) => path in notes,
    refresh: async (path: string) => notes[path],
    modify: async (path: string, text: string) => void (notes[path] = text),
    create: async (path: string, text: string) => ((notes[path] = text), { path }),
    getAvailablePath: (folder: string, name: string) => {
      const path = `${folder ? `${folder}/` : ""}${name}`;
      return `${path}.md` in notes ? `${path} 1.md` : `${path}.md`;
    },
  } as never;
}

describe("a template", () => {
  it("gets the name, the chosen day and the time of now", () => {
    expect(fill("{{title}} {{date}} {{ time }} {{date:D MMMM}} {{Date-1}} {{date+2:ddd}}")).toBe("Plan 2026-12-30 09:05 30 December 2026-12-29 Fri");
    expect(fill("{{other}} {{date:}} {x}")).toBe("{{other}} {{date:}} {x}");
  });

  it("uses the folder and formats of Obsidian's settings", () => {
    expect(templateSettings('{"folder":"/My templates/","dateFormat":"DD.MM.YYYY"}')).toEqual({ folder: "My templates", dateFormat: "DD.MM.YYYY", timeFormat: "HH:mm" });
    for (const damaged of ["", "null", "[]", '{"folder":""}', '{"folder":5}']) expect(templateSettings(damaged)).toEqual(settings);
  });

  it("is a note in the folder that is not locked", () => {
    expect(templatesIn(vaultOf({ "Templates/b.md": "", "templates/Work/a.md": "", "Other/c.md": "" }), "Templates").map((t) => t.name)).toEqual(["b", "Work/a"]);
    expect(templatesIn(vaultOf({ "Templates/b.md": "" }, "Templates"), "Templates")).toEqual([]);
  });

  it("makes a note that the calendar shows on its day", async () => {
    expect(onDay("---\ndue: 2026-12-30\n---\nx", "2026-12-30")).toBe("---\ndue: 2026-12-30\n---\nx");
    expect(onDay("x", "2026-12-30")).toContain("2026-12-30");
    const notes: Record<string, string> = { "Templates/M.md": "# {{title}}", "Work/Call.md": "" };
    expect(await noteFromTemplate(vaultOf(notes), "Templates/M.md", "Work", "Call", day)).toBe("Work/Call 1.md");
    expect(notes["Work/Call 1.md"]).toMatch(/^---\ndate: "?2026-12-30"?\n---\n# Call 1$/);
  });

  it("to start with has nothing left to fill in", () => {
    for (const { text, picture } of EXAMPLES) {
      expect(fill(text)).not.toMatch(/\{\{|[‹›]/);
      expect(fill(picture)).not.toMatch(/\{\{|[‹›]/);
      expect(text).not.toContain("Omar");
      expect(picture.split("\n")).toHaveLength(text.split("\n").length);
    }
    expect(lookOf("meeting").icon).toBe("meeting");
    expect(lookOf("My own")).toEqual(lookOf("My own"));
  });
});

describe("the template for daily notes", () => {
  it("is in the settings of Obsidian's daily notes, next to what else is there", async () => {
    const notes: Record<string, string> = { ".obsidian/daily-notes.json": '{"folder":"Diary"}' };
    const vault = vaultOf(notes);
    await setPeriodTemplate(vault, "day", "Templates/Day.md");
    expect(JSON.parse(notes[".obsidian/daily-notes.json"])).toEqual({ folder: "Diary", template: "Templates/Day" });
    expect(periodTemplate(notes[".obsidian/daily-notes.json"])).toBe("Templates/Day.md");
    await setPeriodTemplate(vault, "day", null);
    expect(JSON.parse(notes[".obsidian/daily-notes.json"])).toEqual({ folder: "Diary" });
  });

  it("is used for a new daily note, and never for one that is there", async () => {
    const notes: Record<string, string> = { ".obsidian/daily-notes.json": '{"template":"Templates/Day"}', "Templates/Day.md": "# {{date:D MMMM}}", "2026-12-31.md": "mine" };
    const vault = vaultOf(notes);
    expect(await ensurePeriodNote(vault, "day", day)).toBe("2026-12-30.md");
    expect(notes["2026-12-30.md"]).toBe("# 30 December");
    await ensurePeriodNote(vault, "day", new Date(2026, 11, 31));
    expect(notes["2026-12-31.md"]).toBe("mine");
  });

  it("is another one for the notes of months, whose dates count from the first day", async () => {
    const notes: Record<string, string> = { "Templates/Month.md": "# {{date:MMMM YYYY}} {{date}} {{title}}" };
    const vault = vaultOf(notes);
    await setPeriodTemplate(vault, "month", "Templates/Month.md");
    await setPeriodFolder(vault, "month", "Months");
    expect(JSON.parse(notes[".obsidian/monthly-notes.json"])).toEqual({ template: "Templates/Month", folder: "Months" });
    expect(periodFolder(notes[".obsidian/monthly-notes.json"])).toBe("Months");
    expect(await ensurePeriodNote(vault, "month", day)).toBe("Months/2026-12.md");
    expect(notes["Months/2026-12.md"]).toBe("# December 2026 2026-12-01 2026-12");
    expect(await ensurePeriodNote(vault, "day", day)).toBe("2026-12-30.md");
    await setPeriodFolder(vault, "month", "");
    expect(JSON.parse(notes[".obsidian/monthly-notes.json"])).toEqual({ template: "Templates/Month" });
  });

  it("fills a note that is still empty, with the formulas of its tables, but no other one", async () => {
    const plan = "| a | b |\n| - | - |\n| 1 | =a*2 |\n";
    const notes: Record<string, string> = { ".obsidian/daily-notes.json": '{"template":"Plan"}', "Plan.md": plan, "2026-12-30.md": "\n", "2026-12-31.md": "mine" };
    await ensurePeriodNote(vaultOf(notes), "day", day);
    await ensurePeriodNote(vaultOf(notes), "day", new Date(2026, 11, 31));
    expect([notes["2026-12-30.md"], notes["2026-12-31.md"]]).toEqual([plan, "mine"]);
  });

  it("is left out when it is gone or locked", async () => {
    const notes: Record<string, string> = { ".obsidian/daily-notes.json": '{"template":"Secret/Day"}', "Secret/Day.md": "secret" };
    await ensurePeriodNote(vaultOf(notes, "Secret"), "day", day);
    expect(notes["2026-12-30.md"]).toBe("");
    delete notes["2026-12-30.md"];
    delete notes["Secret/Day.md"];
    await ensurePeriodNote(vaultOf(notes), "day", day);
    expect(notes["2026-12-30.md"]).toBe("");
  });
});

describe("the dates in the menu", () => {
  it("are all filled in", () => {
    const filled = DATES.map((d) => fill(d.code));
    expect(filled).toEqual(["2026-12-30", "Wednesday, 30 December 2026", "Wednesday", "December 2026", "Week 53", "2026-12-29", "2026-12-31", "2027-01-06"]);
  });
});

describe("typing the name of a template", () => {
  it("finds names and words that start with it, the best first", () => {
    const all = ["Client meeting", "Daily note", "Meeting", "Work/Sprint"].map((name) => ({ name, path: `Templates/${name}.md` }));
    const names = (typed: string) => matchTemplates(all, typed).map((t) => t.name);
    expect(names("meet")).toEqual(["Meeting", "Client meeting"]);
    expect(names("daily n")).toEqual(["Daily note"]);
    expect(names("spr")).toEqual(["Work/Sprint"]);
    expect(names("eet")).toEqual([]);
    expect(names("")).toHaveLength(4);
  });
});
