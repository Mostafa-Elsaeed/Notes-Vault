"use client";

// The pages of the settings about writing and about how the app looks.

import { Moon, Sun } from "@/components/ui/appIcons";
import { Segments } from "@/components/ui/Segments";
import { Select } from "@/components/ui/Select";
import { type AppSettings, DEFAULTS, updateSettings, useSettings } from "@/lib/settings";
import type { Section } from "./settingsSections";
import { Setting, Toggle } from "./ui";

/** What "Reset" puts back on a page. */
export const RESETS: Partial<Record<Section, (keyof AppSettings)[]>> = {
  editor: ["livePreview", "readableLineLength", "showInlineTitle", "lockAfter"],
  appearance: ["theme", "accentColor", "fontSize"],
};
export const resetSettings = (keys: (keyof AppSettings)[]) => updateSettings(Object.fromEntries(keys.map((key) => [key, DEFAULTS[key]])));

export function EditorSettings() {
  const s = useSettings();
  return (
    <>
      <h2>Editor</h2>
      <Setting name="Live preview" description="Hide markdown syntax except around the cursor. Turn off for plain source mode.">
        <Toggle label="Live preview" value={s.livePreview} onChange={(livePreview) => updateSettings({ livePreview })} />
      </Setting>
      <Setting name="Readable line length" description="Limit maximum line length.">
        <Toggle label="Readable line length" value={s.readableLineLength} onChange={(readableLineLength) => updateSettings({ readableLineLength })} />
      </Setting>
      <Setting name="Show inline title" description="Display the file name as an editable title at the top of the note.">
        <Toggle label="Show inline title" value={s.showInlineTitle} onChange={(showInlineTitle) => updateSettings({ showInlineTitle })} />
      </Setting>
      <Setting name="Lock folders again after" description="For folders with a passphrase, when the app is not used. Closing or reloading the page always locks them.">
        <Select
          aria-label="Lock folders again after"
          value={s.lockAfter}
          options={[
            { value: 5, label: "5 minutes" },
            { value: 15, label: "15 minutes" },
            { value: 60, label: "1 hour" },
            { value: 0, label: "Never" },
          ]}
          onChange={(lockAfter) => updateSettings({ lockAfter })}
        />
      </Setting>
    </>
  );
}

export function AppearanceSettings() {
  const s = useSettings();
  return (
    <>
      <h2>Appearance</h2>
      <Setting name="Base color scheme">
        <Segments
          label="Base color scheme"
          value={s.theme}
          options={[
            { value: "dark", label: "Dark", icon: <Moon size={16} /> },
            { value: "light", label: "Light", icon: <Sun size={16} /> },
          ]}
          onChange={(theme) => updateSettings({ theme })}
        />
      </Setting>
      <Setting name="Accent color">
        <input type="color" aria-label="Accent color" value={s.accentColor} onChange={(e) => updateSettings({ accentColor: e.target.value })} />
      </Setting>
      <Setting name="Font size" description="Font size in pixels for the editor and reading view.">
        <input
          type="range"
          className="slider"
          aria-label="Font size"
          min={12}
          max={24}
          value={s.fontSize}
          onChange={(e) => updateSettings({ fontSize: Number(e.target.value) })}
        />
        <span className="setting-value">{s.fontSize}</span>
      </Setting>
    </>
  );
}
