import { beforeEach, expect, it } from "vitest";
import { taskItems } from "@/lib/tasks/items";
import { USUAL_CHOICES } from "@/lib/tasks/reminderChoices";
import { remindersOf } from "@/lib/tasks/reminders";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { vaultOf } from "@/lib/tasks/testVault";
import { setHabitDay, type Where, wholeNotes } from "@/lib/tasks/vault";
import { addPrayers, changePrayers, keepPrayerTimes, type PrayerChoices, readPrayers, timeOnDays } from "./habits";
import { earlyPrayers } from "./reminders";
import { placeOfZone, readCountries, usualFor } from "./places";

const now = new Date(2026, 11, 30, 10);
const cairo: PrayerChoices = { on: true, country: "EG", city: "Cairo", lat: 30.05, lng: 31.25, zone: "Africa/Cairo", method: "egypt", hanafi: false, adjust: {}, early: 10 };
let notes: Record<string, string>;
let where: Where;
beforeEach(async () => {
  notes = {};
  where = vaultOf(notes) as unknown as Where;
  await changePrayers(where.vault, cairo);
  expect(await addPrayers(where, cairo, now)).toBe(5);
});

it("adds the five prayers as daily habits, with their times", () => {
  expect(Object.keys(notes).filter((p) => p.startsWith("Habits/Prayers/")).sort()).toEqual(["Asr", "Dhuhr", "Fajr", "Isha", "Maghrib"].map((n) => `Habits/Prayers/${n}.md`));
  expect(notes["Habits/Prayers/Fajr.md"]).toBe("---\nprayer: fajr\n---\n@Date:30/12/2026, @Time:5:18am, @Repeat:every day, ~List:Prayers\n");
  expect(taskItems(where.vault, null, true, true).habits).toHaveLength(5);
});

it("does not add one twice, also when it has another name", async () => {
  notes["Habits/Prayers/الفجر.md"] = notes["Habits/Prayers/Fajr.md"];
  delete notes["Habits/Prayers/Fajr.md"];
  expect(await addPrayers(where, cairo, now)).toBe(0);
});

it("takes the habits that the user had already, with their days", async () => {
  for (const path of Object.keys(notes)) if (path.startsWith("Habits/")) delete notes[path];
  notes["Habits/Inbox/الفجر.md"] = "---\ndone: [2026-12-29]\n---\n@Date:30/12/2026, @Time:5:00am, @Repeat:every day, ~List:Inbox\n";
  notes["Habits/Inbox/Isha.md"] = "@Date:30/12/2026, @Repeat:every day, ~List:Inbox\n";
  expect(await addPrayers(where, cairo, now)).toBe(3);
  expect(notes["Habits/Inbox/الفجر.md"]).toMatch(/done: \[2026-12-29\][\s\S]*prayer: fajr[\s\S]*@Time:5:18am/);
  expect(notes["Habits/Inbox/Isha.md"]).toMatch(/prayer: isha[\s\S]*@Time:6:28pm/);
  expect(notes["Habits/Prayers/Fajr.md"]).toBeUndefined();
});

it("writes the time of the next day, and nothing when it is right", async () => {
  const before = { ...notes };
  await keepPrayerTimes(where, now);
  expect(notes).toEqual(before);
  await keepPrayerTimes(where, new Date(2027, 5, 21, 10));
  expect(notes["Habits/Prayers/Fajr.md"]).toContain("@Time:4:08am");
});

it("keeps which prayer it is when it is ticked", async () => {
  const fajr = wholeNotes(where.vault).find((i) => i.title === "Fajr")!;
  await setHabitDay(where, fajr, "2026-12-30", true, now);
  expect(notes["Habits/Prayers/Fajr.md"]).toMatch(/^---\ndone: \[2026-12-30\]\nprayer: fajr\n---\n@Date:31\/12\/2026/);
});

it("reminds on each of the next days at the time of that day, also of Fajr in the night", () => {
  const { all } = taskItems(where.vault, null, true, true);
  const clock = (at: number) => new Date(at).toTimeString().slice(0, 5);
  const fajr = remindersOf(all, now, undefined, [], timeOnDays(where.vault)).filter((r) => r.title === "Fajr").map((r) => clock(r.at));
  expect(fajr.length).toBeGreaterThan(12);
  expect(new Set(fajr).size).toBeGreaterThan(2);
  expect(fajr.every((time) => time >= "05:17" && time <= "05:22")).toBe(true);
});

it("reminds before each prayer, too, also in the night, unless it has a reminder of its own", async () => {
  const early = () => {
    const { all } = taskItems(where.vault, null, true, true);
    const today = earlyPrayers(where.vault, all, now, USUAL_CHOICES).filter((r) => r.at < new Date(2026, 11, 31, 10).getTime() && r.at > now.getTime());
    return today.map((r) => `${r.title} ${new Date(r.at).toTimeString().slice(0, 5)}`);
  };
  expect(early()).toEqual(["Dhuhr in 10 minutes 11:48", "Asr in 10 minutes 14:36", "Maghrib in 10 minutes 16:55", "Isha in 10 minutes 18:18", "Fajr in 10 minutes 05:08"]);
  await changePrayers(where.vault, { ...cairo, early: 60 });
  expect(early()[0]).toBe("Dhuhr in 1 hour 10:58");
  notes["Habits/Prayers/Dhuhr.md"] = notes["Habits/Prayers/Dhuhr.md"].replace("@Repeat", "^Reminder:5m, @Repeat");
  expect(early()[0]).toMatch(/^Asr/);
  for (const off of [{ early: 0 }, { on: false }]) {
    await changePrayers(where.vault, { ...cairo, ...off });
    expect(early()).toEqual([]);
  }
});

it("takes 10 minutes when nothing was chosen, or something that cannot be", () => {
  const early = (value: unknown) => readPrayers(JSON.stringify({ prayers: { ...cairo, early: value } }))?.early;
  expect([undefined, 0, 25, -5, 900, "x"].map(early)).toEqual([10, 0, 25, 10, 10, 10]);
});

it("leaves the times alone when it is off, and takes no broken settings", async () => {
  await changePrayers(where.vault, { ...cairo, on: false });
  const before = { ...notes };
  await keepPrayerTimes(where, new Date(2027, 5, 21, 10));
  expect(notes).toEqual(before);
  const read = (prayers: object) => readPrayers(JSON.stringify({ prayers }));
  expect(read({ ...cairo, adjust: { fajr: 3, isha: 900 } })).toMatchObject({ on: true, adjust: { fajr: 3 } });
  for (const wrong of [{ zone: "Nowhere/City" }, { lat: 400 }, { method: "constructor" }, { lng: "x" }]) expect(read({ ...cairo, ...wrong })).toBeNull();
  expect(notes[TASK_SETTINGS]).toContain("prayers");
});

it("knows the countries, and guesses from the clock", () => {
  const countries = readCountries();
  expect(countries.length).toBeGreaterThan(230);
  for (const { name, cities } of countries) for (const city of cities) expect(readPrayers(JSON.stringify({ prayers: { ...cairo, ...city } })), `${name} ${city.name}`).not.toBeNull();
  expect(placeOfZone(countries, "Africa/Cairo")).toMatchObject({ country: { code: "EG", name: "Egypt" }, city: { name: "Cairo" } });
  expect(placeOfZone(countries, "Asia/Calcutta").country.name).toBe("India");
  expect(placeOfZone(countries, "Etc/UTC").city.name).toBe("Mecca");
  expect([usualFor("PK"), usualFor("EG"), usualFor("BR")]).toEqual([{ method: "karachi", hanafi: true }, { method: "egypt", hanafi: false }, { method: "mwl", hanafi: false }]);
});
