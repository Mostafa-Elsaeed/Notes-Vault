import { describe, expect, it } from "vitest";
import { parseMetadata } from "@/lib/vault/metadata";
import { type BoardBy, columnsOf, moveToColumn } from "./board";
import { addAsNote, addToList, allTasks, changeTask, groupTasks, isWhole, listNames, makeNote, moveToList, readDetails, removeTask, setStatus, wholeTasks, writeDetails } from "./vault";

function vaultOf(notes: Record<string, string>, locked = "") {
  const metas = new Map<string, [string, ReturnType<typeof parseMetadata>]>();
  const vault = {
    getMarkdownFiles: () => Object.keys(notes).map((path) => ({ path })),
    getFileCache: (path: string) => {
      if (metas.get(path)?.[0] !== notes[path]) metas.set(path, [notes[path], parseMetadata(notes[path])]);
      return metas.get(path)![1];
    },
    cachedRead: (path: string) => notes[path],
    lockOf: (path: string) => (locked && path.startsWith(locked) ? locked : null),
    getEntry: () => ({ mtime: new Date(2026, 11, 28).getTime() }),
    getAvailablePath: (folder: string, name: string) => [`${folder}/${name}.md`, `${folder}/${name} 1.md`].find((p) => !(p in notes)),
    linkText: (path: string) => path.split("/").at(-1)!.slice(0, -3),
    delete: async (path: string) => void delete notes[path],
    rename: async (from: string, to: string) => {
      notes[to] = notes[from];
      delete notes[from];
    },
    exists: (path: string) => path in notes,
    refresh: async (path: string) => notes[path],
    modify: async (path: string, text: string) => void (notes[path] = text),
    create: async (path: string, text: string) => void (notes[path] = text),
  };
  return { vault: vault as never, saves: { flush: async () => {} } as never };
}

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
    expect(notes["a.md"]).toBe("- [ ] new\n- [ ] one\n- [x] two ✅ 2026-12-28");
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
    await addAsNote(where, "Inbox", { body: "Call Omar #work", due: "2026-12-30", time: null, priority: null, remind: null, finished: null }, "Number: 5");
    expect(notes).toEqual({ "Tasks/Call Omar.md": "To do, due 2026-12-30 #work\n\nNumber: 5\n" });
    await setStatus(where, items()[0], "done", new Date(2026, 11, 29));
    expect(notes["Tasks/Call Omar.md"]).toBe("Done on 2026-12-29, due 2026-12-30 #work\n\nNumber: 5\n");
    const path = await changeTask(where, items()[0], (t) => ({ ...t, body: "Call Lina" }));
    expect(path).toBe("Tasks/Call Lina.md");
    expect(notes[path]).toBe("Done on 2026-12-29, due 2026-12-30\n\nNumber: 5\n");
    await moveToList(where, items()[0], "Work");
    expect(Object.keys(notes)).toEqual(["Tasks/Work/Call Lina.md"]);
    await moveToList(where, items()[0], "inbox");
    expect(Object.keys(notes)).toEqual(["Tasks/Call Lina.md"]);
    await removeTask(where, items()[0]);
    expect(notes).toEqual({});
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
    expect(notes["a.md"]).toBe("- [ ] top\n  - [[Call Omar]] ^x\n  - [ ] two");
    expect(notes["Tasks/Call Omar.md"]).toBe("Doing, high priority\n\nCall [[Omar]]\n\n🔁 every day\n\n- [ ] number\n  - deep\n");
    await makeNote(where, items().find((i) => i.title === "Clean")!);
    expect(notes["Tasks/Home.md"]).toBe("- [ ] Cook\n");
    expect(notes["Tasks/Home/Clean.md"]).toBe("To do\n");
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
