"use client";

import { useEffect } from "react";
import { useFeature } from "@/lib/features";
import { useSettings } from "@/lib/settings";
import { comboOf, given, isMac, joinLabels, keyLabel, keysOf, mainKey, type Shortcuts } from "@/lib/shortcuts";
import { type Command, useWorkspace } from "./WorkspaceContext";

/** What the user changed, as long as that is allowed. */
export function useChanged(): Shortcuts | undefined {
  const { shortcuts } = useSettings();
  return useFeature("shortcuts") ? shortcuts : undefined;
}

/** Runs commands by their keys. The only place in the app that does, apart from typing itself. */
export function useShortcuts(commands: Command[]) {
  const changed = useChanged();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.getModifierState("AltGraph")) return;
      const combo = comboOf(e);
      const matches = combo ? commands.filter((c) => keysOf(c, changed).includes(combo)) : [];
      if (matches.length === 0) return;
      // Behind a window nothing happens, and the browser does not print, save or open its menu either (on a Mac, Alt types letters). The prompts can follow each other.
      const inPrompt = !!document.querySelector(".prompt");
      if (!inPrompt && document.querySelector(".modal-container, .menu")) {
        if ((isMac ? /^Mod\+(?:Shift\+)?[A-Z,]$/ : /^(?:Mod|Alt)\+(?:Shift\+)?[A-Z,]$/).test(combo!) && !(e.target as Element).closest?.(".is-recording")) e.preventDefault();
        return;
      }
      // What only applies sometimes comes first, when it does.
      const command = matches
        .filter((c) => (!inPrompt || c.opensPrompt) && (!c.available || c.available()) && (!c.when || c.when()))
        // Keys that the user gave out win over those that another command got from the start in a later version.
        .sort((a, b) => Number(given(b, combo!, changed)) - Number(given(a, combo!, changed)) || Number(!!b.when) - Number(!!a.when))[0];
      if (!command) return;
      e.preventDefault();
      if (!inPrompt) e.stopPropagation();
      if (!e.repeat || command.repeats) command.run();
    };
    // Before the editor, which has its own use for some keys.
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [commands, changed]);
}

/** " (Ctrl + N)", to put after a name; nothing when a command has no keys. */
export function useKeyHint() {
  const { commands } = useWorkspace();
  const changed = useChanged();
  const label = (id: string) => {
    const command = commands.find((c) => c.id === id);
    const main = command && mainKey(keysOf(command, changed));
    return main && keyLabel(main);
  };
  return {
    label,
    hint: (id: string) => (label(id) ? ` (${label(id)})` : ""),
    /** Of commands that belong together, such as those for the four sides. */
    group: (ids: string[]) => joinLabels(ids.flatMap((id) => label(id) ?? [])),
  };
}
