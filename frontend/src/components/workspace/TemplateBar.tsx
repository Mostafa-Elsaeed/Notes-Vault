"use client";

// Above an open template: puts in what is filled in later, so that nobody has to know how that is written.

import { CalendarDays, ChevronDown, Clock, Eye, FilePlus, LayoutTemplate, PencilLine, Type } from "@/components/ui/appIcons";
import { useMemo } from "react";
import { editorViews } from "@/lib/plugins/editors";
import { DATES, fillTemplate, setPeriodTemplate } from "@/lib/templates";
import { isSameOrInside, key, stem } from "@/lib/vault/paths";
import { newFromTemplate, usePeriodTemplate, useTemplateFolder, useTemplateSettings } from "./TemplateDialogs";
import { type Leaf, useWorkspace } from "./WorkspaceContext";

/** How a note from this template looks today; null when the note is not a template. */
export function useTemplateSample(path: string): ((text: string) => string) | null {
  const { vault } = useWorkspace();
  const folder = useTemplateFolder(vault);
  const settings = useTemplateSettings();
  const isOne = folder !== null && isSameOrInside(path, folder) && vault.lockOf(path) === null;
  return useMemo(() => (isOne ? (text) => fillTemplate(text, stem(path), new Date(), settings) : null), [isOne, path, settings]);
}

export function TemplateBar({ leaf, path, sample }: { leaf: Leaf; path: string; sample: (text: string) => string }) {
  const ws = useWorkspace();
  const daily = usePeriodTemplate("day");
  const isDaily = daily !== null && key(daily) === key(path);
  const writing = leaf.mode === "source";

  const insert = (code: string) => {
    const view = editorViews.get(leaf.id);
    if (!view) return;
    view.dispatch(view.state.replaceSelection(code), { userEvent: "input", scrollIntoView: true });
    view.focus();
  };
  const chooseDate = (e: React.MouseEvent<HTMLElement>) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    ws.showMenu({ clientX: left, clientY: bottom + 4 }, DATES.map((d) => ({ title: d.name, note: sample(d.code), onClick: () => insert(d.code) })), "Insert a date");
  };
  const run = (work: () => Promise<unknown>) => void work().catch((error) => ws.notice((error as Error).message));
  // The text field keeps the cursor, and a phone its keyboard.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="template-bar" role="toolbar" aria-label="Template">
      {writing ? (
        <div className="template-insert">
          <span>Insert</span>
          <button className="task-chip" title="The name of the new note" onMouseDown={keepFocus} onClick={() => insert("{{title}}")}>
            <Type size={14} /> Name
          </button>
          <button
            className="task-chip"
            title="The day of the new note"
            onMouseDown={keepFocus}
            onClick={chooseDate}
          >
            <CalendarDays size={14} /> Date <ChevronDown size={14} />
          </button>
          <button className="task-chip" title="The time when the note is made" onMouseDown={keepFocus} onClick={() => insert("{{time}}")}>
            <Clock size={14} /> Time
          </button>
        </div>
      ) : (
        <div className="template-insert">
          <LayoutTemplate size={16} />
          <span>This is how a new note looks today</span>
        </div>
      )}
      <div className="template-actions">
        <button className="task-chip" onClick={() => ws.setMode(leaf.id, writing ? "preview" : "source")}>
          {writing ? <Eye size={14} /> : <PencilLine size={14} />} {writing ? "Preview" : "Edit"}
        </button>
        <button className={`task-chip${isDaily ? " is-on" : ""}`} aria-pressed={isDaily} title="New daily notes start with this template" onClick={() => run(() => setPeriodTemplate(ws.vault, "day", isDaily ? null : path))}>
          <CalendarDays size={14} /> For daily notes
        </button>
        <button
          className="task-chip is-main"
          title="New note from this template"
          onClick={() =>
            run(async () => {
              await ws.saves.flush(path);
              newFromTemplate(undefined, path);
            })
          }
        >
          <FilePlus size={14} /> Use
        </button>
      </div>
    </div>
  );
}
