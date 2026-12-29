"use client";

// Settings → Symbols: what can be written in notes and tasks. Only to look things up.

import { useMemo } from "react";
import { useFeature } from "@/lib/features";
import { renderMarkdown } from "@/lib/markdown";
import { useScreen } from "@/lib/screen";
import { type GuideEntry, MARKDOWN_GUIDE, TASK_GUIDE } from "@/lib/symbolGuide";
import { tagsOf } from "@/lib/tasks/format";
import { parseQuick } from "@/lib/tasks/quick";
import { TaskChips } from "./TaskAdd";
import { useWorkspace } from "./WorkspaceContext";

function Entry({ write, what, children }: GuideEntry & { children: React.ReactNode }) {
  return (
    <tr>
      <td>
        <pre>{write}</pre>
      </td>
      {/* Links and boxes in it are only a picture of them. */}
      <td inert>{children}</td>
      <td>{what}</td>
    </tr>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {note && <p className="setting-item-description">{note}</p>}
      <table>
        <thead>
          <tr>
            <th>You write</th>
            <th>It looks like</th>
            <th>What it is</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </section>
  );
}

function Rendered({ source }: { source: string }) {
  const { vault } = useWorkspace();
  const html = useMemo(() => renderMarkdown(source, "", vault), [source, vault]);
  return <div className="markdown-rendered" dangerouslySetInnerHTML={{ __html: html }} />;
}

function Understood({ text }: { text: string }) {
  const quick = parseQuick(text, new Date(), { symbolsOnly: true });
  return (
    <div className="task-add-marks">
      <TaskChips {...quick} tags={tagsOf(quick.title)} />
    </div>
  );
}

export function SymbolGuide() {
  const tasksOn = useFeature("tasks");
  const phone = useScreen() === "phone";
  return (
    <div className={`symbol-guide${phone ? " is-phone" : ""}`}>
      <p className="setting-item-description">All that you can write in a note. This page is only to look things up.</p>
      {tasksOn && (
        <Group title="Tasks" note="In the line of any task, such as - [ ] Call mom @today 6pm ^20m !high ~Home, and in the field for a new task. In a note, they take effect when you leave the line.">
          {TASK_GUIDE.map((entry) => (
            <Entry key={entry.write} {...entry}>
              <Understood text={entry.write} />
            </Entry>
          ))}
        </Group>
      )}
      {MARKDOWN_GUIDE.map(({ title, entries }) => (
        <Group key={title} title={title}>
          {entries.map((entry) => (
            <Entry key={entry.write} {...entry}>
              <Rendered source={entry.write} />
            </Entry>
          ))}
        </Group>
      ))}
    </div>
  );
}
