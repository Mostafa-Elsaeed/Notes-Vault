// Tabs that show something made from many notes, and not a file. Their paths are names that no file can have.

import { type FeatureId, type FeatureStates, isOn } from "@/lib/features";

export const TASKS_TAB = "view:tasks";
export const HABITS_TAB = "view:habits";
export const TEMPLATES_TAB = "view:templates";

/** The name of the feature is also that of the icon in the bar. */
const VIEWS: { path: string; title: string; feature: FeatureId }[] = [
  { path: TASKS_TAB, title: "Tasks", feature: "tasks" },
  { path: HABITS_TAB, title: "Habits", feature: "habits" },
  { path: TEMPLATES_TAB, title: "Templates", feature: "templates" },
];

/** What such a tab is called; null for a file. */
export const viewTitle = (path: string | null | undefined): string | null => VIEWS.find((v) => v.path === path)?.title ?? null;

/** Those that are turned on. */
export const viewsNow = (states?: FeatureStates) => VIEWS.filter((v) => isOn(v.feature, states));

/** The tab that an icon in the bar opens. */
export const viewOfTool = (tool: string): string | null => VIEWS.find((v) => v.feature === tool)?.path ?? null;
