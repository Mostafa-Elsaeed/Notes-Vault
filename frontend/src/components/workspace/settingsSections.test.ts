import { readdirSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { turnOwn } from "@/lib/features";
import { findSettings, SETTINGS } from "./settingsIndex";
import { sectionGroups, sectionsOf } from "./settingsSections";

const featuresIn = (...states: Parameters<typeof sectionGroups>) => sectionGroups(...states).find((g) => g.title === "Features")!.items.map((s) => s.id);

it("has tasks, habits and the other features together", () => {
  expect(featuresIn()).toEqual(expect.arrayContaining(["tasks", "habits", "calendars", "reminders", "ai"]));
  expect(new Set(sectionsOf().map((s) => s.id)).size).toBe(sectionsOf().length);
});

it("leaves out what is turned off, but not where it is turned on again", () => {
  expect(featuresIn({ reminders: false })).toContain("reminders");
  expect(featuresIn({ reminders: false, missed: false })).not.toContain("reminders");
  expect(featuresIn({ calendars: false })).toContain("calendars");
  expect(featuresIn({ calendars: false, calendar: false })).not.toContain("calendars");
  expect(featuresIn({ habits: false })).not.toContain("habits");
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  turnOwn("github", false);
  expect(featuresIn()).toContain("github");
  turnOwn("github", true);
  vi.unstubAllGlobals();
});

it("finds a setting by its name, its page and other words for it", () => {
  const find = (text: string) => findSettings(text, sectionsOf()).map((f) => f.name ?? f.section.label);
  expect(find("read line")[0]).toBe("Readable line length");
  expect(find("dark")).toContain("Base color scheme");
  expect(find("github")[0]).toBe("GitHub sync");
  expect(find("  ")).toEqual([]);
  expect(find("nothing like this")).toEqual([]);
  expect(findSettings("sign-ups", sectionsOf())).toEqual([]);
});

it("knows every setting that has a fixed name", () => {
  const known = new Set(Object.values(SETTINGS).flatMap((all) => Object.keys(all!)));
  const folder = "src/components/workspace";
  // These come up only in the middle of something else.
  const others = ["Sharing.tsx", "VaultBackup.tsx", "PeerSettings.tsx", "AdminSettings.tsx"];
  const names = readdirSync(folder)
    .filter((file) => file.endsWith(".tsx") && !others.includes(file))
    .flatMap((file) => [...readFileSync(`${folder}/${file}`, "utf8").matchAll(/<Setting name="([^"]+)"/g)].map((m) => m[1]));
  expect(names.filter((name) => !known.has(name) && !["Address", "Name and colour"].includes(name))).toEqual([]);
});
