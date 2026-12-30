import { expect, it } from "vitest";
import { ListKeeper } from "./keeper";
import { habitList, listLabel } from "./lists";
import { headOf } from "./note";
import { vaultOf } from "./testVault";
import { addAsNote, allTasks, changeTask, moveToList, placeOf, setHabitDay } from "./vault";

const habit = { body: "Run", due: "2026-12-30", time: null, priority: null, remind: null, repeat: "1d", finished: null };
const now = new Date(2026, 11, 30, 9, 0);

it("a habit says no status in its note, and a task does", async () => {
  const notes: Record<string, string> = {};
  const where = vaultOf(notes);
  await addAsNote(where, habitList("Inbox"), habit);
  await addAsNote(where, "Inbox", { ...habit, body: "Pay" });
  expect(notes["Habits/Inbox/Run.md"]).toBe("@Date:30/12/2026, @Repeat:1d, ~List:Inbox\n");
  expect(notes["Tasks/Inbox/Pay.md"]).toBe("%Status:Todo, @Date:30/12/2026, @Repeat:1d, ~List:Inbox\n");
  expect(headOf(notes["Habits/Inbox/Run.md"], now)?.status).toBe("todo");
});

it("one from before loses it with its next change", async () => {
  const notes: Record<string, string> = { "Habits/Inbox/Run.md": "%Status:Todo, @Date:30/12/2026, @Repeat:1d, ~List:Inbox\n" };
  const where = vaultOf(notes);
  const run = () => allTasks(where.vault).find((t) => t.title === "Run")!;
  await setHabitDay(where, run(), "2026-12-30", true, now);
  expect(notes["Habits/Inbox/Run.md"]).toContain("---\n@Date:31/12/2026, @Repeat:1d, ~List:Inbox\n");
  await changeTask(where, run(), (t) => ({ ...t, priority: "high" }));
  expect(notes["Habits/Inbox/Run.md"]).toContain("\n!Priority:High, @Date:31/12/2026");
});

it("a habit is added to a routine", async () => {
  const notes: Record<string, string> = { "Habits/Inbox/Run.md": "@Date:30/12/2026, @Repeat:1d, ~List:Inbox\n", "Habits/Gym days.md": "" };
  const where = vaultOf(notes);
  const run = () => allTasks(where.vault).find((t) => t.title === "Run")!;
  expect(placeOf(run())).toBe("No routine");
  await moveToList(where, run(), habitList("Gym days"));
  await new ListKeeper(where).run();
  expect(notes["Habits/Gym days/Run.md"]).toBe('@Date:30/12/2026, @Repeat:1d, ~List:"Gym days"\n');
  expect(notes["Habits/Gym days.md"]).toBe("- [ ] [[Habits/Gym days/Run|Run]]\n");
  expect(listLabel(run().list!)).toBe("Gym days");
});
