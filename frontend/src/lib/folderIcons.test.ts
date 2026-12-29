import { expect, it } from "vitest";
import { FOLDER_ICONS, iconAt, moveIcons, parseIcons, saveIcon } from "./folderIcons";
import { vaultOf } from "./tasks/testVault";

it("keeps, changes and takes away the icon of a folder", async () => {
  const files: Record<string, string> = {};
  const { vault } = vaultOf(files);
  await saveIcon(vault, "Work", "briefcase");
  await saveIcon(vault, "Work/Trips", "plane");
  await saveIcon(vault, "work", "star");
  const icons = parseIcons(files[FOLDER_ICONS]);
  expect([iconAt(icons, "WORK"), iconAt(icons, "Work/Trips"), iconAt(icons, "constructor")]).toEqual(["star", "plane", undefined]);
  await saveIcon(vault, "Work", null);
  expect(parseIcons(files[FOLDER_ICONS])).toEqual({ "work/trips": "plane" });
});

it("moves icons along with their folder", async () => {
  const files = { [FOLDER_ICONS]: '{"work":"star","work/trips":"plane","workshop":"wrench","job/old":"x"}' };
  const { vault } = vaultOf(files);
  await moveIcons(vault, "Work", "Job");
  expect(parseIcons(files[FOLDER_ICONS])).toEqual({ job: "star", "job/trips": "plane", workshop: "wrench" });
  const before = files[FOLDER_ICONS];
  await moveIcons(vault, "Other", "Job");
  expect(files[FOLDER_ICONS]).toBe(before);
});

it("reads a broken file as no icons", () => {
  for (const text of ["", "{", "[]", "null", '{"a":1}']) expect(parseIcons(text), text).toEqual({});
});
