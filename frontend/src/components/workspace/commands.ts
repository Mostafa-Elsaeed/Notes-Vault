"use client";

// Commands for what else can only be reached with a button or a menu, so that everything can have a shortcut.

import { useMemo } from "react";
import { insertLink, setHeading, toggleList, toggleMark, toggleQuote, toggleTask } from "@/components/editor/markdownFormat";
import type { EditorView } from "@codemirror/view";
import { isBoard } from "@/lib/board/file";
import { isPdf } from "@/lib/cite/place";
import { toggleMissed } from "./Missed";
import { hasTasks, isAllowed, isOn } from "@/lib/features";
import { editorViews } from "@/lib/plugins/editors";
import { insertTable } from "@/components/editor/tables";
import { getSettings, updateSettings } from "@/lib/settings";
import { currentOrder, saveOrder, swapSides } from "@/lib/tools";
import { isMarkdown, parentOf, stem } from "@/lib/vault/paths";
import { moveTo } from "@/lib/arrange";
import { toggleCalendar } from "@/lib/calendar/open";
import { hasOwnCalendars } from "@/lib/calendar/feeds";
import { openPeriodNote } from "./Calendar";
import { askForEvent } from "./EventDialogs";
import { toggleHidden } from "./FolderSettings";
import { startOrPause } from "./FocusTimer";
import { openHabits } from "./HabitsPage";
import { askForTask, openTasks } from "./TaskDialogs";
import { choosePeriodTemplate, insertTemplate, newFromTemplate, openTemplates, saveAsTemplate } from "./TemplateDialogs";
import { ADMIN_SECTIONS, sectionsOf } from "./settingsSections";
import { focusOpened } from "./tiling";
import type { Command, Layout, Panel, ViewMode, Workspace } from "./WorkspaceContext";

/** Whether the cursor is in the text of a note. */
const writing = () => !!document.activeElement?.closest(".workspace-leaf .cm-content");

export const swapLayout = (l: Layout): Layout => ({ ...l, leftTab: l.rightTab, rightTab: l.leftTab, leftOpen: l.rightOpen, rightOpen: l.leftOpen, leftWidth: l.rightWidth, rightWidth: l.leftWidth });

/** The workspace with these commands added, before those of plugins. */
export function useMoreCommands(ws: Workspace, showPanel: (l: Layout, panel: Panel) => Layout): Workspace {
  return useMemo(() => {
    const more = moreCommands(ws, (panel) => ws.setLayout((l) => showPanel(l, panel)));
    const own = ws.commands.filter((c) => !c.fromPlugin);
    return { ...ws, commands: [...own, ...more, ...ws.commands.filter((c) => c.fromPlugin)] };
  }, [ws, showPanel]);
}

function moreCommands(ws: Workspace, showPanel: (panel: Panel) => void): Command[] {
  const path = () => ws.activeLeaf.path ?? "";
  const hasFile = () => ws.vault.getEntry(path())?.kind === "file";
  const editor = () => editorViews.get(ws.activeLeaf.id);
  const canWrite = () => ws.activeLeaf.mode === "source" && isMarkdown(path()) && !!editor();
  // These change the text at the cursor of the note, which is somewhere else while a cell is written in.
  const inText = () => canWrite() && !document.activeElement?.closest(".cm-table");
  const isNote = () => isMarkdown(path());
  /** To read or to edit, and then one can go on with the keyboard. */
  const show = (mode: ViewMode) => {
    ws.setMode(ws.activeLeaf.id, mode);
    focusOpened();
  };
  const write = (id: string, name: string, run: (view: EditorView) => void, keys?: string[]): Command => ({
    id: `editor:${id}`,
    name: `Text: ${name}`,
    keys,
    when: writing,
    whenText: "While writing in a note",
    available: inText,
    run: () => {
      const view = editor();
      if (!view) return;
      run(view);
      view.focus();
    },
  });
  const step = (by: number) => {
    const { leaves, activeId } = ws.layout;
    const at = leaves.findIndex((l) => l.id === activeId);
    ws.setActiveLeaf(leaves[(at + by + leaves.length) % leaves.length].id);
  };
  const moveTab = (by: number) =>
    ws.setLayout((l) => {
      const next = l.leaves[l.leaves.findIndex((x) => x.id === l.activeId) + by];
      return next ? { ...l, leaves: moveTo(l.leaves, l.activeId, next.id) } : l;
    });
  const asPdf = (which: 0 | 1) => ws.pdfItems(path())[which]?.onClick?.();
  const canPdf = () => isOn("pdfExport") && hasFile() && (isBoard(path()) || isPdf(path()));
  const size = (by: number) => updateSettings({ fontSize: Math.min(30, Math.max(10, getSettings().fontSize + by)) });

  // Alt, so that the browser keeps its own keys with Ctrl. Bold and italic are the same in every editor.
  return [
    write("bold", "Bold", (v) => toggleMark(v, "**"), ["Mod+B"]),
    write("italic", "Italic", (v) => toggleMark(v, "*"), ["Mod+I"]),
    write("strike", "Strikethrough", (v) => toggleMark(v, "~~"), ["Alt+Shift+X"]),
    write("highlight", "Highlight", (v) => toggleMark(v, "=="), ["Alt+Y"]),
    write("code", "Code within a line", (v) => toggleMark(v, "`"), ["Alt+C"]),
    write("link", "Link", insertLink, ["Alt+U"]),
    write("task", "Task, done or open", toggleTask, ["Alt+X"]),
    write("bullets", "Bullet list", (v) => toggleList(v, "bullet"), ["Alt+."]),
    write("numbers", "Numbered list", (v) => toggleList(v, "number"), ["Alt+Shift+."]),
    write("quote", "Quote", toggleQuote, ["Alt+'"]),
    ...[1, 2, 3, 4, 5, 6].map((n) => write(`heading-${n}`, `Heading ${n}`, (v) => setHeading(v, n), [`Mod+Alt+${n}`])),
    write("heading-0", "No heading", (v) => setHeading(v, 0), ["Mod+Alt+0"]),

    {
      id: "editor:table",
      name: "Text: Insert table",
      keys: ["Alt+G"],
      when: writing,
      whenText: "While writing in a note",
      available: () => isOn("tables") && inText(),
      run: () => editor() && insertTable(editor()!),
    },

    { id: "view:edit", name: "Note: Edit it", keys: ["Alt+E"], run: () => show("source"), available: isNote },
    { id: "view:read", name: "Note: Read it", keys: ["Alt+R"], run: () => show("preview"), available: isNote },
    { id: "markdown:toggle-preview", name: "Note: Switch between reading and editing", run: () => show(ws.activeLeaf.mode === "source" ? "preview" : "source"), available: isNote },
    { id: "file-explorer:toggle-hidden", name: "Files: Show or hide the hidden folders", keys: ["Alt+Shift+V"], run: () => toggleHidden(ws) },
    { id: "app:toggle-left-sidebar", name: "Sidebars: Open or close the left one", keys: ["Alt+V"], run: () => ws.setLayout((l) => ({ ...l, leftOpen: !l.leftOpen })) },
    { id: "app:toggle-right-sidebar", name: "Sidebars: Open or close the right one", keys: ["Alt+M"], run: () => ws.setLayout((l) => ({ ...l, rightOpen: !l.rightOpen })) },
    {
      // Its id is from when it was a part of the tiles: the keys that someone chose for it stay.
      id: "tiles:bars",
      name: "Sidebars: Open or close both",
      keys: ["Alt+B"],
      run: () =>
        ws.setLayout((l) => {
          const open = !(l.leftOpen && l.rightOpen);
          return { ...l, leftOpen: open, rightOpen: open };
        }),
    },

    { id: "workspace:next-tab", name: "Next tab", keys: ["Alt+]"], repeats: true, run: () => step(1) },
    { id: "workspace:previous-tab", name: "Previous tab", keys: ["Alt+["], repeats: true, run: () => step(-1) },
    { id: "workspace:tab-right", name: "Move tab to the right", keys: ["Alt+Shift+]"], repeats: true, run: () => moveTab(1), available: () => ws.layout.leaves.length > 1 },
    { id: "workspace:tab-left", name: "Move tab to the left", keys: ["Alt+Shift+["], repeats: true, run: () => moveTab(-1), available: () => ws.layout.leaves.length > 1 },
    {
      id: "workspace:close-others",
      name: "Close all other tabs",
      run: () => ws.setLayout((l) => ({ ...l, leaves: l.leaves.filter((x) => x.id === l.activeId), tiles: undefined })),
    },
    { id: "calendar:toggle", name: "Calendar: Open or close", keys: ["Alt+Shift+C"], run: toggleCalendar, available: () => isOn("calendar") },
    { id: "calendar:today", name: "Calendar: Open today's daily note", run: () => void openPeriodNote(ws, "day", new Date()), available: () => isAllowed("calendar") },
    { id: "calendar:event", name: "Calendar: New event", run: () => askForEvent(), available: hasOwnCalendars },
    { id: "calendar:month", name: "Calendar: Open this month's note", run: () => void openPeriodNote(ws, "month", new Date()), available: () => isAllowed("calendar") },
    { id: "tasks:open", name: "Tasks: Show all tasks", keys: ["Alt+Shift+T"], run: () => openTasks(ws), available: () => isOn("tasks") },
    { id: "tasks:board", name: "Tasks: Show as a board", run: () => openTasks(ws, "board"), available: () => isOn("tasks") },
    { id: "tasks:matrix", name: "Tasks: Show as a matrix", run: () => openTasks(ws, "matrix"), available: () => isOn("tasks") },
    { id: "tasks:calendar", name: "Tasks: Show as a calendar", run: () => openTasks(ws, "calendar"), available: () => isOn("tasks") },
    // Its id is from when it was a part of the tasks: the keys that someone chose for it stay.
    { id: "tasks:habits", name: "Habits: Show all habits", keys: ["Alt+Shift+H"], run: () => openHabits(ws), available: () => isOn("habits") },
    { id: "tasks:add", name: "Tasks: New task", keys: ["Alt+A"], run: () => askForTask(), available: () => isOn("tasks") },
    { id: "tasks:focus", name: "Focus timer: Start or pause", keys: ["Alt+Shift+P"], run: () => startOrPause(ws), available: () => hasTasks() && isOn("focus") },
    { id: "tasks:missed", name: "Tasks and habits: Show what was missed", keys: ["Alt+Shift+B"], run: toggleMissed, available: () => isOn("missed") && hasTasks() },
    { id: "templates:new", name: "Templates: New note from a template", keys: ["Alt+Shift+N"], run: () => newFromTemplate(), available: () => isOn("templates") },
    { id: "templates:insert", name: "Templates: Insert a template into this note", keys: ["Alt+Shift+I"], run: insertTemplate, available: () => isOn("templates") && canWrite() },
    { id: "templates:open", name: "Templates: Show all templates", keys: ["Alt+Shift+M"], run: () => openTemplates(ws), available: () => isOn("templates") },
    { id: "templates:save", name: "Templates: Save this note as a template", run: () => void saveAsTemplate(ws, path()), available: () => isOn("templates") && isMarkdown(path()) && ws.vault.exists(path()) && ws.vault.lockOf(path()) === null },
    { id: "templates:daily", name: "Templates: Choose the one for daily notes", run: () => choosePeriodTemplate("day"), available: () => isOn("templates") },
    { id: "templates:monthly", name: "Templates: Choose the one for monthly notes", run: () => choosePeriodTemplate("month"), available: () => isOn("templates") },
    { id: "file-explorer:new-folder", name: "Create new folder", run: () => void ws.newFolder(parentOf(path())) },
    { id: "file:move", name: "Move current file to a folder", run: () => void ws.moveEntries([path()]), available: hasFile },
    { id: "file:copy", name: "Make a copy of the current file", run: () => void ws.copyEntry(path()), available: hasFile },
    { id: "file:download", name: "Download current file", run: () => void ws.download(path()), available: hasFile },
    {
      id: "publish:share-folder",
      name: "Share the folder of the current file to web",
      run: () => ws.setNoteTool({ kind: "share", path: parentOf(path()) }),
      available: () => isOn("sharing") && parentOf(path()) !== "" && ws.vault.lockOf(path()) === null,
    },
    { id: "file:upload", name: "Upload attachment", run: () => upload(ws) },
    { id: "file:copy-path", name: "Copy path of the current file", run: () => void navigator.clipboard.writeText(path()), available: hasFile },
    { id: "file:find", name: "Find the current file's name in the vault", run: () => ws.showSearch(stem(path())), available: hasFile },
    { id: "pdf:download", name: "Download whiteboard or PDF with handwriting as PDF", run: () => asPdf(0), available: canPdf },
    { id: "pdf:save", name: "Save whiteboard or PDF with handwriting as PDF in the vault", run: () => asPdf(1), available: canPdf },
    { id: "outgoing:open", name: "Outgoing links: Show outgoing links", run: () => showPanel("outgoing") },
    { id: "view:larger", name: "Larger text", repeats: true, run: () => size(1) },
    { id: "view:smaller", name: "Smaller text", repeats: true, run: () => size(-1) },
    { id: "view:readable", name: "Toggle readable line length", run: () => updateSettings({ readableLineLength: !getSettings().readableLineLength }) },
    { id: "view:live-preview", name: "Toggle live preview", run: () => updateSettings({ livePreview: !getSettings().livePreview }) },
    {
      id: "app:swap-sides",
      name: "Swap the left and right side",
      available: () => isOn("arrangeTools"),
      run: () => {
        saveOrder(swapSides(currentOrder()));
        ws.setLayout(swapLayout);
      },
    },
    { id: "view:inline-title", name: "Toggle the title above a note", run: () => updateSettings({ showInlineTitle: !getSettings().showInlineTitle }) },
    { id: "app:cheat-sheet", name: "Toggle the list of shortcuts while Alt is held", run: () => updateSettings({ cheatSheet: !getSettings().cheatSheet }) },
    ...[...sectionsOf(), ...(ws.isAdmin ? ADMIN_SECTIONS : [])].map(({ id, label }) => ({
      id: `settings:${id}`,
      name: `${id.startsWith("admin-") ? "Server settings" : "Settings"}: ${label}`,
      keys: id === "shortcuts" ? ["Alt+Shift+,"] : undefined,
      available: () => id.startsWith("admin-") || sectionsOf().some((s) => s.id === id),
      run: () => ws.openSettings(id),
    })),
    ...ws.vaults
      .filter((v) => v.id !== ws.vault.id)
      .map((v) => ({ id: `vault:open:${v.id}`, name: `Vault: Open ${v.name}`, run: () => ws.switchVault(v.id) })),
  ];
}

function upload(ws: Workspace) {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.onchange = async () => {
    const folder = parentOf(ws.activeLeaf.path ?? "");
    for (const file of input.files ?? []) {
      try {
        const { path } = await ws.vault.upload(folder, file);
        ws.notice(`Uploaded "${path}".`);
      } catch (error) {
        ws.notice((error as Error).message);
      }
    }
  };
  input.click();
}
