import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TaskDraft } from "./draft";
import { vaultOf } from "./testVault";
import { allTasks, type TaskItem } from "./vault";

beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 29, 12) }));
afterEach(() => void vi.useRealTimers());

function open(notes: Record<string, string>, title: string) {
  const where = vaultOf(notes);
  const problems: string[] = [];
  const moved: (TaskItem | null)[] = [];
  const item = allTasks(where.vault).find((i) => i.title === title)!;
  return { draft: new TaskDraft(where, item, (e) => problems.push(e.message), (i) => moved.push(i)), problems, moved };
}

it("writes a choice at once, and what is typed after a moment", async () => {
  const notes = { "Tasks/Work.md": "- [ ] a\n- [ ] b\n" };
  const { draft } = open(notes, "b");
  draft.change({ task: { priority: "high" } }, "now");
  await vi.advanceTimersByTimeAsync(0);
  expect(notes["Tasks/Work.md"]).toBe("- [ ] a\n- [ ] b !Priority:High\n");
  draft.change({ task: { due: "2026-12-30" } }, "later");
  await vi.advanceTimersByTimeAsync(100);
  expect(notes["Tasks/Work.md"]).not.toContain("@Date");
  await vi.advanceTimersByTimeAsync(1000);
  expect(notes["Tasks/Work.md"]).toBe("- [ ] a\n- [ ] b !Priority:High, @Date:30/12/2026\n");
  expect(draft.getEdits()).toEqual({});
});

it("waits for a whole year and for a text", async () => {
  const notes = { "Tasks/Work.md": "- [ ] b\n" };
  const { draft } = open(notes, "b");
  draft.change({ task: { due: "0002-12-30" } }, "later");
  await draft.save();
  draft.change({ task: { due: "2027-12-30", body: "  " } }, "left");
  await draft.save();
  expect(notes["Tasks/Work.md"]).toBe("- [ ] b\n");
  draft.change({ task: { body: "c" } }, "left");
  await draft.save();
  expect(notes["Tasks/Work.md"]).toBe("- [ ] c @Date:30/12/2027\n");
});

it("finds the task again when lines were put above it", async () => {
  const notes = { "Tasks/Work.md": "- [ ] a\n- [ ] b\n" };
  const { draft } = open(notes, "b");
  notes["Tasks/Work.md"] = "- [ ] new\n- [ ] a\n- [ ] b\n";
  draft.change({ status: "done" }, "now");
  await vi.advanceTimersByTimeAsync(0);
  expect(notes["Tasks/Work.md"]).toBe("- [ ] new\n- [ ] a\n- [x] b @Done:29/12/2026\n");
});

it("follows the note of a task to its new name and list, and writes the details there", async () => {
  const notes: Record<string, string> = { "Tasks/Pay.md": "To do, high priority\n\nold\n" };
  const { draft, moved, problems } = open(notes, "Pay");
  draft.change({ task: { body: "Pay rent" } }, "left");
  draft.setDetails("new");
  await draft.save();
  await draft.moveTo("Home");
  draft.setDetails("newer");
  await draft.save();
  expect(problems).toEqual([]);
  expect(notes).toEqual({ "Tasks/Home/Pay rent.md": "To do, high priority\n\nnewer\n", "Tasks/Home.md": "- [ ] [[Tasks/Home/Pay rent|Pay rent]]\n", "Tasks/Inbox.md": "" });
  expect(moved.at(-1)?.path).toBe("Tasks/Home/Pay rent.md");
});

it("keeps what was typed when it cannot be written", async () => {
  const notes: Record<string, string> = { "Tasks/Work.md": "- [ ] b\n" };
  const { draft, problems } = open(notes, "b");
  notes["Tasks/Work.md"] = "";
  draft.change({ task: { priority: "low" } }, "now");
  await vi.advanceTimersByTimeAsync(0);
  expect(problems).toHaveLength(1);
  expect(draft.getEdits()).toEqual({ task: { priority: "low" } });
});

it("shows the boxes at the end as parts, and keeps them when the text changes", async () => {
  const notes: Record<string, string> = { "Tasks/Pay.md": "To do\n\nBank\n\n- [ ] ask\n" };
  const { draft } = open(notes, "Pay");
  expect(draft.details()).toBe("Bank");
  draft.startDetails();
  draft.setDetails("Bank\n- [ ] typed");
  await draft.save();
  // Ticked while the text is being written.
  notes["Tasks/Pay.md"] = notes["Tasks/Pay.md"].replace("- [ ] ask", "- [x] ask");
  draft.setDetails("Bank\n- [ ] typed on");
  draft.endDetails();
  await draft.addPart("send");
  expect(notes["Tasks/Pay.md"]).toBe("To do\n\nBank\n- [ ] typed on\n\n- [x] ask\n- [ ] send\n");
});

it("puts a part below a line", async () => {
  const notes = { "Tasks/Work.md": "- [ ] a\n  - [ ] one\n- [ ] b\n" };
  const { draft } = open(notes, "a");
  await draft.addPart("two");
  expect(notes["Tasks/Work.md"]).toBe("- [ ] a\n  - [ ] one\n  - [ ] two\n- [ ] b\n");
});
