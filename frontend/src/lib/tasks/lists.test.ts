import { describe, expect, it } from "vitest";
import { ListKeeper } from "./keeper";
import { folderOf, isList, listCalled, listName, listOfFile, listOfNote, listPath, listRenamed } from "./lists";
import { TASK_SETTINGS } from "./settings";
import { vaultOf } from "./testVault";
import { addAsNote, allTasks, listNames, moveToList, renameList } from "./vault";

const start = (notes: Record<string, string>) => {
  const where = vaultOf(notes);
  return { notes, where, vault: where.vault, keeper: new ListKeeper(where), items: () => allTasks(where.vault) };
};
const run = { body: "Run", due: "2026-12-30", time: null, remind: null, repeat: "every day", priority: null, finished: null };

describe("the lists of the habits", () => {
  it("are in a folder of their own, beside lists of tasks with the same names", async () => {
    const { notes, where, vault, items } = start({ "Tasks/Home/Clean.md": "%Status:Todo\n" });
    await addAsNote(where, ":Home", run);
    expect(notes["Habits/Home/Run.md"]).toBe("@Date:30/12/2026, *Repeat:every day, ~List:Home\n");
    expect(notes["Habits/Home.md"]).toBe("- [ ] [[Habits/Home/Run|Run]]\n");
    expect([listNames(vault), listNames(vault, true)]).toEqual([["Inbox", "Home"], [":Inbox", ":Home"]]);
    expect(items().map((t) => [t.title, t.list])).toEqual([["Clean", "Home"], ["Run", ":Home"]]);
  });
  it("move and get other names like those of the tasks", async () => {
    const { notes, where, items } = start({});
    await addAsNote(where, ":Inbox", run);
    await moveToList(where, items()[0], ":Health");
    await renameList(where, ":Health", ":Body");
    expect(Object.keys(notes).filter((p) => notes[p].trim()).sort()).toEqual(["Habits/Body.md", "Habits/Body/Run.md"]);
    expect(items()[0].list).toBe(":Body");
  });
  it("can be in another folder, also in that of the tasks", () => {
    const { vault } = start({ [TASK_SETTINGS]: '{"habits":"Tasks/Habits"}' });
    expect(["Tasks/Home/A.md", "Tasks/Habits/Home/A.md", "Tasks/Habits/A.md", "Tasks/A.md", "Notes/A.md"].map((p) => listOfNote(vault, p))).toEqual(["Home", ":Home", ":Inbox", "Inbox", null]);
    expect([listPath(vault, ":Home"), folderOf(vault, "Home"), listOfFile(vault, "Tasks/Habits/Home.md")]).toEqual(["Tasks/Habits/Home.md", "Tasks/Home", ":Home"]);
    expect([isList(vault, "Tasks/x.md"), isList(vault, "Habits/x.md")]).toEqual([true, false]);
  });
  it("are found by their names", () => {
    expect([listCalled("home", ["Home"]), listCalled("home", [":Home"], true), listCalled("New", [":Home"], true), listName(":Home")]).toEqual(["Home", ":Home", ":New", "Home"]);
  });
});

describe("habits from before they had a folder", () => {
  const old = () =>
    start({
      "Tasks/Habits/Run.md": "---\ndone: [2026-12-28]\n---\n%Status:Todo, @Date:30/12/2026, *Repeat:every day, ~List:Habits #health\n\nSlowly\n",
      "Tasks/Habits.md": "- [ ] [[Tasks/Habits/Run|Run]]\n",
      "Tasks/Home/Bins.md": "%Status:Todo, @Date:30/12/2026, *Repeat:every week, ~List:Home\n",
      "Plan.md": "- [ ] [[Tasks/Habits/Run|Run]]\n",
    });
  it("go there once, with all that is in them", async () => {
    const { notes, keeper } = old();
    await keeper.run();
    await keeper.run();
    expect(notes["Habits/Inbox/Run.md"]).toBe("---\ndone: [2026-12-28]\n---\n@Date:30/12/2026, *Repeat:every day, ~List:Inbox #health\n\nSlowly\n");
    expect(notes["Habits/Inbox.md"]).toBe("- [ ] [[Habits/Inbox/Run|Run]]\n");
    expect(notes["Plan.md"]).toBe("- [ ] [[Habits/Inbox/Run|Run]]\n");
    expect(Object.keys(notes).filter((p) => p.startsWith("Tasks/"))).toEqual(expect.arrayContaining(["Tasks/Home/Bins.md"]));
    expect(Object.keys(notes).some((p) => p.startsWith("Tasks/Habits"))).toBe(false);
    expect(JSON.parse(notes[TASK_SETTINGS])).toEqual({ habits: "Habits" });
  });
  it("leave what is no habit where it is", async () => {
    const { notes, keeper } = old();
    notes["Tasks/Habits/Buy shoes.md"] = "%Status:Todo, ~List:Habits\n";
    notes["Tasks/Habits.md"] += "- [ ] think\n";
    await keeper.run();
    expect(notes["Tasks/Habits.md"]).toBe("- [ ] think\n- [ ] [[Tasks/Habits/Buy shoes|Buy shoes]]\n");
    expect(notes["Habits/Inbox/Run.md"]).toBeTruthy();
  });
});

it("knows which list got another name with its file or its folder", () => {
  const { vault } = start({});
  expect(listRenamed(vault, "Tasks/Home.md", "Tasks/House.md")).toEqual({ from: "Home", to: "House" });
  expect(listRenamed(vault, "Habits/Gym", "Habits/Sport")).toEqual({ from: ":Gym", to: ":Sport" });
  expect(listRenamed(vault, "Tasks/Home.md", "Habits/Home.md")).toBeNull();
  expect(listRenamed(vault, "Tasks/Home.md", "Old/Home.md")).toBeNull();
  expect(listRenamed(vault, "Plan.md", "Trip.md")).toBeNull();
});

it("does not bring a folder back that is moved while the lists are written", async () => {
  const notes: Record<string, string> = { "Tasks/A/One.md": "~List:A\n", "Tasks/B/Two.md": "~List:B\n" };
  const where = vaultOf(notes);
  const vault = where.vault as unknown as { create: (path: string, text: string) => Promise<void>; rename: (from: string, to: string) => Promise<void>; isMoving?: boolean };
  const create = vault.create;
  vault.create = async (path, text) => {
    await create(path, text);
    await vault.rename("Tasks", ".tasks");
  };
  await new ListKeeper(where).run();
  expect(Object.keys(notes).filter((path) => path.startsWith("Tasks/"))).toEqual([]);

  // On its way: the server has moved it, and here it is still in the old place.
  const others: Record<string, string> = { "Tasks/A/One.md": "~List:A\n" };
  const moving = vaultOf(others);
  Object.assign(moving.vault, { isMoving: true });
  await new ListKeeper(moving).run();
  expect(others["Tasks/A.md"]).toBeUndefined();
  Object.assign(moving.vault, { isMoving: false });
  await new ListKeeper(moving).run();
  expect(others["Tasks/A.md"]).toContain("One");
});
