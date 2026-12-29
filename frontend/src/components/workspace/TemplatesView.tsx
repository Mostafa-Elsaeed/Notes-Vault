"use client";

// The page with all templates: how a note from each will look, and examples to start with.

import { CalendarDays, Copy, FilePlus, MoreVertical, Pencil, PencilLine, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { FRONTMATTER } from "@/lib/ai";
import { renderMarkdown } from "@/lib/markdown";
import { fillTemplate, setDailyTemplate, STARTERS, type TemplateSettings } from "@/lib/templates";
import { key, stem } from "@/lib/vault/paths";
import { addTemplate, newFromTemplate, nameAndAddTemplate, useDailyTemplate, useTemplates } from "./TemplateDialogs";
import { useWorkspace } from "./WorkspaceContext";

export function TemplatesView() {
  const ws = useWorkspace();
  const { vault } = ws;
  const { templates, settings } = useTemplates();
  const daily = useDailyTemplate();
  const names = new Set(templates.map((t) => key(t.name)));
  const examples = STARTERS.filter((s) => !names.has(key(s.name)));

  const setDaily = (path: string | null) => void setDailyTemplate(vault, path).catch((error) => ws.notice((error as Error).message));
  const menu = (e: React.MouseEvent, path: string, name: string) =>
    ws.showMenu(
      e,
      [
        { title: "Edit", icon: <PencilLine size={16} />, onClick: () => ws.openFile(path) },
        path === daily
          ? { title: "Stop using for daily notes", icon: <CalendarDays size={16} />, onClick: () => setDaily(null) }
          : { title: "Use for daily notes", icon: <CalendarDays size={16} />, onClick: () => setDaily(path) },
        { separator: true },
        { title: "Rename…", icon: <Pencil size={16} />, onClick: () => ws.renameEntry(path) },
        { title: "Make a copy", icon: <Copy size={16} />, onClick: () => void ws.copyEntry(path) },
        { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => void ws.deleteEntries([path]) },
      ],
      name,
    );

  return (
    <div className="tasks-view templates-view">
      <header>
        <p>
          In any note, type <code>#</code> and the name of a template to insert it.
        </p>
        <button className="mod-cta" onClick={() => void nameAndAddTemplate(ws, settings.folder)}>
          <Plus size={16} /> New template
        </button>
      </header>
      {templates.length > 0 && (
        <section aria-label="Your templates">
          <h2>Your templates</h2>
          <div className="template-cards">
            {templates.map((t) => (
              <Card key={t.path} name={t.name} text={vault.cachedRead(t.path) ?? ""} settings={settings} label={`Edit ${t.name}`} onOpen={() => ws.openFile(t.path)} badge={t.path === daily && "Daily notes"}>
                <button title="New note from this template" onClick={() => newFromTemplate(undefined, t.path)}>
                  <FilePlus size={16} /> Use
                </button>
                <button className="clickable-icon" aria-label={`More for ${t.name}`} onClick={(e) => menu(e, t.path, t.name)}>
                  <MoreVertical size={16} />
                </button>
              </Card>
            ))}
          </div>
        </section>
      )}
      {examples.length > 0 && (
        <section aria-label="Examples">
          <h2>Start with an example</h2>
          <div className="template-cards">
            {examples.map((s) => {
              const add = () => void addTemplate(ws, settings.folder, s.name, s.text);
              return (
                <Card key={s.name} name={s.name} text={s.text} settings={settings} label={`Add ${s.name}`} onOpen={add} note={s.note}>
                  <button onClick={add}>
                    <Plus size={16} /> Add
                  </button>
                </Card>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

interface CardProps {
  name: string;
  text: string;
  settings: TemplateSettings;
  /** What a click on the picture does. */
  label: string;
  onOpen: () => void;
  badge?: string | false;
  note?: string;
  children: ReactNode;
}

function Card({ name, text, settings, label, onOpen, badge, note, children }: CardProps) {
  const { vault } = useWorkspace();
  const html = useMemo(() => renderMarkdown(fillTemplate(text, stem(name), new Date(), settings).replace(FRONTMATTER, ""), "", vault), [text, name, settings, vault]);
  return (
    <article className="template-card">
      <button className="template-paper" aria-label={label} title={label} onClick={onOpen}>
        {/* Only a picture of the note: nothing in it can be used. */}
        <div className="markdown-rendered" dir="auto" inert dangerouslySetInnerHTML={{ __html: html }} />
        {!html.trim() && <span>Empty</span>}
      </button>
      <h3 dir="auto">{name}</h3>
      {badge && (
        <span className="template-badge">
          <CalendarDays size={12} /> {badge}
        </span>
      )}
      {note && <p>{note}</p>}
      <footer>{children}</footer>
    </article>
  );
}
