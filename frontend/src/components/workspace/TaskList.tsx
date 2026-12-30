"use client";

// The colours of the lists, and the line that makes a list or gives it another name and icon.

import { Check } from "@/components/ui/appIcons";
import { useMemo, useRef, useState } from "react";
import { IconPicker } from "@/components/ui/IconPicker";
import { isIcon, NamedIcon } from "@/components/ui/icons";
import { saveIcon } from "@/lib/folderIcons";
import { type Colour, COLOURS, chosenColours, colourOf, saveColour } from "@/lib/tasks/colours";
import { emojiOf } from "@/lib/tasks/places";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { folderOf, listPath, renameList } from "@/lib/tasks/vault";
import { key, validateName } from "@/lib/vault/paths";
import { useFolderIcons } from "./FolderIcon";
import { useVaultSettings } from "./hooks";
import { useLists } from "./TaskAdd";
import { useWorkspace } from "./WorkspaceContext";

export interface ListLook {
  colour: Colour;
  icon?: string;
}
export type LookOf = (list: string) => ListLook;

/** The icon of a list is that of its folder. */
export function useListLooks(): LookOf {
  const { vault } = useWorkspace();
  const text = useVaultSettings(vault, TASK_SETTINGS);
  const iconOf = useFolderIcons(vault);
  return useMemo(() => {
    const chosen = chosenColours(text);
    return (list) => ({ colour: colourOf(list, chosen), icon: iconOf(folderOf(vault, list)) });
  }, [text, vault, iconOf]);
}

export const Dot = ({ colour }: { colour: string }) => <i className={`task-dot is-${colour}`} aria-hidden="true" />;

/** The icon of a list in its colour, or a dot. */
export const ListMark = ({ look: { colour, icon }, size = 16 }: { look: ListLook; size?: number }) =>
  isIcon(icon) ? (
    <span className={`task-icon is-${colour}`}>
      <NamedIcon name={icon} size={size} />
    </span>
  ) : (
    <Dot colour={colour} />
  );

const NEW_LIST = "New list";
function freeName(lists: string[]) {
  for (let nr = 1; ; nr++) {
    const name = nr === 1 ? NEW_LIST : `${NEW_LIST} ${nr}`;
    if (!lists.some((l) => key(l) === key(name))) return name;
  }
}

interface ListEditorProps {
  /** Null for a new one. */
  list: string | null;
  lookOf: LookOf;
  onSaved: (name: string) => void;
  onClose: () => void;
}

/** A list whose name and icon are changed in its own line. It is saved with Enter, or when something else is clicked. */
export function ListEditor({ list, lookOf, onSaved, onClose }: ListEditorProps) {
  const ws = useWorkspace();
  const lists = useLists();
  const [was] = useState(() => emojiOf(list ?? freeName(lists)));
  const [name, setName] = useState(was.name);
  const [emoji, setEmoji] = useState(was.emoji);
  const [picked, setPicked] = useState<Colour | null>(null);
  const [icon, setIcon] = useState(() => (list === null ? undefined : lookOf(list).icon));
  const wasIcon = useRef(icon);
  const [showIcons, setShowIcons] = useState(list === null);
  const [problem, setProblem] = useState("");
  /** Leaving the field and Enter can come together. */
  const isOver = useRef(false);
  const typed = name.trim();
  // Another emoji that is written takes the place of the one before.
  const text = emoji && typed && !emojiOf(typed).emoji ? `${emoji} ${typed}` : typed;
  // A new list has the colour of its name until one is chosen.
  const colour = picked ?? lookOf(list ?? text).colour;

  const close = () => {
    isOver.current = true;
    onClose();
  };
  const save = async () => {
    if (isOver.current) return;
    if (!text || (text === list && !picked && icon === wasIcon.current)) return close();
    const wrong = text.split("/").map(validateName).find(Boolean);
    if (wrong) return setProblem(wrong);
    if (key(text) !== key(list ?? "") && lists.some((l) => key(l) === key(text))) return setProblem(`There is a list "${text}" already.`);
    isOver.current = true;
    try {
      if (list === null) await ws.vault.create(listPath(ws.vault, text), "");
      else if (list !== text) await renameList(ws, list, text);
      if (picked || (list !== null && list !== text)) await saveColour(ws.vault, text, colour, list ?? text);
      if (icon !== wasIcon.current) await saveIcon(ws.vault, folderOf(ws.vault, text), icon ?? null);
      onSaved(text);
      onClose();
    } catch (error) {
      isOver.current = false;
      setProblem((error as Error).message);
    }
  };
  return (
    <form
      className="task-list-edit"
      aria-label={list === null ? "New list" : `Change ${list}`}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      // The field keeps the focus while an icon is chosen, so that leaving it means that all is done.
      onMouseDown={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && void save()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
    >
      <div>
        <button type="button" aria-label="Icon" title="Choose an icon" aria-expanded={showIcons} onClick={() => setShowIcons((s) => !s)}>
          {emoji ?? <ListMark look={{ colour, icon }} />}
        </button>
        <input dir="auto" aria-label="Name of the list" autoFocus onFocus={(e) => e.target.select()} enterKeyHint="done" autoComplete="off" value={name} onChange={(e) => (setName(e.target.value), setProblem(""))} />
        <button type="submit" aria-label="Save the list" title="Save (Enter)">
          <Check size={16} />
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {showIcons && (
        <>
          <div className="task-colours" role="group" aria-label="Colours">
            {COLOURS.map((c) => (
              <button key={c} type="button" aria-pressed={c === colour} aria-label={c} title={c} onClick={() => setPicked(c)}>
                <Dot colour={c} />
              </button>
            ))}
          </div>
          <IconPicker icon={icon} onIcon={(name) => (setIcon(name), setEmoji(undefined))}>
            <button type="button" aria-pressed={!icon && !emoji} aria-label="Only the colour" title="Only the colour" onClick={() => (setIcon(undefined), setEmoji(undefined))}>
              <Dot colour={colour} />
            </button>
          </IconPicker>
        </>
      )}
    </form>
  );
}
