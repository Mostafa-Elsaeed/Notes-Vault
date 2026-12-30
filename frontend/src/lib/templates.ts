// Templates are notes in a folder of their own. The folder, the formats and {{date}}, {{time}} and {{title}} are those of Obsidian's
// core plugin, so that templates from there work here.

import moment from "moment";
import { datesOf } from "@/lib/calendar/entries";
import { isoDay } from "@/lib/days";
import { isOn } from "@/lib/features";
import { type Period, periodNotes, PERIODS } from "@/lib/periodNotes";
import { setProperty } from "@/lib/properties";
import { readSettings } from "@/lib/vault/edit";
import { parseMetadata } from "@/lib/vault/metadata";
import { isSameOrInside, join, key, stem } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

export const TEMPLATE_SETTINGS = ".obsidian/templates.json";

export interface TemplateSettings {
  folder: string;
  dateFormat: string;
  timeFormat: string;
}

/** An object from a settings file; an empty one when it is damaged. */
function parseSettings(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function templateSettings(text: string): TemplateSettings {
  const { folder, dateFormat, timeFormat } = parseSettings(text);
  const or = (value: unknown, usual: string) => (typeof value === "string" && value.trim() ? value.trim() : usual);
  return { folder: or(typeof folder === "string" ? folder.replace(/^\/+|\/+$/g, "") : "", "Templates"), dateFormat: or(dateFormat, "YYYY-MM-DD"), timeFormat: or(timeFormat, "HH:mm") };
}

export interface Template {
  path: string;
  name: string;
}

export const templatesIn = (vault: Pick<VaultStore, "getMarkdownFiles" | "lockOf">, folder: string): Template[] =>
  vault
    .getMarkdownFiles()
    .filter((f) => isSameOrInside(f.path, folder) && vault.lockOf(f.path) === null)
    .map((f) => ({ path: f.path, name: f.path.slice(folder.length + 1, -3) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

/** Templates whose name, or a word in it, starts with what was typed. The best ones come first. */
export function matchTemplates(templates: Template[], typed: string): Template[] {
  const wanted = typed.toLowerCase();
  const rank = ({ name }: Template) => {
    const lower = name.toLowerCase();
    return lower.startsWith(wanted) ? 0 : lower.split(/[\s/_-]+/).some((word) => word.startsWith(wanted)) ? 1 : 2;
  };
  return templates.filter((t) => rank(t) < 2).sort((a, b) => rank(a) - rank(b));
}

/** What is filled in when a template is used. */
export const PLACEHOLDER = /\{\{\s*(?:(title)|(date|time)([+-]\d{1,4})?(?::([^{}]+?))?)\s*\}\}/gi;

/**
 * Puts the day and the name into the text of a template. Besides {{date}}, {{time}} and {{title}}, there are other formats
 * such as {{date:dddd D MMMM}}, and other days: {{date+1}} is the day after.
 */
export function fillTemplate(text: string, title: string, date: Date, settings: TemplateSettings, now = new Date()) {
  const at = moment(date).hour(now.getHours()).minute(now.getMinutes()).second(now.getSeconds());
  return text.replace(PLACEHOLDER, (_, isTitle, what, days, format) =>
    isTitle ? title : at.clone().add(Number(days ?? 0), "days").format(format ?? (what.toLowerCase() === "date" ? settings.dateFormat : settings.timeFormat)),
  );
}

/** Makes sure that the calendar shows a note on its day. */
export function onDay(text: string, day: string) {
  return datesOf(parseMetadata(text)).has(day) ? text : setProperty(text, "date", day);
}

// ---------- notes of days and months ----------

/** The template in the settings of daily or monthly notes: its path, or null. Obsidian leaves out ".md". */
export function periodTemplate(settings: string): string | null {
  const { template } = parseSettings(settings);
  if (typeof template !== "string" || !template.trim()) return null;
  const path = template.trim().replace(/^\/+/, "");
  return /\.md$/i.test(path) ? path : `${path}.md`;
}

/** Where new daily or monthly notes go; empty for the top of the vault. */
export function periodFolder(settings: string): string {
  const { folder } = parseSettings(settings);
  return typeof folder === "string" ? folder.trim().replace(/^\/+|\/+$/g, "") : "";
}

async function changePeriod(vault: VaultStore, period: Period, change: { template?: string; folder?: string }) {
  const path = PERIODS[period].settings;
  // What has no value is left out of the file.
  const text = JSON.stringify({ ...parseSettings(await readSettings(vault, path)), ...change }, null, 2);
  if (vault.exists(path)) await vault.modify(path, text);
  else await vault.create(path, text);
}
export const setPeriodTemplate = (vault: VaultStore, period: Period, path: string | null) => changePeriod(vault, period, { template: path?.replace(/\.md$/i, "") });
export const setPeriodFolder = (vault: VaultStore, period: Period, folder: string) => changePeriod(vault, period, { folder: folder || undefined });

/**
 * Makes the note of a day or a month from its template when there is none, or only an empty one, and returns where it is.
 * Save pending changes first: they may be in the template.
 */
export async function ensurePeriodNote(vault: VaultStore, period: Period, day: Date): Promise<string> {
  const settings = await readSettings(vault, PERIODS[period].settings);
  // The dates in the template of a month count from its first day.
  const date = period === "month" ? new Date(day.getFullYear(), day.getMonth(), 1) : day;
  const path = periodNotes(vault, settings, period)(date);
  const isThere = vault.exists(path);
  if (isThere && (vault.lockOf(path) !== null || (await vault.refresh(path)).trim())) return path;
  const wanted = isOn("templates") ? periodTemplate(settings) : null;
  const template = wanted && vault.getMarkdownFiles().find((f) => key(f.path) === key(wanted))?.path;
  // What is locked must not get into a note that is not.
  const usable = template && vault.lockOf(template) === null;
  const text = usable ? fillTemplate(await vault.refresh(template), stem(path), date, templateSettings(await readSettings(vault, TEMPLATE_SETTINGS))) : "";
  if (!isThere) return (await vault.create(path, text)).path;
  if (text) await vault.modify(path, text);
  return path;
}

/** Makes a note from a template, for a day. */
export async function noteFromTemplate(vault: VaultStore, template: string, folder: string, name: string, date: Date): Promise<string> {
  const settings = templateSettings(await readSettings(vault, TEMPLATE_SETTINGS));
  const source = await vault.refresh(template);
  const path = vault.getAvailablePath(folder, name, "md");
  return (await vault.create(path, onDay(fillTemplate(source, stem(path), date, settings), isoDay(date)))).path;
}

// ---------- to start with ----------

/** The dates that can be put into a template from a menu. */
export const DATES: { name: string; code: string }[] = [
  { name: "Date", code: "{{date}}" },
  { name: "Date in words", code: "{{date:dddd, D MMMM YYYY}}" },
  { name: "Weekday", code: "{{date:dddd}}" },
  { name: "Month", code: "{{date:MMMM YYYY}}" },
  { name: "Week number", code: "{{date:[Week] W}}" },
  { name: "The day before", code: "{{date-1}}" },
  { name: "The day after", code: "{{date+1}}" },
  { name: "A week later", code: "{{date+7}}" },
];

export const templatePath = (folder: string, name: string) => join(folder, `${name}.md`);
