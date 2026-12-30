"use client";

// Arrangements of the tiles that are kept with a name, in the command prompt.

import { Columns2, Pencil, Trash2 } from "@/components/ui/appIcons";
import { useFeature } from "@/lib/features";
import { keyOf, layoutsIn, NOTHING, type SavedLayout, withLayout, withoutLayout } from "@/lib/promptOwn";
import { updateSettings, useSettings } from "@/lib/settings";
import { arrangementOf, type Arrangement, withArrangement } from "@/lib/tiles";
import { viewTitle } from "@/lib/viewTab";
import type { Step, Suggestion } from "./PromptBox";
import { nameOf, Picture } from "./promptFiles";
import { useWorkspace } from "./WorkspaceContext";

const LONGEST = 40;
const filesIn = ({ paths }: Arrangement) => paths.map((p) => viewTitle(p) ?? (p ? nameOf(p) : "Empty tab")).join(", ");

export function usePromptLayouts() {
  const ws = useWorkspace();
  const { vault, layout } = ws;
  const isOn = useFeature("tiling");
  // Not through the switch of the favourites: these belong to the tiles.
  const own = useSettings().prompt ?? NOTHING;
  const all = isOn ? layoutsIn(own, vault.id) : [];
  const isThere = (path: string) => viewTitle(path) !== null || vault.exists(path);
  const keep = (name: string) => {
    updateSettings({ prompt: withLayout(own, { ...arrangementOf(layout), vault: vault.id, name }) });
    ws.notice(`The layout "${name}" is kept. Type its name in the command prompt to get it back.`);
  };

  const row = (saved: SavedLayout): Suggestion => {
    const { name } = saved;
    const show = () => {
      if (!withArrangement(layout, saved, isThere)) throw new Error("None of the files of this layout are there any more.");
      ws.setLayout((l) => withArrangement(l, saved, isThere) ?? l);
    };
    return {
      id: `layout ${name}`,
      own: keyOf({ kind: "layout", vault: vault.id, id: name }),
      title: name,
      note: filesIn(saved),
      icon: <Picture tiles={saved.tiles} />,
      group: "Layouts",
      run: show,
      step: {
        title: name,
        placeholder: "Choose what to do",
        items: () => ({
          named: [
            { id: "show", title: "Show it", icon: <Columns2 size={16} />, run: show },
            { id: "keep", title: "Replace it with the tiles as they are now", note: filesIn(arrangementOf(layout)), icon: <Pencil size={16} />, run: () => keep(name) },
            { id: "delete", title: "Delete the layout", note: "The files stay.", icon: <Trash2 size={16} />, press: "Mod+D", isChange: true, run: () => updateSettings({ prompt: withoutLayout(own, saved) }) },
          ],
        }),
      },
    };
  };

  const saving = (text: string): Suggestion[] => {
    const name = text.trim().slice(0, LONGEST);
    if (!isOn || !name) return [];
    const isTaken = all.some((l) => l.name.toLowerCase() === name.toLowerCase());
    return [{ id: "save layout", title: name, note: `${filesIn(arrangementOf(layout))}${isTaken ? ". Replaces the one with this name" : ""}`, icon: <Picture tiles={layout.tiles ?? layout.activeId} />, group: "Save these tiles as", run: () => keep(name) }];
  };
  const step: Step = {
    title: "Save this layout",
    placeholder: "Its name, such as Work",
    items: (text) => ({ first: text.trim() ? saving(text) : [{ id: "hint", title: "Write a name. Typing it in the command prompt brings these tiles back.", icon: <Columns2 size={16} />, isChange: true, run: () => Promise.resolve(false) }], named: [] }),
  };

  return {
    rows: () => all.map(row),
    row: (name: string) => {
      const saved = all.find((l) => l.name === name);
      return saved ? row(saved) : null;
    },
    /** What "save this layout as …" does. */
    saving,
    command: (): Suggestion[] => (isOn ? [{ id: "layout save", title: "Tiles: Save this layout…", icon: <Columns2 size={16} />, group: "Commands", into: step }] : []),
  };
}
