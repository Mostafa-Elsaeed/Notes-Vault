"use client";

// The colours of the lists, and the line that makes a list or gives it another name and icon.

import { Pencil, Plus } from "@/components/ui/appIcons";
import { type MouseEvent, useMemo, useRef, useState } from "react";
import { IconPicker } from "@/components/ui/IconPicker";
import { isIcon, NamedIcon } from "@/components/ui/icons";
import { saveIcon } from "@/lib/folderIcons";
import { type Colour, chosenColours, colourOf, saveColour } from "@/lib/tasks/colours";
import { emojiOf } from "@/lib/tasks/places";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { folderOf, habitList, INBOX, isHabitList, listName, listPath } from "@/lib/tasks/lists";
import { renameList } from "@/lib/tasks/vault";
import { key, validateName } from "@/lib/vault/paths";
import { Dot } from "./Dot";
import { Colours, EditLine } from "./EditLine";
import { useFolderIcons } from "./FolderIcon";
import { useVaultSettings } from "./hooks";
import { useLists } from "./useQuickAdd";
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

/** The icon of a list in its colour, or a dot. */
export const ListMark = ({ look: { colour, icon }, size = 16 }: { look: ListLook; size?: number }) =>
  isIcon(icon) ? (
    <span className={`task-icon is-${colour}`}>
      <NamedIcon name={icon} size={size} />
    </span>
  ) : (
    <Dot colour={colour} />
  );

/** The lists of the habits are routines. */
const wordFor = (ofHabits: boolean) => (ofHabits ? "routine" : "list");
function freeName(lists: string[], word: string) {
  for (let nr = 1; ; nr++) {
    const name = nr === 1 ? `New ${word}` : `New ${word} ${nr}`;
    if (!lists.some((l) => key(listName(l)) === key(name))) return name;
  }
}

interface ListEditorProps {
  /** Null for a new one. */
  list: string | null;
  ofHabits: boolean;
  lookOf: LookOf;
  onSaved: (name: string) => void;
  onClose: () => void;
}

/** A list whose name and icon are changed in its own line. */
function ListEditor({ list, ofHabits, lookOf, onSaved, onClose }: ListEditorProps) {
  const ws = useWorkspace();
  const lists = useLists(ofHabits);
  const word = wordFor(ofHabits);
  const [was] = useState(() => emojiOf(list === null ? freeName(lists, word) : listName(list)));
  const [name, setName] = useState(was.name);
  const [emoji, setEmoji] = useState(was.emoji);
  const [picked, setPicked] = useState<Colour | null>(null);
  const [icon, setIcon] = useState(() => (list === null ? undefined : lookOf(list).icon));
  const wasIcon = useRef(icon);
  const typed = name.trim();
  // Another emoji that is written takes the place of the one before.
  const text = emoji && typed && !emojiOf(typed).emoji ? `${emoji} ${typed}` : typed;
  const next = ofHabits ? habitList(text) : text;
  // A new list has the colour of its name until one is chosen.
  const colour = picked ?? lookOf(list ?? next).colour;

  const save = async () => {
    if (!text || (next === list && !picked && icon === wasIcon.current)) return null;
    const wrong = text.split("/").map(validateName).find(Boolean);
    if (wrong) return wrong;
    if (key(next) !== key(list ?? "") && lists.some((l) => key(l) === key(next))) return `There is a ${word} "${text}" already.`;
    if (list === null) await ws.vault.create(listPath(ws.vault, next), "");
    else if (list !== next) await renameList(ws, list, next);
    if (picked || (list !== null && list !== next)) await saveColour(ws.vault, next, colour, list ?? next);
    if (icon !== wasIcon.current) await saveIcon(ws.vault, folderOf(ws.vault, next), icon ?? null);
    onSaved(next);
    return null;
  };
  return (
    <EditLine
      label={list === null ? `New ${word}` : `Change ${listName(list)}`}
      of={word}
      name={name}
      onName={setName}
      look={{ name: "Icon", title: "Choose an icon", mark: emoji ?? <ListMark look={{ colour, icon }} /> }}
      startsOpen={list === null}
      onSave={save}
      onClose={onClose}
    >
      <Colours colour={colour} onColour={setPicked} />
      <IconPicker icon={icon} onIcon={(name) => (setIcon(name), setEmoji(undefined))}>
        <button type="button" aria-pressed={!icon && !emoji} aria-label="Only the colour" title="Only the colour" onClick={() => (setIcon(undefined), setEmoji(undefined))}>
          <Dot colour={colour} />
        </button>
      </IconPicker>
    </EditLine>
  );
}

/** The list that is changed at the moment, or the new one, for a page that shows the lists. */
export function useListEditor(lookOf: LookOf, onSaved: (list: string) => void, ofHabits = false) {
  const { showMenu } = useWorkspace();
  const [editing, setEditing] = useState<{ list: string | null }>();
  const edit = (list: string | null) => setEditing({ list });
  return {
    /** What they are called. */
    word: wordFor(ofHabits),
    /** Null for a new one, undefined for none. */
    list: editing?.list,
    edit,
    /** The line in its place. */
    editor: editing && (
      <ListEditor
        key={editing.list}
        list={editing.list}
        ofHabits={ofHabits || isHabitList(editing.list)}
        lookOf={lookOf}
        onSaved={onSaved}
        onClose={() => setEditing((e) => (e === editing ? undefined : e))}
      />
    ),
    menu: (list: string, at: MouseEvent) => {
      at.preventDefault();
      showMenu(at, [{ title: "Name and icon", icon: <Pencil size={16} />, onClick: () => edit(list) }], listName(list));
    },
  };
}
export type ListEditing = ReturnType<typeof useListEditor>;

/** For a narrow page, beside the choice of the place. @param list The one that is shown, if it can be changed. */
export const ListButtons = ({ list, editing }: { list: string | null; editing: ListEditing }) => (
  <>
    {list && listName(list) !== INBOX && (
      <button className="clickable-icon" aria-label={`Change ${listName(list)}`} title="Name and icon" onClick={() => editing.edit(list)}>
        <Pencil size={18} />
      </button>
    )}
    <button className="clickable-icon" aria-label={`Add a ${editing.word}`} title={`Add a ${editing.word}`} onClick={() => editing.edit(null)}>
      <Plus size={18} />
    </button>
    {editing.editor}
  </>
);
