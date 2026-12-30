// Questions about days and units that the command prompt answers: "days until 31 Mar", "monday in 3 weeks", "10 ft in m".

import { addDays, addMonths, dateOf, isoDay } from "@/lib/days";
import { parseQuick } from "@/lib/tasks/quick";

export interface Answer {
  /** What Enter copies. */
  text: string;
  note: string;
}

// ---------- units ----------

/** What one of them is in the first of its kind. */
const UNITS: Record<string, Record<string, number>> = {
  length: { m: 1, mm: 0.001, cm: 0.01, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, nmi: 1852 },
  weight: { kg: 1, mg: 1e-6, g: 0.001, t: 1000, oz: 0.028349523125, lb: 0.45359237, st: 6.35029318 },
  volume: { l: 1, ml: 0.001, cl: 0.01, dl: 0.1, tsp: 0.00492892159375, tbsp: 0.01478676478125, "fl oz": 0.0295735295625, cup: 0.2365882365, pt: 0.473176473, qt: 0.946352946, gal: 3.785411784 },
  area: { m2: 1, cm2: 1e-4, km2: 1e6, ha: 1e4, ft2: 0.09290304, acre: 4046.8564224 },
  time: { s: 1, ms: 0.001, min: 60, h: 3600, day: 86400, week: 604800 },
  speed: { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, kn: 1852 / 3600 },
  data: { B: 1, kB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 },
  temperature: { "°C": 1, "°F": 1, K: 1 },
};
const ALSO: Record<string, string> = {
  meter: "m", metre: "m", millimeter: "mm", millimetre: "mm", centimeter: "cm", centimetre: "cm", kilometer: "km", kilometre: "km", inch: "in", inches: "in", '"': "in", foot: "ft", feet: "ft", "'": "ft", yard: "yd", mile: "mi", "nautical mile": "nmi",
  kilo: "kg", kilogram: "kg", gram: "g", milligram: "mg", tonne: "t", ton: "t", ounce: "oz", pound: "lb", stone: "st",
  liter: "l", litre: "l", milliliter: "ml", millilitre: "ml", teaspoon: "tsp", tablespoon: "tbsp", "fluid ounce": "fl oz", pint: "pt", quart: "qt", gallon: "gal",
  "m²": "m2", "cm²": "cm2", "km²": "km2", "ft²": "ft2", sqm: "m2", sqft: "ft2", hectare: "ha",
  sec: "s", second: "s", minute: "min", hr: "h", hour: "h", d: "day", millisecond: "ms",
  kmh: "km/h", kph: "km/h", knot: "kn", byte: "B", kilobyte: "kB", megabyte: "MB", gigabyte: "GB", terabyte: "TB",
  c: "°C", celsius: "°C", "°c": "°C", f: "°F", fahrenheit: "°F", "°f": "°F", k: "K", kelvin: "K",
};
const NAMES = new Map(Object.entries(UNITS).flatMap(([kind, units]) => Object.keys(units).map((unit) => [unit.toLowerCase(), { kind, unit }] as const)));

function unitOf(text: string) {
  const name = text.trim().toLowerCase().replace(/\.$/, "");
  for (const n of [name, name.replace(/s$/, "")]) {
    const found = NAMES.get(n) ?? (Object.hasOwn(ALSO, n) ? NAMES.get(ALSO[n].toLowerCase()) : undefined);
    if (found) return found;
  }
  return null;
}

const CELSIUS: Record<string, { from: (n: number) => number; to: (n: number) => number }> = {
  "°C": { from: (n) => n, to: (n) => n },
  "°F": { from: (n) => ((n - 32) * 5) / 9, to: (n) => (n * 9) / 5 + 32 },
  K: { from: (n) => n - 273.15, to: (n) => n + 273.15 },
};
/** Without the noise at the end of 0.1 + 0.2, and with more digits for small numbers. */
const shortNumber = (n: number) => String(Number(n.toPrecision(Math.abs(n) >= 1000 ? 8 : 6)));

function converted(text: string): Answer | null {
  const m = /^(-?\d+(?:[.,]\d+)?)\s*(.+?)\s+(?:in|to|as)\s+(.+)$/i.exec(text);
  const [from, to] = m ? [unitOf(m[2]), unitOf(m[3])] : [];
  if (!m || !from || !to || from.kind !== to.kind || from.unit === to.unit) return null;
  const n = Number(m[1].replace(",", "."));
  const units = UNITS[from.kind];
  const result = from.kind === "temperature" ? CELSIUS[to.unit].to(CELSIUS[from.unit].from(n)) : (n * units[from.unit]) / units[to.unit];
  return { text: `${shortNumber(result)} ${to.unit}`, note: `${shortNumber(n)} ${from.unit}` };
}

// ---------- days ----------

const DAY_MS = 24 * 60 * 60 * 1000;
/** A day can have 23 or 25 hours. */
const daysBetween = (a: Date, b: Date) => Math.round((dateOf(isoDay(b)).getTime() - dateOf(isoDay(a)).getTime()) / DAY_MS);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/** The day that a text is, when it is nothing else. @param isPast Without a year, the last one and not the next one. */
function dayOf(text: string, now: Date, isPast = false): Date | null {
  if (/^now$/i.test(text.trim())) return now;
  const { title, due, time, repeat, priority } = parseQuick(text.trim(), now);
  if (!due || title || time || repeat || priority) return null;
  const day = dateOf(due);
  return isPast && day > now && !/\d{4}/.test(text) ? new Date(day.getFullYear() - 1, day.getMonth(), day.getDate()) : day;
}

const N_UNITS = String.raw`(\d{1,5}|an?|one|two|three)\s+(day|week|month|year)s?`;
function shifted(day: Date, n: string, unit: string, sign: 1 | -1): Date {
  const by = sign * (Number(n) || { two: 2, three: 3 }[n.toLowerCase()] || 1);
  const name = unit.toLowerCase();
  return name === "day" || name === "week" ? addDays(day, by * (name === "week" ? 7 : 1)) : addMonths(day, by * (name === "year" ? 12 : 1));
}

function shownDay(day: Date, now: Date): Answer {
  const n = daysBetween(now, day);
  const away = n === 0 ? "Today" : n > 0 ? `In ${count(n, "day")}` : `${count(-n, "day")} ago`;
  return { text: day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }), note: away };
}

function lengthOfTime(a: Date, b: Date, unit: string): Answer {
  const days = daysBetween(a, b);
  const all = Math.abs(days);
  const weeks = Math.floor(all / 7);
  const inWeeks = `${count(weeks, "week")}${all % 7 ? ` and ${count(all % 7, "day")}` : ""}`;
  return /^week/i.test(unit) ? { text: inWeeks, note: count(all, "day") } : { text: count(all, "day"), note: all >= 7 ? inWeeks : "" };
}

function aboutDays(text: string, now: Date): Answer | null {
  const between = /^(days|weeks) between (.+) and (.+)$/i.exec(text);
  if (between) {
    const [a, b] = [dayOf(between[2], now), dayOf(between[3], now)];
    return a && b && lengthOfTime(a, b, between[1]);
  }
  const until = /^(?:how many )?(days|weeks) (until|till|to|since) (.+)$/i.exec(text);
  if (until) {
    const day = dayOf(until[3], now, /since/i.test(until[2]));
    return day && lengthOfTime(now, day, until[1]);
  }
  const weekday = new RegExp(String.raw`^(${WEEKDAYS.join("|")}) in ${N_UNITS}$`, "i").exec(text);
  if (weekday) {
    const near = shifted(now, weekday[2], weekday[3], 1);
    const monday = addDays(near, -((near.getDay() + 6) % 7));
    return shownDay(addDays(monday, WEEKDAYS.indexOf(weekday[1].toLowerCase())), now);
  }
  const ago = new RegExp(`^${N_UNITS} ago$`, "i").exec(text);
  if (ago) return shownDay(shifted(now, ago[1], ago[2], -1), now);
  const ahead = new RegExp(`^in ${N_UNITS}$`, "i").exec(text);
  if (ahead) return shownDay(shifted(now, ahead[1], ahead[2], 1), now);
  const from = new RegExp(`^${N_UNITS} (from|after|before) (.+)$`, "i").exec(text);
  if (from) {
    const day = dayOf(from[4], now);
    return day && shownDay(shifted(day, from[1], from[2], /before/i.test(from[3]) ? -1 : 1), now);
  }
  const plus = new RegExp(String.raw`^(.+?)\s*([+-])\s*${N_UNITS}$`, "i").exec(text);
  if (plus) {
    const day = dayOf(plus[1], now);
    return day && shownDay(shifted(day, plus[3], plus[4], plus[2] === "-" ? -1 : 1), now);
  }
  // A day by itself, such as "31 March": which weekday is it? "Tomorrow" is rather the start of something else.
  const day = /\d/.test(text) ? dayOf(text, now) : null;
  return day && shownDay(day, now);
}

/** Null for everything that is not such a question. */
export function answerTo(text: string, now = new Date()): Answer | null {
  const question = text.trim().replace(/\s+/g, " ").replace(/\s*[?=]$/, "");
  return question ? (converted(question) ?? aboutDays(question, now)) : null;
}
