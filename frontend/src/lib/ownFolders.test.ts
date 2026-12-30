import { expect, it } from "vitest";
import { followRename, foldersInUse, hasDot, withDot } from "./ownFolders";
import { vaultOf } from "./tasks/testVault";
import type { VaultStore } from "./vault/VaultStore";

it("puts a dot in front of the name, and takes it away", () => {
  expect(["Tasks", "Work/My lists", ".habits"].map((p) => withDot(p, true))).toEqual([".tasks", "Work/.My lists", ".habits"]);
  expect([".tasks", "Work/.My lists", "Templates"].map((p) => withDot(p, false))).toEqual(["Tasks", "Work/My lists", "Templates"]);
  expect([hasDot(".tasks"), hasDot("Tasks"), hasDot(".a/Tasks")]).toEqual([true, false, false]);
});

it("takes the settings along when a folder is renamed", async () => {
  const notes: Record<string, string> = { ".obsidian/daily-notes.json": '{"template":"Templates/Day","folder":"Days"}', "Tasks/a.md": "", "Templates/Day.md": "" };
  const vault = vaultOf(notes).vault as unknown as VaultStore;
  const now = () => foldersInUse.read((file) => notes[file] ?? "{}");
  await followRename(vault, "Tasks", ".tasks");
  expect(now()).toEqual([".tasks", "Habits", "Templates"]);
  await followRename(vault, "Templates", ".templates");
  expect(now()).toEqual([".tasks", "Habits", ".templates"]);
  expect(JSON.parse(notes[".obsidian/daily-notes.json"])).toEqual({ template: ".templates/Day", folder: "Days" });
  const before = { ...notes };
  await followRename(vault, "Trips", "Travel");
  expect(notes).toEqual(before);
});
