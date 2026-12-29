"use client";

// The colours of the lists, and the window that makes a list or gives it another name.

import { useMemo, useState } from "react";
import { type Colour, COLOURS, chosenColours, colourOf, saveColour } from "@/lib/tasks/colours";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import { listPath, renameList } from "@/lib/tasks/vault";
import { key, validateName } from "@/lib/vault/paths";
import { useVaultSettings } from "./hooks";
import { useLists } from "./TaskAdd";
import { Modal } from "./ui";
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

/** @param list Null for a new one. */
export function ListDialog({ list, colourOf: colourNow, onSaved, onClose }: { list: string | null; colourOf: ColourOf; onSaved: (name: string) => void; onClose: () => void }) {
  const ws = useWorkspace();
  const lists = useLists();
  const [name, setName] = useState(list ?? "");
  const [picked, setPicked] = useState<Colour | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const text = name.trim();
  // A new list has the colour of its name until one is chosen.
  const colour = picked ?? colourNow(list ?? text);

  const save = async () => {
    const wrong = text.split("/").map(validateName).find(Boolean);
    if (wrong) return setProblem(wrong);
    if (key(text) !== key(list ?? "") && lists.some((l) => key(l) === key(text))) return setProblem(`There is a list "${text}" already.`);
    setBusy(true);
    try {
      if (list === null) await ws.vault.create(listPath(ws.vault, text), "");
      else if (list !== text) await renameList(ws, list, text);
      if (picked || (list !== null && list !== text)) await saveColour(ws.vault, text, colour, list ?? text);
      onSaved(text);
      onClose();
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={list === null ? "New list" : "List"} onClose={onClose}>
      <form
        className="task-list-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (text && !busy) void save();
        }}
      >
        <input className="modal-input" dir="auto" aria-label="Name" placeholder="Name, such as 🏠 Home" autoFocus value={name} onChange={(e) => (setName(e.target.value), setProblem(""))} />
        <div className="task-colours" role="radiogroup" aria-label="Colour">
          {COLOURS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={c === colour} aria-label={c} title={c} onClick={() => setPicked(c)}>
              <Dot colour={c} />
            </button>
          ))}
        </div>
        {problem && <p className="mod-warning" role="alert">{problem}</p>}
        <div className="modal-button-container">
          <button type="submit" className="mod-cta" disabled={!text || busy}>
            {list === null ? "Add list" : "Save"}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
