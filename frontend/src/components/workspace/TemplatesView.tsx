"use client";

// The page with all templates: how a note from each will look, and examples to start with.

import { BookOpen, CalendarDays, CalendarRange, CookingPot, Copy, FilePlus, FileText, GraduationCap, MoreVertical, Pencil, PencilLine, Plane, Plus, Sun, Target, Trash2, Users } from "@/components/ui/appIcons";
import { type ReactNode, useMemo } from "react";
import { FRONTMATTER } from "@/lib/ai";
import { renderMarkdown } from "@/lib/markdown";
import { type Period, PERIODS } from "@/lib/periodNotes";
import { fillTemplate, setPeriodTemplate, type TemplateSettings } from "@/lib/templates";
import { EXAMPLES, type ExampleIcon, lookOf } from "@/lib/templateExamples";
import { key, stem } from "@/lib/vault/paths";
import { addTemplate, newFromTemplate, nameAndAddTemplate, usePeriodTemplate, useTemplates } from "./TemplateDialogs";
import { useWorkspace } from "./WorkspaceContext";

const ICONS: Record<ExampleIcon, ReactNode> = {
  day: <Sun size={16} />,
  meeting: <Users size={16} />,
  week: <CalendarRange size={16} />,
  month: <CalendarDays size={16} />,
  project: <Target size={16} />,
  book: <BookOpen size={16} />,
  study: <GraduationCap size={16} />,
  trip: <Plane size={16} />,
  recipe: <CookingPot size={16} />,
};

const PERIOD_KEYS = Object.keys(PERIODS) as Period[];
/** "Daily notes", or "Daily and monthly notes". */
const badgeOf = (periods: Period[]) => {
  const words = periods.map((p) => PERIODS[p].word).join(" and ");
  return words && `${words[0].toUpperCase()}${words.slice(1)} notes`;
};

export function TemplatesView() {
  const ws = useWorkspace();
  const { vault } = ws;
  const { templates, settings } = useTemplates();
  const used: Record<Period, string | null> = { day: usePeriodTemplate("day"), month: usePeriodTemplate("month") };
  const periodsOf = (path: string) => PERIOD_KEYS.filter((p) => used[p] === path);
  const names = new Set(templates.map((t) => key(t.name)));
  const examples = EXAMPLES.filter((s) => !names.has(key(s.name)));

  const startWith = (period: Period, path: string | null) => void setPeriodTemplate(vault, period, path).catch((error) => ws.notice((error as Error).message));
  const menu = (e: React.MouseEvent, path: string, name: string) =>
    ws.showMenu(
      e,
      [
        { title: "Edit", icon: <PencilLine size={16} />, onClick: () => ws.openFile(path) },
        ...PERIOD_KEYS.map((p) => ({
          title: `${used[p] === path ? "Stop using" : "Use"} for ${PERIODS[p].word} notes`,
          icon: <CalendarDays size={16} />,
          onClick: () => startWith(p, used[p] === path ? null : path),
        })),
        { separator: true },
        { title: "Rename…", icon: <Pencil size={16} />, onClick: () => ws.renameEntry(path) },
        { title: "Make a copy", icon: <Copy size={16} />, onClick: () => void ws.copyEntry(path) },
        { title: "Delete", icon: <Trash2 size={16} />, danger: true, onClick: () => void ws.deleteEntries([path]) },
      ],
      name,
    );

  return (
    <div className="templates-view">
      <header className="tasks-head">
        <h1>
          Templates <span className="tree-item-flair">{templates.length}</span>
        </h1>
        <button className="mod-cta" onClick={() => void nameAndAddTemplate(ws, settings.folder)}>
          <Plus size={16} /> New template
        </button>
      </header>
      <p>
        In any note, type <code>#</code> and the name of a template to insert it.
      </p>
      {templates.length > 0 && (
        <section aria-label="Your templates">
          <h2>Your templates</h2>
          <div className="template-cards">
            {templates.map((t) => (
              <Card key={t.path} name={t.name} text={vault.cachedRead(t.path) ?? ""} settings={settings} label={`Edit ${t.name}`} onOpen={() => ws.openFile(t.path)} badge={badgeOf(periodsOf(t.path))}>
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
                <Card key={s.name} name={s.name} text={s.picture} settings={settings} label={`Add ${s.name}`} onOpen={add} note={s.note}>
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
  const { icon, color } = lookOf(name);
  return (
    <article className="template-card" data-color={color}>
      <button className="template-paper" aria-label={label} title={label} onClick={onOpen}>
        {/* Only a picture of the note: nothing in it can be used. */}
        <span className="template-sheet">
          <div className="markdown-rendered" dir="auto" inert dangerouslySetInnerHTML={{ __html: html }} />
          {!html.trim() && <span>Empty</span>}
        </span>
      </button>
      <h3>
        <span className="template-icon">{icon ? ICONS[icon] : <FileText size={16} />}</span>
        <span dir="auto">{name}</span>
      </h3>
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
