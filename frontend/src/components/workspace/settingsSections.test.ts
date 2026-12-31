import { expect, it } from "vitest";
import { sectionGroups, sectionsOf } from "./settingsSections";

const featuresIn = (...states: Parameters<typeof sectionGroups>) => sectionGroups(...states).find((g) => g.title === "Features")!.items.map((s) => s.id);

it("has tasks, habits and the other features together", () => {
  expect(featuresIn()).toEqual(expect.arrayContaining(["tasks", "habits", "calendars", "reminders", "ai"]));
  expect(new Set(sectionsOf().map((s) => s.id)).size).toBe(sectionsOf().length);
});

it("leaves out what is turned off, but not where it is turned on again", () => {
  expect(featuresIn({ reminders: false })).not.toContain("reminders");
  expect(featuresIn({ calendar: false, calendars: false })).toContain("calendars");
  expect(featuresIn({ calendars: false }, { calendar: false })).not.toContain("calendars");
  expect(featuresIn({ habits: false })).toContain("habits");
  expect(featuresIn({}, { habits: false })).not.toContain("habits");
});
