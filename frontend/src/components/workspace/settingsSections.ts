// The sections of the settings, for their window and for the command prompt.

import { type FeatureId, type FeatureStates, isAllowed, type OwnSwitch } from "@/lib/features";

export type Section = "editor" | "appearance" | "icons" | "shortcuts" | "symbols" | "tools" | "files" | "tasks" | "habits" | "reminders" | "calendars" | "vaults" | "account" | "plugins" | "github" | "shares" | "ai" | "admin-overview" | "admin-users" | "admin-settings" | "admin-ai" | "admin-voice" | "admin-calendars" | "admin-servers" | `plugin:${string}`;

export type SectionInfo = { id: Section; label: string };
/** One of these has to be on. What the user has turned off counts as on: here is where it is turned on again. */
const NEEDS: Partial<Record<Section, FeatureId[]>> = {
  icons: ["ownIcons"],
  shortcuts: ["shortcuts"],
  tools: ["arrangeTools"],
  tasks: ["tasks"],
  habits: ["habits"],
  calendars: ["calendars", "calendar"],
  reminders: ["reminders", "missed"],
  ai: ["ai", "mcp"],
  shares: ["sharing"],
  github: ["github"],
  plugins: ["plugins"],
};
/** The switch at the top of the page, so that the menu can say what is off. */
export const SWITCH_OF: Partial<Record<Section, OwnSwitch>> = { tasks: "tasks", habits: "habits", reminders: "reminders", ai: "ai", shares: "sharing", github: "github", plugins: "plugins" };
export interface SectionGroup {
  title: string;
  items: SectionInfo[];
}
/** In the order of the menu. */
const GROUPS: SectionGroup[] = [
  {
    title: "General",
    items: [
      { id: "editor", label: "Editor" },
      { id: "appearance", label: "Appearance" },
      { id: "icons", label: "Icons" },
      { id: "shortcuts", label: "Keyboard shortcuts" },
      { id: "symbols", label: "Symbols" },
      { id: "tools", label: "Tools and panels" },
      { id: "files", label: "Hidden folders" },
    ],
  },
  {
    title: "Features",
    items: [
      { id: "tasks", label: "Tasks" },
      { id: "habits", label: "Habits" },
      { id: "calendars", label: "Calendars" },
      { id: "reminders", label: "Reminders" },
      { id: "ai", label: "AI" },
      { id: "shares", label: "Shared notes" },
      { id: "github", label: "GitHub sync" },
      { id: "plugins", label: "Community plugins" },
    ],
  },
  {
    title: "Vaults and account",
    items: [
      { id: "vaults", label: "Vaults" },
      { id: "account", label: "Account" },
    ],
  },
];

/** @param allowed As the admin has chosen. */
const isThere = ({ id }: SectionInfo, allowed?: FeatureStates) => NEEDS[id]?.some((feature) => isAllowed(feature, allowed)) ?? true;

export const sectionGroups = (allowed?: FeatureStates): SectionGroup[] => GROUPS.map(({ title, items }) => ({ title, items: items.filter((s) => isThere(s, allowed)) }));
export const sectionsOf = (allowed?: FeatureStates): SectionInfo[] => sectionGroups(allowed).flatMap((g) => g.items);

export const ADMIN_SECTIONS: SectionInfo[] = [
  { id: "admin-overview", label: "Overview" },
  { id: "admin-users", label: "Users" },
  { id: "admin-settings", label: "Server settings" },
  { id: "admin-ai", label: "AI" },
  { id: "admin-voice", label: "Voice notes" },
  { id: "admin-calendars", label: "Google and Outlook" },
  { id: "admin-servers", label: "Linked servers" },
];
