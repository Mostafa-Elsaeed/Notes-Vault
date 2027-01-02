import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { getSettings, subscribeSettings, updateSettings, useSettings } from "@/lib/settings";

// Which parts of the app the admin has turned on, for everyone. The server refuses what it can refuse; the rest is only
// hidden here. Some can also be turned off by each user, only for themselves. Nothing is ever deleted by turning a feature off.

export const FEATURE_GROUPS = [
  {
    title: "Notes",
    features: [
      { id: "calendar", name: "Calendar", description: "A small calendar with the daily notes, the dates in notes and the tasks of each day, opened with a button at the side." },
      { id: "taskSync", name: "Google task sync", description: "Keeps tasks that have a date in step with a connected Google account, both ways. Who made a task owns it: a task made in Quanta goes into the vault's own Google list and is changed or deleted only from Quanta; a task made in Google (in that list or the main list) is shown only, and changed or deleted only at Google, with a small label in the task views to show where it came from. Needs a Google account connected with Tasks allowed. When off, tasks stay only in Quanta." },
      { id: "tasks", name: "Tasks", description: "A page with the tasks in the folder for tasks, as a list, a board or a calendar, and a quick way to add one. When off, they are still notes." },
      { id: "habits", name: "Habits", description: "A page for what is done every day or on some days, with one tap and streaks. It works without the page for tasks, too. When off, they are still notes, and do not remind." },
      { id: "prayers", name: "Prayer times", description: "Under Habits in the settings, everyone can add the five daily prayers as habits, with the times of their city. Needs habits. When off, prayers that were added stay as habits, and their times stay as they are." },
      { id: "focus", name: "Focus timer", description: "Work on a task or a habit for a chosen time, with a break after it. The time is added to the task in its note. Needs tasks or habits. When off, the times stay in the notes." },
      { id: "reminders", name: "Reminders", description: "Notifications at the time of a task or a habit, on the devices that want them. Browsers get them through the service of their maker (Google, Mozilla, Apple), encrypted; the Android app fetches them itself." },
      { id: "missed", name: "Missed tasks and habits", description: "A bell at the side with a number: tasks whose time has passed, habits that were not done, and reminders that came. Needs tasks or habits." },
      { id: "folderIcons", name: "Icons of folders", description: "Every folder in the list of files can have an icon. When off, they are hidden there; the chosen ones are kept." },
      { id: "templates", name: "Templates", description: "Notes that new notes start with, also for daily notes and from the calendar. When off, they are notes like all others." },
      { id: "tables", name: "Tables while writing", description: "Tables in the editor are real tables: write in the cells, and add or move rows and columns. When off, they are text there; the reading view shows them always." },
      { id: "formulas", name: "Formulas in tables", description: "Cells such as =Limit-Remaining, =B2*2 or =sum(Limit) show their result, also about another table: =Cards!C5, or one in another note: =[Note1].Cards!C5. When off, the formulas themselves are shown; they are always kept in the note." },
      { id: "export", name: "Export and import vaults", description: "Everyone can save their vaults, with all notes, folders and attachments, as one zip file, and add vaults from one." },
      { id: "history", name: "Version history", description: "Look at old versions of a note and restore them. Versions are kept even when this is off." },
      { id: "split", name: "Split view", description: "Two tabs next to each other. Tiles can do that too: when both are off, \"beside\" opens a normal tab." },
      { id: "tiling", name: "Tiles and workspaces", description: "Many notes on the screen at once, arranged with the keyboard (Alt). When off, all tabs are in one row again." },
      { id: "shortcuts", name: "Own keyboard shortcuts", description: "Everyone can choose the keys for every command. Holding Alt shows them all. When off, the usual keys work; the chosen ones are kept." },
      { id: "promptOwn", name: "Command prompt that learns", description: "The command prompt puts first what is used often, and everyone can have favourites and short names in it. When off, it lists all commands; the favourites are kept." },
      { id: "citing", name: "Research and cite", description: "Quote from saved pages and PDFs into a note, with a link back to the passage." },
      { id: "clipper", name: "Web clipper", description: "Save web pages as notes or as they look. This server downloads the pages, from the public internet only." },
      { id: "lockedFolders", name: "Encrypted locked folders", description: "Lock folders with a passphrase. When off, no new ones can be locked; folders that are locked can still be opened." },
      { id: "codeDetection", name: "Recognise code", description: "Pasted code becomes a code block in the colours of its language, such as Python, C# or SQL. Worked out on the device, without AI." },
      { id: "arrangeTools", name: "Arrange tools", description: "Everyone can move and hide the icons and panels at the sides, and put their vaults in an order. When off, the tools are in their usual places and nothing can be moved; the order is kept." },
      { id: "ownIcons", name: "Own icons", description: "Everyone can choose other icons for the app, or their own pictures. When off, the usual icons are shown; the chosen ones are kept." },
      { id: "pullDown", name: "Pull down for commands", description: "Pulling a note down with a finger opens the command palette." },
      { id: "storageBar", name: "Storage used", description: "A bar at the bottom of the side panel with how much you have stored and your limit when one is set, and the size of each vault in the vault menu. When off, it is hidden; nothing changes about the limit itself." },
    ],
  },
  {
    title: "Whiteboard and handwriting",
    features: [
      { id: "whiteboards", name: "Whiteboards", description: "Draw and write with a pen. When off, boards stay in the vault but do not open." },
      { id: "pdfInk", name: "Writing on PDFs", description: "Pen tools in PDFs. When off, PDFs still open and show what was written on them." },
      { id: "pdfExport", name: "Save as PDF", description: "Whiteboards as PDF, and PDFs together with the handwriting on them." },
      { id: "handwritingSearch", name: "Search in handwriting", description: "AI reads handwriting so that search finds it. Needs AI." },
    ],
  },
  {
    title: "AI and voice",
    features: [
      { id: "ai", name: "AI", description: "Everything that uses an AI provider: summarize, rewrite, tags, chat, whiteboards and reading handwriting. Keys are kept when it is off." },
      { id: "chat", name: "AI chat", description: "The chat about notes in the sidebar. Needs AI." },
      { id: "agent", name: "AI agent", description: "In the AI chat, the AI can propose notes, tasks, habits and changes of them. Nothing is done before the user accepts it. Needs AI and the chat. When off, the chat only answers." },
      { id: "boardAi", name: "AI on whiteboards", description: "Ask the AI about what is on a whiteboard, with the notes and PDFs its cards lead to: connections, gaps, or a document from it. Needs AI and whiteboards. When off, cards still open their notes." },
      { id: "mcp", name: "Connected AI apps", description: "Claude, Claude Code and other MCP apps can use a vault with a key. Turning it off blocks every key at once; the keys are kept." },
      { id: "voice", name: "Voice notes", description: "Record, and turn speech into text on this server. The speech model is chosen under Voice notes." },
    ],
  },
  {
    title: "Sync, sharing and plugins",
    features: [
      { id: "live", name: "Live updates between devices", description: "Changes show on other open devices within a second. When off, they show after reloading; notes changed on two devices are still merged." },
      { id: "github", name: "GitHub sync", description: "Link vaults to GitHub repositories. Turning it off stops all syncing; links are kept." },
      { id: "peers", name: "Linked servers", description: "Sync with other Quanta servers. Turning it off stops all syncing; links are kept." },
      { id: "calendars", name: "Google, Outlook and other calendars", description: "Everyone can add their other calendars by their address, and sees the events in the small calendar, shown only. Once this server is registered with Google or Microsoft, they can connect an account there, which Google task sync also uses. Turning it off hides the events; addresses and accounts are kept, encrypted." },
      { id: "sharing", name: "Public sharing", description: "Share notes and folders as web pages. Turning it off stops every public link at once; they work again when it is turned back on." },
      { id: "plugins", name: "Community plugins", description: "Obsidian plugins. When off, none can be installed, and installed ones do not run from the next time the app is opened." },
    ],
  },
  {
    title: "For visitors",
    features: [
      { id: "demo", name: "Demo accounts", description: "Anyone who can open this server can try the app with a vault of examples, without signing up. A demo is deleted after 24 hours. It has no AI, sharing, plugins or sync, and room for 20 MB." },
    ],
  },
] as const;

export type FeatureId = (typeof FEATURE_GROUPS)[number]["features"][number]["id"];
export type FeatureStates = Partial<Record<string, boolean>>;

/** What everyone can turn off for themselves, on the page of the settings that is about it. */
const OWN_SWITCHES = ["tasks", "habits", "calendar", "missed", "reminders", "ai", "sharing", "github", "plugins"] as const satisfies FeatureId[];
export type OwnSwitch = (typeof OWN_SWITCHES)[number];

/** As the admin has chosen, and the same with what the user has turned off. */
let server: FeatureStates = {};
let states: FeatureStates = {};
const listeners = new Set<() => void>();
export const subscribeFeatures = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

const isSame = (a: FeatureStates, b: FeatureStates) => [...Object.keys(a), ...Object.keys(b)].every((id) => a[id] === b[id]);
function update(next: FeatureStates) {
  const turnedOff = getSettings().turnedOff ?? [];
  const both = { ...next, ...Object.fromEntries(OWN_SWITCHES.filter((id) => turnedOff.includes(id)).map((id) => [id, false])) };
  if (isSame(server, next) && isSame(states, both)) return;
  // The same objects as long as nothing is different, so nothing is drawn again.
  if (!isSame(server, next)) server = next;
  if (!isSame(states, both)) states = both;
  for (const fn of listeners) fn();
}
export const setFeatures = (next: FeatureStates = {}) => update(next);
// Also when it was changed on another device.
subscribeSettings(() => update(server));

/** What a user can turn off that is a part of a feature. The admin has no switch for them. */
export type OwnPart = "taskSymbols" | "habitSymbols";

export function turnOwn(id: OwnSwitch | OwnPart, on: boolean) {
  const others = (getSettings().turnedOff ?? []).filter((other) => other !== id);
  const turnedOff = on ? others : [...others, id];
  updateSettings({ turnedOff: turnedOff.length ? turnedOff : undefined });
}

const NEEDS: Partial<Record<FeatureId, FeatureId>> = { chat: "ai", agent: "ai", handwritingSearch: "ai", boardAi: "ai", prayers: "habits" };

/** On unless the server says otherwise. What needs another one is off without it. */
export const isOn = (id: FeatureId, all: FeatureStates = states) =>
  all[id] !== false && (!NEEDS[id] || all[NEEDS[id]] !== false);

/** Whether the admin lets people use it, also when this user has turned it off. */
export const isAllowed = (id: FeatureId, all: FeatureStates = server) => isOn(id, all);

/** Habits are written like tasks, so what both need is there for either. */
export const hasTasks = (all?: FeatureStates) => isOn("tasks", all) || isOn("habits", all);

export const useFeature = (id: FeatureId) => useSyncExternalStore(subscribeFeatures, () => isOn(id), () => true);
export const useOwnPart = (id: OwnPart) => !useSettings().turnedOff?.includes(id);
export const useHasTasks = () => useSyncExternalStore(subscribeFeatures, () => hasTasks(), () => true);
export const useFeatures = () => useSyncExternalStore(subscribeFeatures, () => states, () => states);
/** Without what the user has turned off for themselves. */
export const useServerFeatures = () => useSyncExternalStore(subscribeFeatures, () => server, () => server);

export const refreshFeatures = async () => setFeatures((await api.auth.me()).features);

/** Asks again when the app comes back into sight: the admin may have changed something. */
export function useFeatureLoader() {
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && void refreshFeatures().catch(() => {});
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
}
