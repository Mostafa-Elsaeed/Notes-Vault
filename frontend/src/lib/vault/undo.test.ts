import { expect, it } from "vitest";
import { vaultOf } from "@/lib/tasks/testVault";
import { deleteWithUndo, withUndo } from "./undo";

/** A vault in memory that also tells of new names. */
function setUp(notes: Record<string, string>) {
  const { vault: plain, saves } = vaultOf(notes) as unknown as { vault: Record<string, unknown> & { rename: (from: string, to: string) => Promise<void> }; saves: unknown };
  const listeners = new Set<(entry: { path: string }, from: string) => void>();
  const vault = {
    ...plain,
    on: (_: string, fn: (entry: { path: string }, from: string) => void) => (listeners.add(fn), fn),
    offref: (fn: (entry: { path: string }, from: string) => void) => listeners.delete(fn),
    read: async (path: string) => notes[path],
  };
  const renameTo = async (from: string, to: string) => {
    await plain.rename(from, to);
    for (const fn of listeners) fn({ path: to }, from);
    return true;
  };
  return { vault, saves, renameTo } as never as Parameters<typeof withUndo>[0];
}
const START = { "Tasks/Home/Bins.md": "todo", "Tasks/Home.md": "- [ ] Bins", "Other.md": "x" };

it("brings back texts, and leaves what was changed since", async () => {
  const notes: Record<string, string> = { ...START };
  const where = setUp(notes);
  const undo = await withUndo(where, "Tasks/Home/Bins.md", async () => {
    notes["Tasks/Home/Bins.md"] = "done";
    notes["Tasks/Home.md"] = "- [x] Bins";
  });
  notes["Other.md"] = "y";
  notes["Tasks/Home.md"] += "\n- [ ] Milk";
  await undo!();
  expect(notes).toEqual({ "Tasks/Home/Bins.md": "todo", "Tasks/Home.md": "- [x] Bins\n- [ ] Milk", "Other.md": "y" });
});

it("moves a note back, with its text and without the files that were made for it", async () => {
  const notes: Record<string, string> = { ...START };
  const where = setUp(notes);
  const undo = await withUndo(where, "Tasks/Home/Bins.md", async () => {
    await where.renameTo("Tasks/Home/Bins.md", "Tasks/Work/Bins.md");
    notes["Tasks/Work/Bins.md"] = "todo in Work";
    notes["Tasks/Work.md"] = "- [ ] Bins";
  });
  await undo!();
  expect(notes).toEqual(START);
});

it("brings back what was deleted", async () => {
  const notes: Record<string, string> = { ...START };
  const where = setUp(notes);
  const undo = await withUndo(where, "Tasks/Home/Bins.md", async () => void delete notes["Tasks/Home/Bins.md"]);
  await undo!();
  expect(notes).toEqual(START);
});

it("does not overwrite what was written since, and has nothing to do when nothing changed", async () => {
  const notes: Record<string, string> = { ...START };
  const where = setUp(notes);
  const undo = await withUndo(where, "Other.md", async () => void (notes["Other.md"] = "y"));
  notes["Other.md"] = "z";
  await expect(undo!()).rejects.toThrow(/changed in the meantime/);
  expect(notes["Other.md"]).toBe("z");
  expect(await withUndo(where, "Other.md", async () => {})).toBeNull();
});

it("brings back a file, unless there is a new one", async () => {
  const notes: Record<string, string> = { ...START };
  const where = setUp(notes);
  const remove = async () => delete notes["Other.md"];
  const undo = await deleteWithUndo(where, "Other.md", remove);
  await undo!();
  expect(notes).toEqual(START);
  const again = await deleteWithUndo(where, "Other.md", remove);
  notes["Other.md"] = "new";
  await expect(again!()).rejects.toThrow(/another file/);
  expect(await deleteWithUndo(where, "Other.md", async () => false)).toBeNull();
});
