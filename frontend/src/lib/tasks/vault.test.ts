import { describe, expect, it } from "vitest";
import { type BoardBy, columnsOf, matrixOf, moveToColumn } from "./board";
import { withDue } from "./format";
import { addDays, isoDay } from "@/lib/days";
import { vaultOf } from "./testVault";
import { ListKeeper } from "./keeper";
import { addAsNote, addToList, allTasks, changeTask, groupTasks, isWhole, listNames, makeNote, moveToList, readDetails, removeTask, renameList, setStatus, wholeTasks, writeDetails } from "./vault";

describe("the tasks of a vault", () => {
  it("are in groups by day, with their parts below them", () => {
    const { vault } = vaultOf({
      "Kitchen.md": "- [ ] Box\n- [ ] Late 📅 2026-12-01\n- [ ] Big 📅 2026-12-28\n  - [x] part\n  - [ ] own day 📅 2026-12-30\n- [x] Old ✅ 2026-12-02",
      "Tasks/Inbox.md": "- [ ] Someday\n- [ ] Urgent ⏫\n- [ ] Early ⏰ 08:00 📅 2026-12-28",
    });
    const groups = groupTasks(allTasks(vault), "2026-12-28");
    const names = (g: { title: string }[]) => g.map((i) => i.title);
    expect(names(groups.late)).toEqual(["Late"]);
    expect(names(groups.today)).toEqual(["Early", "Big"]);
    expect(names(groups.upcoming)).toEqual(["own day"]);
    expect(names(groups.undated)).toEqual(["Urgent", "Someday", "Box"]);
    expect(names(groups.done)).toEqual(["Old"]);
    expect([...groups.parts.values()].map(names)).toEqual([["part"]]);
  });

  it("leave out locked folders", () => {
    expect(allTasks(vaultOf({ "Private/a.md": "- [ ] secret" }, "Private").vault)).toEqual([]);
  });

  it("leave out templates, and boxes without a text", () => {
    expect(allTasks(vaultOf({ "Templates/a.md": "- [ ] {{title}}", "b.md": "- [ ] \n- [ ] b" }).vault, "Templates").map((t) => [t.title, t.index])).toEqual([["b", 1]]);
  });

  it("have a list for each note in the folder, and always an inbox", () => {
    expect(listNames(vaultOf({ "a.md": "" }).vault)).toEqual(["Inbox"]);
    expect(listNames(vaultOf({ "Tasks/Work.md": "", "tasks/inbox.md": "", "Tasks/Home/Garden.md": "" }).vault)).toEqual(["Inbox", "Home/Garden", "Work"]);
  });
});

describe("changing a task", () => {
  it("finds it when another device put lines above it", async () => {
    const notes: Record<string, string> = { "a.md": "- [ ] one\n- [ ] two" };
    const where = vaultOf(notes);
    const two = allTasks((where as { vault: never }).vault)[1];
    notes["a.md"] = "- [ ] new\n- [ ] one\n- [ ] two";
    await setStatus(where, two, "done", new Date(2026, 11, 28));
    expect(notes["a.md"]).toBe("- [ ] new\n- [ ] one\n- [x] two @Done:28/12/2026");
    await expect(setStatus(where, two, "done")).rejects.toThrow('"two" is not in "a" any more');
  });

  it("makes the list for a new one", async () => {
    const notes: Record<string, string> = { "Tasks/Work.md": "# Work\n" };
    const where = vaultOf(notes, "Private");
    await addToList(where, "Inbox", "- [ ] a");
    await addToList(where, "work", "- [ ] b");
    await addToList(where, "Work", "- [ ] c");
    expect(notes).toEqual({ "Tasks/Inbox.md": "- [ ] a\n", "Tasks/Work.md": "# Work\n\n- [ ] b\n- [ ] c\n" });
  });

  it("moves it to another list with its parts", async () => {
    const notes: Record<string, string> = { "a.md": "- [ ] top\n  - [ ] one\n    - part\n\n  - [ ] two\ntext" };
    const where = vaultOf(notes);
    await moveToList(where, allTasks((where as { vault: never }).vault)[1], "Work");
    expect(notes).toEqual({ "a.md": "- [ ] top\n\n  - [ ] two\ntext", "Tasks/Work.md": "- [ ] one\n  - part\n" });
  });
});

describe("a task that is a note of its own", () => {
  const start = (notes: Record<string, string>) => {
    const where = vaultOf(notes);
    return { notes, where, items: () => allTasks((where as { vault: never }).vault) };
  };

  it("is in the inbox, or in the list of its folder, and its boxes are its parts", () => {
    const { items, where } = start({ "Tasks/Call Omar.md": "high priority, tomorrow at 5pm #work\n\nAbout:\n- [x] one\n", "Tasks/Clients/Offer.md": "Doing", "Tasks/Home.md": "- [ ] Clean", "Other.md": "high priority" });
    const [call, part, offer, clean, ...rest] = items();
    expect(call).toMatchObject({ title: "Call Omar", list: "Inbox", tags: ["work"], task: { due: "2026-12-29", time: "17:00", priority: "high" } });
    expect(offer).toMatchObject({ title: "Offer", list: "Clients", status: "doing" });
    expect(clean).toMatchObject({ title: "Clean", list: "Home" });
    expect(rest).toEqual([]);
    expect(wholeTasks(items()).parts.get("Tasks/Call Omar.md\n-1")).toEqual([part]);
    expect(listNames((where as { vault: never }).vault)).toEqual(["Inbox", "Clients", "Home"]);
  });

  it("is made, changed, renamed, moved and deleted", async () => {
    const { notes, where, items } = start({});
    await addAsNote(where, "Inbox", { body: "Call Omar #work", due: "2026-12-30", time: null, priority: null, remind: null, repeat: null, finished: null }, "Number: 5");
    expect(notes).toEqual({ "Tasks/Inbox/Call Omar.md": "%Status:Todo, @Date:30/12/2026, ~List:Inbox #work\n\nNumber: 5\n", "Tasks/Inbox.md": "- [ ] [[Tasks/Inbox/Call Omar|Call Omar]]\n" });
    await setStatus(where, items()[0], "done", new Date(2026, 11, 29));
    expect(notes["Tasks/Inbox/Call Omar.md"]).toBe("%Status:Done, @Date:30/12/2026, @Done:29/12/2026, ~List:Inbox #work\n\nNumber: 5\n");
    const path = await changeTask(where, items()[0], (t) => ({ ...t, body: "Call Lina" }));
    expect(path).toBe("Tasks/Inbox/Call Lina.md");
    expect(notes[path]).toBe("%Status:Done, @Date:30/12/2026, @Done:29/12/2026, ~List:Inbox\n\nNumber: 5\n");
    await moveToList(where, items()[0], "Work");
    expect(items().map((i) => i.path)).toEqual(["Tasks/Work/Call Lina.md"]);
    await moveToList(where, items()[0], "Inbox");
    expect(items().map((i) => i.path)).toEqual(["Tasks/Inbox/Call Lina.md"]);
    await removeTask(where, items()[0]);
    expect(items()).toEqual([]);
  });

  it("keeps what another device wrote in the details", async () => {
    const { notes, where } = start({ "Tasks/A.md": "To do\n\none\n\ntwo\n" });
    const before = await readDetails(where, "Tasks/A.md");
    notes["Tasks/A.md"] = "Doing\n\none\n\ntwo\nthree\n";
    await writeDetails(where, "Tasks/A.md", before, "ONE\n\ntwo");
    expect(notes["Tasks/A.md"]).toBe("Doing\n\nONE\n\ntwo\nthree\n");
  });

  it("can be made of a line, with what is below it", async () => {
    const { notes, where, items } = start({ "a.md": "- [ ] top\n  - [/] Call [[Omar]] ⏫ 🔁 every day ^x\n    - [ ] number\n      - deep\n  - [ ] two", "Tasks/Home.md": "- [ ] Clean\n- [ ] Cook\n" });
    await makeNote(where, items()[1]);
    expect(notes["a.md"]).toBe("- [ ] top\n  - [/] [[Tasks/Inbox/Call Omar|Call Omar]] ^x\n  - [ ] two");
    expect(notes["Tasks/Inbox/Call Omar.md"]).toBe("!Priority:High, %Status:Doing, @Repeat:every day, ~List:Inbox\n\nCall [[Omar]]\n\n- [ ] number\n  - deep\n");
    await makeNote(where, items().find((i) => i.title === "Clean")!);
    expect(notes["Tasks/Home.md"]).toBe("- [ ] Cook\n- [ ] [[Tasks/Home/Clean|Clean]]\n");
    expect(notes["Tasks/Home/Clean.md"]).toBe("%Status:Todo, ~List:Home\n");
    expect(items().filter(isWhole)).toHaveLength(2);
  });
});

describe("the board", () => {
  const start = () => {
    const notes: Record<string, string> = { "a.md": "- [ ] one ⏫\n  - [ ] part\n- [/] two\n- [x] three ✅ 2026-12-01", "Tasks/Home.md": "- [ ] four 📅 2026-12-30\n" };
    const where = vaultOf(notes);
    const { whole } = wholeTasks(allTasks((where as { vault: never }).vault));
    const board = (by: BoardBy) => columnsOf(whole, by, ["Inbox", "Home"]);
    return { notes, where, whole, board };
  };
  const shown = (columns: { name: string; items: { title: string }[] }[]) => columns.map((c) => [c.name, ...c.items.map((i) => i.title)]);

  it("has columns for the status, the priority and the list", () => {
    const { board } = start();
    expect(shown(board("status"))).toEqual([["To do", "four", "one"], ["Doing", "two"], ["Done", "three"]]);
    expect(shown(board("priority"))).toEqual([["High", "one"], ["Medium"], ["Low"], ["No priority", "four", "two"]]);
    expect(shown(board("list"))).toEqual([["Inbox"], ["Home", "four"], ["Other notes", "one", "two"]]);
  });

  it("changes a task that is moved", async () => {
    const { notes, where, whole, board } = start();
    const [one, , three] = whole;
    await moveToColumn(where, three, board("status")[1]);
    expect(notes["a.md"]).toContain("- [/] three");
    expect(notes["a.md"]).not.toContain("✅");
    await moveToColumn(where, one, board("priority")[2]);
    expect(notes["a.md"]).toContain("- [ ] one 🔽\n");
    await moveToColumn(where, whole[3], board("list")[2]);
    expect(notes["Tasks/Home.md"]).toContain("four");
    await moveToColumn(where, whole[3], board("list")[0]);
    expect(notes["Tasks/Inbox.md"]).toBe("- [ ] four 📅 2026-12-30\n");
  });
});

it("renames a list with its note and its folder", async () => {
  const notes: Record<string, string> = { "Tasks/Work.md": "- [ ] a\n", "Tasks/Home.md": "- [ ] b\n" };
  const where = vaultOf(notes);
  await expect(renameList(where, "Work", "Home")).rejects.toThrow("already");
  await renameList(where, "Work", "💼 Work");
  expect(Object.keys(notes)).toEqual(["Tasks/Home.md", "Tasks/💼 Work.md"]);
});

describe("the file of a list", () => {
  const start = (notes: Record<string, string>, times: Record<string, number> = {}) => {
    const where = vaultOf(notes, "", times);
    return { notes, where, keeper: new ListKeeper(where), items: () => allTasks((where as { vault: never }).vault) };
  };
  const task = { body: "Call Omar", due: null, time: null, priority: null, remind: null, repeat: null, finished: null };

  it("has a line for each task, and follows it", async () => {
    const { notes, where, items } = start({ "Tasks/Home.md": "# Home\n\n- [ ] by hand\n" });
    await addAsNote(where, "Home", task);
    await addAsNote(where, "Home", { ...task, body: "Clean" });
    const lines = (omar: string) => `# Home\n\n- [ ] by hand\n${omar}- [ ] [[Tasks/Home/Clean|Clean]]\n`;
    expect(notes["Tasks/Home.md"]).toBe(lines("- [ ] [[Tasks/Home/Call Omar|Call Omar]]\n"));
    // It is there once, and not again for its line.
    expect(items().map((t) => t.title).sort()).toEqual(["Call Omar", "Clean", "by hand"]);
    const omar = () => items().find((t) => t.title.startsWith("Call"))!;
    await setStatus(where, omar(), "done", new Date(2026, 11, 29));
    expect(notes["Tasks/Home.md"]).toBe(lines("- [x] [[Tasks/Home/Call Omar|Call Omar]]\n"));
    await changeTask(where, omar(), (t) => ({ ...t, body: "Call Lina" }));
    expect(notes["Tasks/Home.md"]).toBe(lines("- [x] [[Tasks/Home/Call Lina|Call Lina]]\n"));
    await moveToList(where, omar(), "Work");
    expect([notes["Tasks/Home.md"], notes["Tasks/Work.md"]]).toEqual([lines(""), "- [x] [[Tasks/Work/Call Lina|Call Lina]]\n"]);
    await removeTask(where, omar());
    expect(notes["Tasks/Work.md"].trim()).toBe("");
  });

  it("ticks the task when its line is ticked, and the other way round", async () => {
    const { notes, keeper } = start({ "Tasks/Home/A.md": "To do\n\nmore\n", "Tasks/Home/B.md": "To do\n" });
    await keeper.run();
    expect(notes["Tasks/Home.md"]).toBe("- [ ] [[Tasks/Home/A|A]]\n- [ ] [[Tasks/Home/B|B]]\n");
    notes["Tasks/Home.md"] = "- [x] [[Tasks/Home/A|A]]\n- [ ] [[Tasks/Home/B|B]]\n";
    notes["Tasks/Home/B.md"] = "Doing\n";
    await keeper.run();
    expect(notes["Tasks/Home/A.md"]).toMatch(/^%Status:Done, @Done:[\d/]+, ~List:Home\n\nmore\n$/);
    expect(notes["Tasks/Home.md"]).toBe("- [x] [[Tasks/Home/A|A]]\n- [/] [[Tasks/Home/B|B]]\n");
    notes["Tasks/Home.md"] = notes["Tasks/Home.md"].replace("[x]", "[ ]");
    await keeper.run();
    expect(notes["Tasks/Home/A.md"]).toBe("%Status:Todo, ~List:Home\n\nmore\n");
  });

  it("believes the newer one when both were changed while Quanta was closed", async () => {
    const files = () => ({ "Tasks/Home/A.md": "To do\n", "Tasks/Home.md": "- [x] [[Tasks/Home/A|A]]\n" });
    const ticked = start(files(), { "Tasks/Home.md": 2, "Tasks/Home/A.md": 1 });
    await ticked.keeper.run();
    expect(ticked.notes["Tasks/Home/A.md"]).toMatch(/^%Status:Done/);
    const opened = start(files(), { "Tasks/Home.md": 1, "Tasks/Home/A.md": 2 });
    await opened.keeper.run();
    expect(opened.notes).toEqual({ "Tasks/Home/A.md": "To do\n", "Tasks/Home.md": "- [ ] [[Tasks/Home/A|A]]\n" });
  });

  it("loses the line of a note that was deleted or renamed elsewhere, and nothing else", async () => {
    const { notes, keeper } = start({ "Tasks/Home/A.md": "To do\n", "Tasks/Home/B.md": "To do\n", "Tasks/Home.md": "Text\n\n- [ ] [[Other]]\n" });
    await keeper.run();
    delete notes["Tasks/Home/A.md"];
    notes["Tasks/Home/C.md"] = notes["Tasks/Home/B.md"];
    delete notes["Tasks/Home/B.md"];
    await keeper.run();
    expect(notes["Tasks/Home.md"]).toBe("Text\n\n- [ ] [[Other]]\n- [ ] [[Tasks/Home/C|C]]\n");
    const before = notes["Tasks/Home.md"];
    await keeper.run();
    expect(notes["Tasks/Home.md"]).toBe(before);
    delete notes["Tasks/Home/C.md"];
    await keeper.run();
    expect(notes["Tasks/Home.md"]).toBe("Text\n\n- [ ] [[Other]]\n");
  });

  it("shows a task once while its line still has the name that the list had before", () => {
    const { items } = start({ "Tasks/Family/Call mom.md": "To do\n", "Tasks/Family.md": "- [ ] [[Tasks/Home/Call mom|Call mom]]\n- [ ] [[Tasks/Home/Other|Other]]\n" });
    expect(items().filter((t) => t.list === "Family").map((t) => [t.title, isWhole(t)])).toEqual([["Call mom", true], ["Other", false]]);
  });

  it("is named in its notes, also after its folder was renamed", async () => {
    const { notes, where, keeper } = start({ "Tasks/Home/A.md": "%Status:Todo, ~List:Home\n", "Tasks/Home/B.md": "To do\n" });
    await keeper.run();
    await renameList(where, "Home", "New house");
    await keeper.run();
    expect(notes["Tasks/New house/A.md"]).toBe('%Status:Todo, ~List:"New house"\n');
    expect(notes["Tasks/New house/B.md"]).toBe("To do\n");
  });

  it("is followed by lines in other notes, and follows them", async () => {
    const plan = (omar: string) => `# Plan\n\n- [ ] other\n${omar}`;
    const { notes, where, keeper, items } = start({ "Plan.md": plan("- [ ] Call Omar ⏫\n") });
    await makeNote(where, items()[1], "Home");
    expect(notes["Tasks/Home/Call Omar.md"]).toBe("!Priority:High, %Status:Todo, ~List:Home\n");
    expect(notes["Plan.md"]).toBe(plan("- [ ] [[Tasks/Home/Call Omar|Call Omar]]\n"));
    expect(items().map((t) => t.title).sort()).toEqual(["Call Omar", "other"]);
    await keeper.run();
    notes["Plan.md"] = plan("- [x] [[Tasks/Home/Call Omar|ring him]]\n");
    await keeper.run();
    expect(notes["Tasks/Home/Call Omar.md"]).toMatch(/^!Priority:High, %Status:Done/);
    expect(notes["Tasks/Home.md"]).toBe("- [x] [[Tasks/Home/Call Omar|Call Omar]]\n");
    expect(notes["Plan.md"]).toContain("|ring him]]");
    await changeTask(where, items().find((t) => isWhole(t))!, (t) => ({ ...t, body: "Call Lina" }));
    expect(notes["Plan.md"]).toBe(plan("- [x] [[Tasks/Home/Call Lina|Call Lina]]\n"));
    await removeTask(where, items().find((t) => isWhole(t))!);
    expect(notes["Plan.md"].trim()).toBe(plan("").trim());
  });

  it("is in the folder that the vault has chosen", async () => {
    const { notes, where, items } = start({ ".obsidian/quanta-lists.json": '{"folder":"To do/Mine"}', "Tasks/Old.md": "high priority\n" });
    await addAsNote(where, "Inbox", task);
    expect(notes["To do/Mine/Inbox/Call Omar.md"]).toBe("%Status:Todo, ~List:Inbox\n");
    expect(notes["To do/Mine/Inbox.md"]).toBe("- [ ] [[To do/Mine/Inbox/Call Omar|Call Omar]]\n");
    expect(items().map((t) => [t.title, t.list])).toEqual([["Call Omar", "Inbox"]]);
  });
});

describe("a task that repeats", () => {
  const today = isoDay(new Date());
  const shown = (day: string) => day.split("-").reverse().join("/");
  const later = (n: number) => isoDay(addDays(new Date(), n));
  const start = (notes: Record<string, string>) => {
    const where = vaultOf(notes);
    return { notes, where, keeper: new ListKeeper(where), items: () => allTasks((where as { vault: never }).vault) };
  };

  it("keeps its note, which gets the next day and open parts", async () => {
    const { notes, where, items } = start({ "Tasks/Home/Clean.md": `To do, remind me on ${today} at 09:00, every week #a\n\n- [x] floor ✅ ${today}\n- [x] [[Tasks/Home/Other]]\n` });
    await setStatus(where, items().find(isWhole)!, "done");
    expect(notes["Tasks/Home/Clean.md"]).toBe(`---\ndone: [${today}]\n---\n%Status:Todo, @Date:${shown(later(7))}, @Time:9:00am, @Repeat:every week, ~List:Home #a\n\n- [ ] floor\n- [x] [[Tasks/Home/Other]]\n`);
    expect(items().find(isWhole)).toMatchObject({ status: "todo", task: { due: later(7), repeat: "every week" } });
  });

  it("is open again in the file of its list, and one tick counts once on all devices", async () => {
    const { notes, items, keeper } = start({ "Tasks/Home/Clean.md": `To do, due ${today}, every day\n` });
    await keeper.run();
    const list = notes["Tasks/Home.md"];
    expect(list).toContain("- [ ] [[Tasks/Home/Clean|Clean]]");
    notes["Tasks/Home.md"] = list.replace("[ ]", "[x]");
    await keeper.run();
    expect(notes["Tasks/Home.md"]).toBe(list);
    expect(items().find(isWhole)!.task.due).toBe(later(1));
    // The note came from another device, and its list has the tick still.
    notes["Tasks/Home.md"] = list.replace("[ ]", "[x]");
    await keeper.run();
    expect(notes["Tasks/Home.md"]).toBe(list);
    expect(items().find(isWhole)!.task.due).toBe(later(1));
  });

  it("stops when it has no day any more", async () => {
    const { notes, where, items } = start({ "a.md": `- [ ] a 🔁 every day 📅 ${today}` });
    await changeTask(where, items()[0], (t) => withDue(t, null));
    expect(notes["a.md"]).toBe("- [ ] a");
  });
});

describe("the matrix", () => {
  const now = new Date(2026, 11, 29);
  it("has a field for each pair of urgent and important, and moving a task changes only what has to be", async () => {
    const notes: Record<string, string> = { "a.md": "- [ ] A ⏫ 📅 2026-12-30\n- [ ] B 🔼 📅 2027-01-02\n- [ ] C 🔽 📅 2026-12-01\n- [ ] D\n- [x] E ⏫" };
    const where = vaultOf(notes);
    const items = () => allTasks((where as { vault: never }).vault);
    const fields = () => matrixOf(items(), now).map((c) => c.items.map((i) => i.title).join());
    expect(fields()).toEqual(["A", "B", "C", "D"]);
    const move = async (title: string, id: string) => moveToColumn(where, items().find((i) => i.title === title)!, matrixOf(items(), now).find((c) => c.id === id)!);
    await move("A", "plan");
    await move("B", "first");
    await move("C", "later");
    await move("D", "first");
    expect(notes["a.md"]).toBe("- [ ] A ⏫ 📅 2027-01-05\n- [ ] B 🔼 📅 2026-12-29\n- [ ] C 🔽 📅 2027-01-05\n- [ ] D !Priority:High, @Date:29/12/2026\n- [x] E ⏫");
    expect(fields()).toEqual(["D,B", "A", "", "C"]);
  });
});
