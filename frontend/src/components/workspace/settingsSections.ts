// The sections of the settings, for their window and for the command prompt.

import { type FeatureId, type FeatureStates, isAllowed, isOn } from "@/lib/features";

export type Section = "editor" | "appearance" | "icons" | "shortcuts" | "symbols" | "tools" | "files" | "tasks" | "habits" | "reminders" | "calendars" | "vaults" | "account" | "plugins" | "github" | "shares" | "ai" | "admin-overview" | "admin-users" | "admin-settings" | "admin-ai" | "admin-voice" | "admin-servers" | `plugin:${string}`;

export type SectionInfo = { id: Section; label: string };
const NEEDS: Partial<Record<Section, FeatureId>> = { tools: "arrangeTools", reminders: "reminders", shortcuts: "shortcuts", icons: "ownIcons", github: "github", shares: "sharing", plugins: "plugins" };
interface SectionGroup {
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

/** Those of tasks and habits stay when the user has turned them off: that is where they are turned on again.
 *  @param allowed As the admin has chosen. */
const isThere = ({ id }: SectionInfo, features?: FeatureStates, allowed?: FeatureStates) => {
  if (id === "tasks" || id === "habits") return isAllowed(id, allowed);
  if (id === "ai") return isOn("ai", features) || isOn("mcp", features);
  // It is about the small calendar, too.
  if (id === "calendars") return isOn("calendars", features) || isAllowed("calendar", allowed);
  const needed = NEEDS[id];
  return !needed || isOn(needed, features);
};

export const sectionGroups = (features?: FeatureStates, allowed?: FeatureStates): SectionGroup[] => GROUPS.map(({ title, items }) => ({ title, items: items.filter((s) => isThere(s, features, allowed)) }));
export const sectionsOf = (features?: FeatureStates, allowed?: FeatureStates): SectionInfo[] => sectionGroups(features, allowed).flatMap((g) => g.items);

export const ADMIN_SECTIONS: SectionInfo[] = [
  { id: "admin-overview", label: "Overview" },
  { id: "admin-users", label: "Users" },
  { id: "admin-settings", label: "Server settings" },
  { id: "admin-ai", label: "AI" },
  { id: "admin-voice", label: "Voice notes" },
  { id: "admin-servers", label: "Linked servers" },
];
