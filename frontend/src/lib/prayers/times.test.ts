import { expect, it } from "vitest";
import { type MethodId, prayerTimes, type Rules } from "./times";

const at = (day: string, lat: number, lng: number, zone: string, method: MethodId, more: Partial<Rules> = {}) => Object.values(prayerTimes(day, { lat, lng, zone, method, hanafi: false, ...more })).join(" ");
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

it("finds the same times as other apps, within a minute", () => {
  // From adhan-js 4, which many apps use.
  const known: [string, string][] = [
    [at("2026-12-30", 30.05, 31.25, "Africa/Cairo", "egypt"), "05:18 11:58 14:46 17:05 18:28"],
    [at("2027-06-21", 30.05, 31.25, "Africa/Cairo", "egypt"), "04:08 12:58 16:32 19:59 21:33"],
    [at("2027-04-10", 24.87, 67.05, "Asia/Karachi", "karachi", { hanafi: true }), "04:57 12:34 17:04 18:52 20:10"],
    [at("2027-05-01", 21.42, 39.83, "Asia/Riyadh", "makkah"), "04:29 12:18 15:39 18:46 20:16"],
    [at("2027-06-21", 51.51, -0.13, "Europe/London", "mwl"), "03:40 13:03 17:25 21:22 22:25"],
    [at("2027-09-01", -6.17, 106.8, "Asia/Jakarta", "singapore"), "04:36 11:54 15:12 17:53 19:03"],
  ];
  for (const [mine, theirs] of known) {
    const wanted = theirs.split(" ");
    mine.split(" ").forEach((time, i) => expect(Math.abs(minutes(time) - minutes(wanted[i])), `${mine} for ${theirs}`).toBeLessThanOrEqual(1));
  }
});

it("has Isha half an hour later in Mecca in Ramadan", () => {
  const gap = (day: string) => {
    const [, , , maghrib, isha] = at(day, 21.42, 39.83, "Asia/Riyadh", "makkah").split(" ").map(minutes);
    return isha - maghrib;
  };
  expect([gap("2027-02-20"), gap("2027-04-20")]).toEqual([120, 90]);
});

it("stays in order in every place and season, also where the sun does not set", () => {
  for (const [lat, zone] of [[69.65, "Europe/Oslo"], [78.2, "Arctic/Longyearbyen"], [59.91, "Europe/Oslo"], [0, "UTC"], [-54.8, "America/Argentina/Ushuaia"]] as const)
    for (const day of ["2027-01-01", "2027-03-28", "2027-06-21", "2027-10-31", "2027-12-21"])
      for (const method of ["mwl", "tehran", "makkah"] as const) {
        const times = at(day, lat, zone === "UTC" ? 0 : zone.startsWith("America") ? -68.3 : 18, zone, method).split(" ");
        expect(times.join(" "), `${lat} ${day}`).toMatch(/^(\d\d:\d\d ?){5}$/);
        expect([...times].sort()).toEqual(times);
      }
});

it("adds the minutes of the mosque", () => {
  const place = [30.05, 31.25, "Africa/Cairo", "egypt"] as const;
  const [plain, own] = [at("2026-12-30", ...place), at("2026-12-30", ...place, { adjust: { fajr: 20, isha: -5 } })].map((t) => t.split(" ").map(minutes));
  expect(own.map((t, i) => t - plain[i])).toEqual([20, 0, 0, 0, -5]);
});
