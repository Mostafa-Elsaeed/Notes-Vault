// The times of the five daily prayers, from the place of the sun. The angles below the horizon for Fajr and Isha, and what is added,
// are those of the authorities that publish timetables. Nothing is asked from the internet.

export const PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"] as const;
export type Prayer = (typeof PRAYERS)[number];

interface Method {
  name: string;
  /** How far the sun is below the horizon. */
  fajr: number;
  isha: number;
  /** Instead of the angle: so long after Maghrib, in minutes. */
  ishaAfter?: number;
  /** Maghrib is not at sunset, but when the sun is so far below the horizon. */
  maghrib?: number;
  /** Minutes that the authority adds. */
  add?: Partial<Record<Prayer, number>>;
}

const NOON = { dhuhr: 1 };
export const METHODS = {
  mwl: { name: "Muslim World League", fajr: 18, isha: 17, add: NOON },
  egypt: { name: "Egyptian General Authority of Survey", fajr: 19.5, isha: 17.5, add: NOON },
  makkah: { name: "Umm al-Qura University, Mecca", fajr: 18.5, isha: 0, ishaAfter: 90 },
  karachi: { name: "University of Islamic Sciences, Karachi", fajr: 18, isha: 18, add: NOON },
  dubai: { name: "United Arab Emirates", fajr: 18.2, isha: 18.2, add: { dhuhr: 3, asr: 3, maghrib: 3 } },
  qatar: { name: "Qatar", fajr: 18, isha: 0, ishaAfter: 90 },
  kuwait: { name: "Kuwait", fajr: 18, isha: 17.5 },
  jordan: { name: "Jordan", fajr: 18, isha: 18, add: { dhuhr: 1, maghrib: 5 } },
  turkey: { name: "Turkey (Diyanet)", fajr: 18, isha: 17, add: { dhuhr: 5, asr: 4, maghrib: 7 } },
  tehran: { name: "University of Tehran", fajr: 17.7, isha: 14, maghrib: 4.5 },
  morocco: { name: "Morocco", fajr: 19, isha: 17, add: { dhuhr: 5, maghrib: 5 } },
  algeria: { name: "Algeria", fajr: 18, isha: 17, add: { dhuhr: 1, maghrib: 3 } },
  tunisia: { name: "Tunisia", fajr: 18, isha: 18, add: NOON },
  singapore: { name: "Singapore, Malaysia, Indonesia", fajr: 20, isha: 18, add: NOON },
  russia: { name: "Muslims of Russia", fajr: 16, isha: 15, add: NOON },
  france: { name: "Muslims of France (12°)", fajr: 12, isha: 12, add: NOON },
  america: { name: "Islamic Society of North America (15°)", fajr: 15, isha: 15, add: NOON },
} satisfies Record<string, Method>;
export type MethodId = keyof typeof METHODS;

export interface Rules {
  lat: number;
  lng: number;
  /** "Africa/Cairo" */
  zone: string;
  method: MethodId;
  /** Asr begins later for Hanafis: when a shadow is twice as long as what casts it. */
  hanafi: boolean;
  /** Minutes that the user adds, to be the same as their mosque. */
  adjust?: Partial<Record<Prayer, number>>;
}

const rad = Math.PI / 180;
const HOUR = 60 * 60 * 1000;
/** With the size of the sun, and the light that the air bends. */
const HORIZON = -0.833;
/** Further from the equator, the night in summer is too short for the usual angles. */
const FAR = 48;

/** Where the sun is over the earth, and how much a sundial is ahead, in hours. After the Astronomical Almanac. */
function sunAt(ms: number) {
  const d = ms / (24 * HOUR) - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const right = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / rad / 15;
  const ahead = q / 15 - right;
  return { declination: Math.asin(Math.sin(e) * Math.sin(l)), ahead: ahead - 24 * Math.round(ahead / 24) };
}

/** When the sun is at a height, before or after noon. NaN when it never is on that day. */
function whenAt(midday: number, lat: number, lng: number, height: number | ((declination: number) => number), side: -1 | 0 | 1): number {
  let at = midday - (lng / 15) * HOUR;
  // The sun moves on until then, so it is worked out again for the time that was found.
  for (let i = 0; i < 4; i++) {
    const { declination, ahead } = sunAt(at);
    const h = (typeof height === "number" ? height : height(declination)) * rad;
    const hours = side && Math.acos((Math.sin(h) - Math.sin(lat * rad) * Math.sin(declination)) / (Math.cos(lat * rad) * Math.cos(declination))) / rad / 15;
    at = midday + (side * hours - lng / 15 - ahead) * HOUR;
  }
  return at;
}

const isRamadan = (day: Date) => new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric", timeZone: "UTC" }).format(day).startsWith("9");

/** @param day "2027-01-05" @returns "05:13" for each prayer, on the clocks of the place. */
export function prayerTimes(day: string, rules: Rules): Record<Prayer, string> {
  const midday = Date.parse(`${day}T12:00:00Z`);
  const { lng, method: id, hanafi, adjust } = rules;
  const method: Method = METHODS[id];
  const at = (lat: number, height: Parameters<typeof whenAt>[3], side: -1 | 0 | 1) => whenAt(midday, lat, lng, height, side);
  // Where the sun does not rise or set, the times of a place further south are taken, or further north.
  const lat = Number.isNaN(at(rules.lat, HORIZON, 1)) ? Math.sign(rules.lat) * FAR : rules.lat;
  const [sunrise, sunset] = [at(lat, HORIZON, -1), at(lat, HORIZON, 1)];
  // Fajr and Isha are never further from the day than a part of the night: a half, or a seventh far from the equator.
  const most = (24 * HOUR - (sunset - sunrise)) / (Math.abs(lat) > FAR ? 7 : 2);
  const fajr = at(lat, -method.fajr, -1);
  const isha = at(lat, -method.isha, 1);
  const after = method.ishaAfter && (id === "makkah" && isRamadan(new Date(midday)) ? 120 : method.ishaAfter);
  const found: Record<Prayer, number> = {
    fajr: Math.max(Number.isNaN(fajr) ? -Infinity : fajr, sunrise - most),
    dhuhr: at(lat, 0, 0),
    asr: at(lat, (declination) => Math.atan(1 / ((hanafi ? 2 : 1) + Math.tan(Math.abs(lat * rad - declination)))) / rad, 1),
    maghrib: method.maghrib ? at(lat, -method.maghrib, 1) : sunset,
    isha: after ? sunset + after * (HOUR / 60) : Math.min(Number.isNaN(isha) ? Infinity : isha, sunset + most),
  };
  if (Number.isNaN(found.maghrib)) found.maghrib = sunset;
  const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: rules.zone });
  let last = "";
  return Object.fromEntries(
    PRAYERS.map((prayer) => {
      const minutes = Math.round(found[prayer] / (HOUR / 60)) + (method.add?.[prayer] ?? 0) + (adjust?.[prayer] ?? 0);
      const time = clock.format(minutes * (HOUR / 60));
      // In the far north, the evening can go on after midnight. It still belongs to this day.
      last = time < last ? "23:59" : time;
      return [prayer, last];
    }),
  ) as Record<Prayer, string>;
}
