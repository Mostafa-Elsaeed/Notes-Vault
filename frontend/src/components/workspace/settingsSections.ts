// The sections of the settings, for their window and for the command prompt.

import { type FeatureId, type FeatureStates, hasTasks, isOn } from "@/lib/features";

export type Section = "editor" | "appearance" | "icons" | "shortcuts" | "symbols" | "tools" | "files" | "tasks" | "reminders" | "calendars" | "vaults" | "account" | "plugins" | "github" | "shares" | "ai" | "apps" | "admin-overview" | "admin-users" | "admin-settings" | "admin-ai" | "admin-voice" | "admin-servers" | `plugin:${string}`;

export type SectionInfo = { id: Section; label: string };
const NEEDS: Partial<Record<Section, FeatureId>> = { tools: "arrangeTools", reminders: "reminders", calendars: "calendars", shortcuts: "shortcuts", icons: "ownIcons", github: "github", shares: "sharing", ai: "ai", apps: "mcp", plugins: "plugins" };
const SECTIONS: SectionInfo[] = [
  { id: "editor", label: "Editor" },
  { id: "appearance", label: "Appearance" },
  { id: "icons", label: "Icons" },
  { id: "shortcuts", label: "Keyboard shortcuts" },
  { id: "symbols", label: "Symbols" },
  { id: "tools", label: "Tools and panels" },
  { id: "files", label: "Hidden folders" },
  { id: "tasks", label: "Tasks and habits" },
  { id: "reminders", label: "Reminders" },
  { id: "calendars", label: "Calendars" },
  { id: "vaults", label: "Vaults" },
  { id: "github", label: "GitHub sync" },
  { id: "shares", label: "Shared notes" },
  { id: "ai", label: "AI" },
  { id: "apps", label: "Connected AI apps" },
  { id: "plugins", label: "Community plugins" },
  { id: "account", label: "Account" },
];

export const sectionsOf = (features?: FeatureStates) => SECTIONS.filter((s) => (s.id === "tasks" ? hasTasks(features) : !NEEDS[s.id] || isOn(NEEDS[s.id]!, features)));

export const ADMIN_SECTIONS: SectionInfo[] = [
  { id: "admin-overview", label: "Overview" },
  { id: "admin-users", label: "Users" },
  { id: "admin-settings", label: "Server settings" },
  { id: "admin-ai", label: "AI" },
  { id: "admin-voice", label: "Voice notes" },
  { id: "admin-servers", label: "Linked servers" },
];
