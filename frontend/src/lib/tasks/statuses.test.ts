import { describe, expect, it } from "vitest";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { columnsOf, moveToColumn } from "./board";
import { fieldsIn, writeField } from "./fields";
import { ListKeeper } from "./keeper";
import { headOf } from "./note";
import { parseQuick } from "./quick";
import { changeStatuses, dropStatus, freeColour, lookOfStatus, moveStatus, problemWith, putStatus, readStatuses, STATUSES, statusesOf } from "./statuses";
import { suggest, symbolAt } from "./suggest";
import { convertSymbols } from "./symbols";
import { vaultOf } from "./testVault";
import { allTasks, isWhole, replaceStatus, setStatus } from "./vault";

const names = (all: { value: string }[]) => all.map((s) => s.value);
const written = (...statuses: unknown[]) => JSON.stringify({ statuses });

describe("the statuses of a vault", () => {
  it("are the three when there are no others", () => {
    for (const text of ["{}", "broken", '{"statuses":7}', written(null, { name: 3 }, { name: "" })]) expect(readStatuses(text), text).toEqual(STATUSES);
  });

  it("have the order of the settings, and always the three", () => {
    expect(names(readStatuses(written({ name: "done" }, { name: "Waiting" }, { name: "todo" }, { name: "waiting" })))).toEqual(["done", "Waiting", "todo", "doing"]);
    expect(names(readStatuses(written({ name: "In review" })))).toEqual(["todo", "doing", "In review", "done"]);
    expect(lookOfStatus("waiting", readStatuses(written({ name: "Waiting", colour: "red" })))).toEqual({ value: "Waiting", label: "Waiting", colour: "red" });
  });

  it("are added before the last one, moved, renamed and removed", () => {
    const more = putStatus(STATUSES, { value: "Waiting", label: "Waiting", colour: "red" });
    expect(names(more)).toEqual(["todo", "doing", "Waiting", "done"]);
    expect(names(moveStatus(more, "Waiting", "todo"))).toEqual(["Waiting", "todo", "doing", "done"]);
    expect(names(moveStatus(more, "todo", "Waiting"))).toEqual(["doing", "Waiting", "todo", "done"]);
    expect(names(putStatus(more, { value: "Review", label: "Review", colour: "red" }, "Waiting"))).toEqual(["todo", "doing", "Review", "done"]);
    expect(names(dropStatus(more, "waiting"))).toEqual(["todo", "doing", "done"]);
    expect(names(dropStatus(more, "doing"))).toEqual(names(more));
  });

  it("get a colour that is still free", () => {
    expect(freeColour(STATUSES)).toBe("purple");
    expect(freeColour(readStatuses(written({ name: "Waiting", colour: "purple" })))).toBe("yellow");
  });

  it("have a name that no other one has", () => {
    const all = readStatuses(written({ name: "Waiting" }));
    expect(problemWith("waiting", all)).toContain("already");
    expect(problemWith("waiting", all, "Waiting")).toBeNull();
    expect(problemWith("To Do", all)).toContain("already");
    expect(problemWith("  ", all)).toBeTruthy();
    expect(problemWith("In review", all)).toBeNull();
  });

  it("are kept beside the other settings, with those that tasks have already", async () => {
    const notes: Record<string, string> = { ".obsidian/quanta-lists.json": '{"folder":"Jobs"}' };
    const { vault } = vaultOf(notes) as { vault: VaultStore };
    await changeStatuses(vault, ["Blocked"], (was) => putStatus(was, { value: "Review", label: "Review", colour: "pink" }));
    expect(names(statusesOf(vault))).toEqual(["todo", "doing", "Blocked", "Review", "done"]);
    expect(JSON.parse(notes[".obsidian/quanta-lists.json"]).folder).toBe("Jobs");
  });
});

describe("a status of the vault itself", () => {
  const now = new Date(2026, 11, 30, 9, 0);

  it("is a field with its name, in quotes when it has more than one word", () => {
    expect(fieldsIn('%Status:Waiting, %Status:"In review"').map((f) => f.value)).toEqual(["Waiting", "In review"]);
    expect(fieldsIn("%Status:To do").map((f) => f.value)).toEqual(["todo"]);
    expect(writeField("status", "In review")).toBe('%Status:"In review"');
    expect(headOf('!Priority:High, %Status:"In review", ~List:Home', now)?.status).toBe("In review");
  });

  it("is understood in the entry field and suggested there", () => {
    expect(parseQuick("Call Omar %waiting", now, { statuses: ["Waiting"] })).toMatchObject({ title: "Call Omar", status: "Waiting" });
    expect(parseQuick("Costs 5 %waiting", now)).toMatchObject({ title: "Costs 5 %waiting", status: null });
    const text = "Call %re";
    const found = suggest(symbolAt(text, text.length)!, { quick: parseQuick(text, now), lists: [], tags: [], statuses: readStatuses(written({ name: "In review" })), now });
    expect(found).toEqual([{ kind: "status", title: "In review", insert: '%Status:"In review"' }]);
  });

  it("stays in the text of a line, whose box has no place for it", () => {
    const line = convertSymbols("Call Omar %Status:Waiting !high", now)!;
    expect(line).toEqual({ text: "Call Omar %Status:Waiting !Priority:High", list: null, status: null });
    expect(convertSymbols(line.text, now)).toBeNull();
  });

  const start = async () => {
    const notes: Record<string, string> = { "Tasks/Home/Call.md": "%Status:Todo, ~List:Home\n", "Tasks/Home.md": "- [ ] [[Tasks/Home/Call|Call]]\n- [ ] Line\n  - [ ] part\n", "Plan.md": "- [ ] Box\n" };
    const where = vaultOf(notes);
    const keeper = new ListKeeper(where);
    await keeper.run();
    const task = (title: string) => allTasks(where.vault).find((t) => t.title === title)!;
    return { notes, where, keeper, task };
  };

  it("is in the note, and its line shows it as begun", async () => {
    const { notes, where, keeper, task } = await start();
    await setStatus(where, task("Call"), "Waiting");
    await keeper.run();
    await keeper.run();
    expect(notes["Tasks/Home/Call.md"]).toBe("%Status:Waiting, ~List:Home\n");
    expect(notes["Tasks/Home.md"]).toContain("- [/] [[Tasks/Home/Call|Call]]");
    // A tick in the list still finishes it.
    notes["Tasks/Home.md"] = notes["Tasks/Home.md"].replace("[/]", "[x]");
    await keeper.run();
    expect(task("Call").status).toBe("done");
  });

  it("makes a note of a line, but not of a part or a box in another note", async () => {
    const { where, task } = await start();
    await setStatus(where, task("Line"), "Waiting");
    expect(isWhole(task("Line"))).toBe(true);
    expect(task("Line").status).toBe("Waiting");
    await expect(setStatus(where, task("part"), "Waiting")).rejects.toThrow("can only be");
    await expect(setStatus(where, task("Box"), "Waiting")).rejects.toThrow("can only be");
  });

  it("is a column, also when it is only written into a task", async () => {
    const { where, task } = await start();
    await setStatus(where, task("Call"), "Waiting");
    const board = () => columnsOf(allTasks(where.vault).filter(isWhole), "status", []);
    expect(board().map((c) => [c.name, c.items.length])).toEqual([["To do", 0], ["Doing", 0], ["Waiting", 1], ["Done", 0]]);
    await replaceStatus(where, "waiting", "Review");
    expect(task("Call").status).toBe("Review");
    await moveToColumn(where, task("Call"), board()[0]);
    expect(task("Call").status).toBe("todo");
  });
});
