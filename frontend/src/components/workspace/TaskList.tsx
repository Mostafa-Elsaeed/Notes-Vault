"use client";

// The colours of the lists, and the line that makes a list or gives it another name and icon.

import { Check } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { type Colour, COLOURS, chosenColours, colourOf, saveColour } from "@/lib/tasks/colours";
import { emojiOf } from "@/lib/tasks/places";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { listPath, renameList } from "@/lib/tasks/vault";
import { key, validateName } from "@/lib/vault/paths";
import { useVaultSettings } from "./hooks";
import { useLists } from "./TaskAdd";
import { useWorkspace } from "./WorkspaceContext";

export type ColourOf = (list: string) => Colour;

export function useListColours(): ColourOf {
  const text = useVaultSettings(useWorkspace().vault, TASK_SETTINGS);
  return useMemo(() => {
    const chosen = chosenColours(text);
    return (list) => colourOf(list, chosen);
  }, [text]);
}

export const Dot = ({ colour }: { colour: string }) => <i className={`task-dot is-${colour}`} aria-hidden="true" />;

/** Any other one can be written at the start of the name. */
const EMOJIS = ["🏠", "💼", "🛒", "📚", "🎓", "💡", "❤️", "👪", "🏋️", "✈️", "🚗", "💰", "🎯", "🎨", "🎵", "🍳", "🌱", "🐾", "🧹", "🔧", "💻", "📞", "🎁", "⭐"];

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
  colourOf: ColourOf;
  onSaved: (name: string) => void;
  onClose: () => void;
}

/** A list whose name and icon are changed in its own line. It is saved with Enter, or when something else is clicked. */
export function ListEditor({ list, colourOf: colourNow, onSaved, onClose }: ListEditorProps) {
  const ws = useWorkspace();
  const lists = useLists();
  const [was] = useState(() => emojiOf(list ?? freeName(lists)));
  const [name, setName] = useState(was.name);
  const [emoji, setEmoji] = useState(was.emoji);
  const [picked, setPicked] = useState<Colour | null>(null);
  const [showIcons, setShowIcons] = useState(list === null);
  const [problem, setProblem] = useState("");
  /** Leaving the field and Enter can come together. */
  const isOver = useRef(false);
  const typed = name.trim();
  const text = emoji && typed ? `${emoji} ${typed}` : typed;
  // A new list has the colour of its name until one is chosen.
  const colour = picked ?? colourNow(list ?? text);

  const close = () => {
    isOver.current = true;
    onClose();
  };
  const save = async () => {
    if (isOver.current) return;
    if (!text || (text === list && !picked)) return close();
    const wrong = text.split("/").map(validateName).find(Boolean);
    if (wrong) return setProblem(wrong);
    if (key(text) !== key(list ?? "") && lists.some((l) => key(l) === key(text))) return setProblem(`There is a list "${text}" already.`);
    isOver.current = true;
    try {
      if (list === null) await ws.vault.create(listPath(ws.vault, text), "");
      else if (list !== text) await renameList(ws, list, text);
      if (picked || (list !== null && list !== text)) await saveColour(ws.vault, text, colour, list ?? text);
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
          {emoji ?? <Dot colour={colour} />}
        </button>
        <input dir="auto" aria-label="Name of the list" autoFocus onFocus={(e) => e.target.select()} enterKeyHint="done" autoComplete="off" value={name} onChange={(e) => (setName(e.target.value), setProblem(""))} />
        <button type="submit" aria-label="Save the list" title="Save (Enter)">
          <Check size={16} />
        </button>
      </div>
      {problem && <p role="alert">{problem}</p>}
      {showIcons && (
        <div className="task-list-icons" role="group" aria-label="Icons">
          {COLOURS.map((c) => (
            <button key={c} type="button" aria-pressed={!emoji && c === colour} aria-label={c} title={c} onClick={() => (setPicked(c), setEmoji(undefined))}>
              <Dot colour={c} />
            </button>
          ))}
          {EMOJIS.map((e) => (
            <button key={e} type="button" aria-pressed={e === emoji} onClick={() => setEmoji(e)}>
              {e}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
