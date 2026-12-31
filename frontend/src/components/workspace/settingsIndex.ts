// What the search in the settings finds: each setting by its name, on its page, and other words that people look for.

import type { Section, SectionInfo } from "./settingsSections";

export const SETTINGS: Partial<Record<Section, Record<string, string>>> = {
  editor: {
    "Live preview": "markdown syntax source mode",
    "Readable line length": "width columns wide",
    "Show inline title": "file name heading",
    "Lock folders again after": "passphrase timeout encrypted security",
  },
  appearance: { "Base color scheme": "dark light theme mode", "Accent color": "colour purple", "Font size": "text bigger smaller" },
  shortcuts: { "Hold Alt to see all shortcuts": "keyboard keys cheat sheet" },
  files: { "Show hidden folders": "dot tasks habits templates" },
  tasks: { "Enable tasks": "turn on off", "Folder for tasks": "list location" },
  habits: { "Enable habits": "turn on off", "Folder for habits": "list location", "Prayer times": "islamic fajr dhuhr asr maghrib isha salah", "Remind me before": "prayer", Country: "prayer", City: "prayer", Method: "prayer", Asr: "prayer" },
  calendars: { "Enable calendar": "turn on off small month", "Google and Outlook": "connect account sign in change events", "Add a calendar": "google outlook ical events address" },
  reminders: {
    "Enable reminders": "turn on off notifications",
    "Reminders on this device": "notifications push",
    "Try it": "test notification",
    Tasks: "notifications",
    Habits: "notifications",
    "Quiet while you sleep": "night do not disturb",
    "Bell for what was missed": "notification center overdue late",
  },
  ai: { "Enable AI": "turn on off", "Chat panel": "sidebar", "Who provides the AI key": "provider openai anthropic claude gemini" },
  shares: { "Enable shared notes": "turn on off public link web" },
  github: { "Enable GitHub sync": "turn on off repository backup" },
  plugins: { "Enable community plugins": "turn on off obsidian", "Turn on community plugins in this browser": "obsidian allow" },
  vaults: { Vault: "open switch", Name: "rename", Export: "zip backup download", "Delete this vault": "remove danger" },
  account: { "Signed in as": "log out sign out email", Fingerprint: "biometric android app", "Export vaults": "zip backup download", "Import vaults": "zip restore upload" },
  "admin-settings": { "Server name": "address", "Allow sign-ups": "registration accounts", Features: "turn on off everyone" },
  "admin-ai": { "Who provides the AI key": "provider openai anthropic claude gemini" },
  "admin-calendars": { "Client ID": "google microsoft outlook calendar oauth", "Client secret": "google microsoft outlook calendar oauth", "Address to come back to": "redirect uri" },
  "admin-voice": { "Voice notes": "speech recording", "Speech model": "whisper download" },
};

export interface FoundSetting {
  section: SectionInfo;
  /** Null for the page itself. */
  name: string | null;
}

const MAX = 30;
const inWords = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Every word has to be the start of one of its words. Those where the name has them all come first. */
export function findSettings(text: string, sections: SectionInfo[]): FoundSetting[] {
  const wanted = inWords(text);
  if (!wanted.length) return [];
  const has = (words: string[]) => wanted.every((w) => words.some((word) => word.startsWith(w)));
  const found = sections.flatMap((section) => {
    const label = inWords(section.label);
    const settings = Object.entries(SETTINGS[section.id] ?? {});
    const ofName = settings.filter(([name]) => has(inWords(name)));
    const ofRest = settings.filter(([name, more]) => !has(inWords(name)) && has([...label, ...inWords(name), ...inWords(more)]));
    return [
      ...(has(label) ? [{ section, name: null, rank: 0 }] : []),
      ...ofName.map(([name]) => ({ section, name, rank: 1 })),
      ...ofRest.map(([name]) => ({ section, name, rank: 2 })),
    ];
  });
  return found.sort((a, b) => a.rank - b.rank).slice(0, MAX).map(({ section, name }) => ({ section, name }));
}
