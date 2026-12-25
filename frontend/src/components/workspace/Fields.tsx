"use client";

import { LayoutList, Star } from "lucide-react";
import { useId } from "react";
import { dayOf, onDay, setProperty, textOf, type Value, valueOf } from "@/lib/supertags/properties";
import { type Field, hasTag } from "@/lib/supertags/schema";
import { useSupertags } from "@/lib/supertags/store";
import { isImage } from "@/lib/vault/paths";
import { editNote } from "@/lib/voice/jobs";
import { useVaultSnapshot } from "./hooks";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

/** Changes a field of a note, on top of what is being typed in it. */
export async function setField({ vault, saves, notice }: Pick<Workspace, "vault" | "saves" | "notice">, path: string, name: string, value: Value) {
  try {
    await editNote(vault, saves, path, (text) => {
      const next = setProperty(text, name, value);
      return next === text ? null : next;
    });
  } catch (e) {
    notice(`"${name}" could not be saved: ${(e as Error).message}`);
  }
}

/** Where the value of a field is typed or chosen. Text counts when the cursor leaves it, or with Enter. */
export function FieldInput({ field, value, onChange, label }: { field: Field; value: Value; onChange: (value: Value) => void; label: string }) {
  const { vault } = useWorkspace();
  const list = useId();

  if (field.type === "checkbox") return <input type="checkbox" className="field-check" aria-label={label} checked={value === true} onChange={(e) => onChange(e.target.checked)} />;

  if (field.type === "rating") {
    const stars = typeof value === "number" ? value : 0;
    return (
      <span className="field-stars" role="group" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-label={`${n} of 5`} aria-pressed={stars === n} className={n <= stars ? "is-on" : ""} onClick={() => onChange(n === stars ? null : n)}>
            <Star size={15} />
          </button>
        ))}
      </span>
    );
  }

  const text = textOf(value);
  if (field.type === "select") {
    const options = [...new Set(field.options ?? [])];
    // As it is written in the note, also when it is none of the choices.
    const known = options.find((o) => o.toLowerCase() === text.toLowerCase());
    if (text && !known) options.push(text);
    return (
      <select className={text ? "" : "is-empty"} aria-label={label} value={known ?? text} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Empty</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }

  if (field.type === "date" && (!text || dayOf(value))) {
    return <input type="date" className={text ? "" : "is-empty"} aria-label={label} value={dayOf(value) ?? ""} onChange={(e) => onChange(onDay(value, e.target.value))} />;
  }

  const read = (typed: string): Value => {
    if (field.type === "list") return typed.split(",").map((v) => v.trim()).filter(Boolean);
    if (field.type === "number" && typed.trim() && Number.isFinite(Number(typed))) return Number(typed);
    return typed.trim() || null;
  };
  const picture = field.type === "image";
  return (
    <>
      <input
        // Shows what another device or the editor has changed.
        key={text}
        dir="auto"
        aria-label={label}
        defaultValue={text}
        inputMode={field.type === "number" ? "decimal" : undefined}
        placeholder={field.type === "list" ? "Empty (a, b, c)" : picture ? "Empty (picture or address)" : "Empty"}
        list={picture ? list : undefined}
        spellCheck={false}
        onBlur={(e) => e.target.value !== text && onChange(read(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.value = text;
          if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
        }}
      />
      {picture && (
        <datalist id={list}>
          {vault
            .getFiles()
            .filter((f) => isImage(f.path))
            .slice(0, 300)
            .map((f) => (
              <option key={f.path} value={`[[${vault.linkText(f.path, "")}]]`} />
            ))}
        </datalist>
      )}
    </>
  );
}

/** The fields that a note has because of its supertags. An empty one is not in the note until something is put in. */
export function NoteFields({ path }: { path: string }) {
  const ws = useWorkspace();
  useVaultSnapshot(ws.vault);
  const all = useSupertags(ws.vault);
  const meta = ws.vault.getFileCache(path);
  const mine = all.filter((s) => s.fields.length && hasTag(meta, s.tag));
  if (!mine.length) return null;
  const seen = new Set<string>();
  return (
    <div className="note-fields">
      {mine.map((supertag) => (
        <section key={supertag.tag} aria-label={`Fields of #${supertag.tag}`}>
          <button className="note-fields-tag" title="Open the view of all notes with this tag" onClick={() => ws.openTag(supertag.tag)}>
            <LayoutList size={14} /> #{supertag.tag}
          </button>
          {supertag.fields
            // Two tags can share a field.
            .filter((f) => !seen.has(f.name.toLowerCase()) && seen.add(f.name.toLowerCase()))
            .map((field) => (
              <div key={field.name} className="note-field">
                <span className="note-field-name" dir="auto">
                  {field.name}
                </span>
                <FieldInput field={field} label={field.name} value={valueOf(field, meta?.frontmatter)} onChange={(value) => void setField(ws, path, field.name, value)} />
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}
