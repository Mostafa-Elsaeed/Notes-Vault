import { beforeEach, describe, expect, it } from "vitest";
import { taskItems } from "@/lib/tasks/items";
import { vaultOf } from "@/lib/tasks/testVault";
import { listNames, type Where } from "@/lib/tasks/vault";
import type { Kind } from "./actions";
import { agentKnows } from "./knows";
import { planOf, type There } from "./plan";

const now = new Date(2026, 11, 30, 10);
let notes: Record<string, string>;
let where: Where;

beforeEach(() => {
  notes = {
    "Tasks/Home/Water the plants.md": "%Status:Todo, @Date:30/12/2026, ~List:Home #green\n",
    "Tasks/Home/Fix the door.md": "%Status:Todo, ~List:Home\n",
    "Tasks/Work/Fix the door.md": "%Status:Todo, ~List:Work\n",
    "Habits/Inbox/Read.md": "@Date:30/12/2026, *Repeat:every day, ~List:Inbox\n",
    "Reading list.md": "- Dune\n- Emma\n",
    "Private/Diary.md": "secret\n",
    "Private/Tasks.md": "x\n",
  };
  where = vaultOf(notes, "Private/") as unknown as Where;
});

const there = (more: Partial<There> = {}): There => {
  const vault = where.vault;
  return { vault, ...taskItems(vault, null, true, true), lists: listNames(vault), routines: listNames(vault, true), statuses: ["Waiting"], hasDailyNotes: true, now, ...more };
};
const plan = (kind: Kind, fields: Record<string, string>, tags: string[] = []) => planOf({ do: kind, fields, tags }, there());
const run = async (...args: Parameters<typeof plan>) => {
  const { run, problem } = plan(...args);
  expect(problem).toBeUndefined();
  return run!(where);
};

describe("tasks and habits", () => {
  it("makes a task with all that was said", async () => {
    const fields = { title: "Call Omar", day: "2027-01-05", time: "17:00", list: "home", priority: "high", remind: "10m", details: "About the car" };
    expect(plan("task", fields, ["family"])).toMatchObject({ label: "New task in Home", title: "Call Omar", task: { due: "2027-01-05", time: "17:00", priority: "high", newList: null, tags: ["family"] } });
    const path = await run("task", fields, ["family"]);
    expect(path).toBe("Tasks/Home/Call Omar.md");
    expect(notes[path!]).toBe("!Priority:High, %Status:Todo, @Date:05/01/2027, @Time:5:00pm, ^Reminder:10m, ~List:Home #family\n\n“Call Omar” on Tuesday, January 5, 2027 at 5:00 PM. Reminds you 10 minutes before: on Tuesday, January 5, 2027 at 4:50 PM. High priority. In the list “Home”, with #family.\n\nAbout the car\n");
  });

  it("keeps words of the title as words", () => {
    expect(plan("task", { title: "Read the friday report at 5pm !high" }).task).toMatchObject({ due: null, time: null, priority: null });
  });

  it("makes a habit, every day when nothing is said", async () => {
    expect(plan("habit", { title: "Stretch" })).toMatchObject({ label: "New habit", task: { repeat: "every day", due: null } });
    const path = await run("habit", { title: "Run", repeat: "every monday and thursday", time: "07:00", list: "Gym days" });
    expect(path).toBe("Habits/Gym days/Run.md");
    expect(notes[path!]).toContain("*Repeat:every week on Monday, Thursday");
  });

  it("says what it does not understand instead of leaving it out", () => {
    expect(plan("task", { title: "x", day: "soonish" }).problem).toContain("soonish");
    expect(plan("task", { title: "x", repeat: "now and then" }).problem).toBeTruthy();
    expect(plan("task", { title: "x", day: "2027-01-05 and more" }).problem).toBeTruthy();
    expect(plan("task", {}).problem).toContain("title");
    expect(plan("task", { title: "x", list: "../.obsidian" }).problem).toBeTruthy();
  });

  it("changes a task and keeps the rest of it", async () => {
    await run("change", { item: "Water the plants", day: "2027-01-02", priority: "low" });
    expect(notes["Tasks/Home/Water the plants.md"]).toMatch(/!Priority:Low.*@Date:02\/01\/2027.*~List:Home #green/);
  });

  it("ticks a task, and a habit for today", async () => {
    await run("done", { item: "water the plants" });
    expect(notes["Tasks/Home/Water the plants.md"]).toContain("%Status:Done");
    await run("done", { item: "Read" });
    expect(notes["Habits/Inbox/Read.md"]).toContain("done: [2026-12-30]");
  });

  it("does not guess which one is meant", () => {
    expect(plan("delete", { item: "Fix the door" }).problem).toContain("several");
    expect(plan("delete", { item: "Nothing" }).problem).toContain("no task");
  });

  it("does not make what is turned off", () => {
    expect(planOf({ do: "task", fields: { title: "x" }, tags: [] }, there({ lists: null })).problem).toContain("turned off");
  });
});

describe("notes", () => {
  it("makes a note, and does not write over one", async () => {
    await run("note", { path: "Trips/Rome", text: "Three days" });
    expect(notes["Trips/Rome.md"]).toBe("Three days\n");
    expect(plan("note", { path: "Trips/Rome", text: "x" }).title).toBe("Rome 1");
  });

  it("adds to a note and changes a passage", async () => {
    await run("append", { path: "reading list", text: "- Walden" });
    await run("edit", { path: "Reading list", old: "- Emma", new: "- Persuasion" });
    expect(notes["Reading list.md"]).toBe("- Dune\n- Persuasion\n\n- Walden\n");
    expect(plan("edit", { path: "Reading list", old: "- ", new: "" }).problem).toBeTruthy();
    expect(plan("edit", { path: "Reading list", old: "gone", new: "" }).problem).toContain("not in the note");
  });

  it("stays out of locked and hidden folders", () => {
    for (const path of ["Private/Diary", ".obsidian/plugins/x/main", "Private/New", "../up", "a/../../b"]) {
      expect(plan("note", { path, text: "x" }).problem, path).toBeTruthy();
      expect(plan("append", { path, text: "x" }).problem, path).toBeTruthy();
    }
    expect(plan("append", { path: "Diary", text: "x" }).problem).toBeTruthy();
    expect(plan("move", { path: "Reading list", to: ".obsidian/x" }).problem).toBeTruthy();
  });
});

it("tells the AI what is there, but nothing that is locked, and nothing at all when one note is asked about", () => {
  const vault = Object.assign(where.vault, { getVisibleEntries: () => [{ path: "Trips", kind: "folder" }, { path: "Private/", kind: "folder" }] });
  const known = agentKnows({ ...there(), vault }, true);
  expect(known.tasks).toContain("Water the plants | in Home | day 2026-12-30");
  expect(known.habits).toEqual(["Read | every day | not done today"]);
  expect(known.folders).toEqual(["Trips"]);
  expect(agentKnows({ ...there({ routines: null }), vault }, false)).toEqual({ tasks: [], habits: null, lists: [], routines: [], folders: [] });
});
