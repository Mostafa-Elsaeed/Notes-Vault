"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { cleanTag, type Field, FIELD_TYPES, fieldProblem, type FieldType, type Supertag, tagProblem, TEMPLATES } from "@/lib/supertags/schema";
import { removeSupertag, saveSupertag, useSupertags } from "@/lib/supertags/store";
import { Modal } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

type Row = { id: number; name: string; type: FieldType; options: string };
let nextId = 0;
const toRow = (f: Field): Row => ({ id: nextId++, name: f.name, type: f.type, options: (f.options ?? []).join(", ") });
const toField = ({ name, type, options }: Row): Field => ({
  name: name.trim(),
  type,
  ...(type === "select" ? { options: [...new Set(options.split(",").map((o) => o.trim()).filter(Boolean))] } : {}),
});

/** Which fields the notes with a tag have. @param tag null for a new one */
export function SupertagDialog({ tag, onClose }: { tag: string | null; onClose: () => void }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const all = useSupertags(vault);
  const [before] = useState(() => all.find((s) => s.tag.toLowerCase() === tag?.toLowerCase()));
  const [name, setName] = useState(tag ?? "");
  const [folder, setFolder] = useState(before?.folder ?? "");
  const [rows, setRows] = useState<Row[]>(() => (before ? before.fields.map(toRow) : []));
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const edit = (id: number, change: Partial<Row>) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const move = (at: number, by: 1 | -1) =>
    setRows((r) => {
      const next = [...r];
      [next[at], next[at + by]] = [next[at + by], next[at]];
      return next;
    });

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      onClose();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  };

  const save = () => {
    const supertag: Supertag = { tag: cleanTag(name), folder, fields: rows.map(toField) };
    const names = supertag.fields.map((f) => f.name.toLowerCase());
    const twice = supertag.fields.find((f, i) => names.indexOf(f.name.toLowerCase()) !== i);
    const taken = !tag && all.some((s) => s.tag.toLowerCase() === supertag.tag.toLowerCase());
    const noChoice = supertag.fields.find((f) => f.type === "select" && !f.options!.length);
    const wrong =
      tagProblem(supertag.tag) ??
      supertag.fields.map((f) => fieldProblem(f.name)).find(Boolean) ??
      (twice ? `There are two fields with the name "${twice.name}".` : null) ??
      (noChoice ? `Enter the choices of "${noChoice.name}", with commas between them.` : null) ??
      (taken ? `#${supertag.tag} is a supertag already.` : null);
    if (wrong) return setProblem(wrong);
    void run(async () => {
      await saveSupertag(vault, supertag);
      if (!before) ws.openTag(supertag.tag);
    });
  };

  const remove = async () => {
    if (await ws.askConfirm("Remove supertag", `#${tag} becomes a normal tag again. Your notes keep the tag and everything in their fields.`, "Remove")) await run(() => removeSupertag(vault, tag!));
  };

  const folders = vault
    .getVisibleEntries()
    .filter((e) => e.kind === "folder" && !vault.lockOf(e.path))
    .map((e) => e.path)
    .sort((a, b) => a.localeCompare(b));

  return (
    <Modal title={tag ? `Fields of #${tag}` : "New supertag"} onClose={onClose} className="supertag-dialog">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) save();
        }}
      >
        {!tag && (
          <>
            <p className="modal-message">Every note with this tag gets the same fields, and views that show all of them together.</p>
            <div className="supertag-templates">
              {TEMPLATES.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => {
                    setName(t.tag);
                    setRows(t.fields.map(toRow));
                    setProblem("");
                  }}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <label className="supertag-line">
              <span>Tag</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="#recipe" autoFocus dir="auto" spellCheck={false} />
            </label>
          </>
        )}
        <div className="supertag-rows">
          {rows.map((row, i) => (
            <div key={row.id} className="supertag-row" role="group" aria-label={row.name || "New field"}>
              <input value={row.name} aria-label="Name of the field" placeholder="Name" dir="auto" spellCheck={false} autoFocus={!row.name && !!rows.length && i === rows.length - 1} onChange={(e) => edit(row.id, { name: e.target.value })} />
              <select className="dropdown" aria-label="Kind of field" value={row.type} onChange={(e) => edit(row.id, { type: e.target.value as FieldType })}>
                {Object.entries(FIELD_TYPES).map(([type, label]) => (
                  <option key={type} value={type}>
                    {label}
                  </option>
                ))}
              </select>
              <button type="button" className="clickable-icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUp size={16} />
              </button>
              <button type="button" className="clickable-icon" aria-label="Move down" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown size={16} />
              </button>
              <button type="button" className="clickable-icon" aria-label="Remove field" onClick={() => setRows((r) => r.filter((x) => x.id !== row.id))}>
                <Trash2 size={16} />
              </button>
              {row.type === "select" && (
                <input className="supertag-options" value={row.options} aria-label="Choices" placeholder="Choices, with commas: To do, Doing, Done" dir="auto" onChange={(e) => edit(row.id, { options: e.target.value })} />
              )}
            </div>
          ))}
          <button type="button" className="supertag-add" onClick={() => setRows((r) => [...r, toRow({ name: "", type: "text" })])}>
            <Plus size={16} /> Add a field
          </button>
        </div>
        <label className="supertag-line">
          <span>New notes go to</span>
          <select className="dropdown" value={folder} onChange={(e) => setFolder(e.target.value)}>
            <option value="">Top of the vault</option>
            {folder && !folders.includes(folder) && <option>{folder}</option>}
            {folders.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        {before && <p className="setting-item-description">When you rename or remove a field, notes keep what they have under its old name.</p>}
        {problem && <p className="setting-error" role="alert">{problem}</p>}
        <div className="modal-button-container">
          <button type="submit" className="mod-cta" disabled={busy}>
            Save
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          {before && (
            <button type="button" className="mod-warning supertag-remove" disabled={busy} onClick={() => void remove()}>
              Remove supertag
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
