"use client";

// Commands that ask for something: in the command prompt, they ask there instead of in a window.

import { Copy, ExternalLink, FilePlus, Globe, KeyRound, LayoutTemplate, X } from "@/components/ui/appIcons";
import { isOn, useFeatures } from "@/lib/features";
import { isoDay } from "@/lib/days";
import type { Period } from "@/lib/periodNotes";
import { editorViews } from "@/lib/plugins/editors";
import { copyText, removeShare, saveShare, shareUrl, useShares } from "@/lib/shares";
import { foldersFor, keepLast, readLast } from "@/lib/templateLast";
import { noteFromTemplate, setPeriodTemplate, type Template } from "@/lib/templates";
import { basename, isMarkdown, join, key, parentOf, stem, validateName } from "@/lib/vault/paths";
import type { NoteShare } from "@/lib/api";
import type { Step, Suggestion } from "./PromptBox";
import type { usePromptFiles } from "./promptFiles";
import { insertInto, openTemplates, usePeriodTemplate, useTemplates } from "./TemplateDialogs";
import { useWorkspace } from "./WorkspaceContext";

export function usePromptCommands(files: ReturnType<typeof usePromptFiles>) {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const features = useFeatures();
  const { templates, settings } = useTemplates();
  const periods: Record<Period, string | null> = { day: usePeriodTemplate("day"), month: usePeriodTemplate("month") };
  const share = useShares(vault.id).find((s) => key(s.path) === key(files.active ?? ""));

  const templateRow = (t: Template, more: Partial<Suggestion>): Suggestion => ({ id: `template ${t.path}`, title: t.name, preview: t.path, icon: <LayoutTemplate size={16} />, ...more });
  const none: Suggestion = { id: "no templates", title: "There are no templates yet", note: "Enter shows examples to start with", icon: <LayoutTemplate size={16} />, run: () => openTemplates(ws) };
  const choose = (title: string, rows: (t: Template) => Partial<Suggestion>, before: Suggestion[] = []): Step => ({
    title,
    placeholder: "Which template?",
    items: () => ({ named: templates.length ? [...before, ...templates.map((t) => templateRow(t, rows(t)))] : [none] }),
  });

  /** Its name, with the folder in front when it goes somewhere else than the last one. */
  const nameNote = (template: Template): Step => {
    const day = new Date();
    const usual = readLast(vault).folders?.[template.path] ?? "";
    const folder = foldersFor(vault).includes(usual) ? usual : "";
    return {
      title: template.name,
      placeholder: "Name of the note, or Folder/Name",
      items: (text) => {
        const typed = text.trim();
        const name = typed ? basename(typed) : `${template.name} ${isoDay(day)}`;
        const into = typed.includes("/") ? parentOf(typed) : folder;
        const run = async () => {
          const problem = join(into, name).split("/").map(validateName).find(Boolean);
          if (problem) return ws.notice(problem), false;
          await saves.flush(template.path);
          const path = await noteFromTemplate(vault, template.path, into, name, day);
          keepLast(vault, template.path, into);
          ws.openFile(path);
        };
        return { first: [{ id: "make", title: name, note: into ? `In ${into}` : "At the top of the vault", preview: template.path, icon: <FilePlus size={16} />, group: "Create", isAdding: true, run }], named: [] };
      },
    };
  };
  const insert = (t: Template) => ({
    run: async () => {
      const view = editorViews.get(ws.activeLeaf.id);
      if (!view) throw new Error("Open a note for writing first.");
      await saves.flush(t.path);
      await insertInto(view, vault, t.path, stem(ws.activeLeaf.path ?? ""), settings);
      view.focus();
    },
  });
  const period = (which: Period, title: string): Step => {
    const now = periods[which];
    const row = (path: string | null) => ({ note: path === now ? "Chosen now" : undefined, run: async () => void (await setPeriodTemplate(vault, which, path), ws.notice(path ? `They start with "${stem(path)}" from now on.` : "They start empty from now on.")) });
    return choose(title, (t) => row(t.path), [{ id: "no template", title: "None, an empty note", icon: <X size={16} />, ...row(null) }]);
  };

  const copyLink = async (made: NoteShare) => {
    const url = shareUrl(made);
    // Some browsers only allow it right after a key was pressed.
    await copyText(url).then(() => ws.notice("The link is copied."), () => ws.notice(`The link: ${url}`));
  };
  const sharing = (path: string): Step => {
    const options: Suggestion = { id: "options", title: share ? "All options" : "With a password…", icon: <KeyRound size={16} />, run: () => ws.setNoteTool({ kind: "share", path }) };
    return {
      title: `Share ${stem(path)}`,
      placeholder: "Choose what to do",
      items: () => ({
        named: share
          ? [
              { id: "copy", title: "Copy the link", note: share.hasPassword ? "Opens with the password only" : "Opens for everyone who has it", icon: <Copy size={16} />, run: () => copyLink(share) },
              { id: "visit", title: "Open the page", icon: <ExternalLink size={16} />, run: () => void window.open(shareUrl(share), "_blank", "noopener") },
              options,
              { id: "stop", title: "Stop sharing", note: "The link no longer works then", icon: <X size={16} />, run: async () => void (await removeShare(vault.id, path), ws.notice("The link no longer works.")) },
            ]
          : [
              {
                id: "create",
                title: "Create a link and copy it",
                note: "Everyone who has it can read this note as it is now and later, with its images",
                icon: <Globe size={16} />,
                run: async () => {
                  await saves.flush(path);
                  await copyLink(await saveShare(vault.id, path));
                },
              },
              options,
            ],
      }),
    };
  };

  /** What a command asks for; undefined for those that do something at once. */
  return (id: string): Step | undefined => {
    const path = files.active;
    if (id === "templates:new") return choose("New note", (t) => ({ into: nameNote(t) }));
    if (id === "templates:insert") return choose("Insert a template", insert);
    if (id === "templates:daily") return period("day", "Daily notes");
    if (id === "templates:monthly") return period("month", "Monthly notes");
    if (!path) return undefined;
    if (id === "file:move") return files.moveStep(path);
    if (id === "workspace:edit-file-title") return files.renameStep(path);
    if (id === "app:delete-file") return files.deleteStep(path);
    return id === "publish:share" && isMarkdown(path) && vault.lockOf(path) === null && isOn("sharing", features) ? sharing(path) : undefined;
  };
}
