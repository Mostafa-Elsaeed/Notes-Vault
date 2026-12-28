"use client";

// Making notes from templates, making templates, and choosing the one for daily notes.

import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { DAILY_SETTINGS } from "@/lib/dailyNote";
import { dateOf, dayLabel, isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { FRONTMATTER } from "@/lib/ai";
import { editorViews } from "@/lib/plugins/editors";
import { createStore } from "@/lib/store";
import {
  dailyTemplate,
  fillTemplate,
  noteFromTemplate,
  setDailyTemplate,
  STARTERS,
  type Template,
  TEMPLATE_SETTINGS,
  templatePath,
  templateSettings,
  templatesIn,
} from "@/lib/templates";
import { isMarkdown, key, stem, validateName } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { useVaultSettings, useVaultSnapshot } from "./hooks";
import { Modal } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

type Request = { kind: "note"; day: string } | { kind: "insert" | "make" | "daily" };
const dialog = createStore<Request | null>(null);
const close = () => dialog.set(null);
export const newFromTemplate = (day = isoDay(new Date())) => dialog.set({ kind: "note", day });
export const insertTemplate = () => dialog.set({ kind: "insert" });
export const makeTemplate = () => dialog.set({ kind: "make" });
export const chooseDailyTemplate = () => dialog.set({ kind: "daily" });

/** Where templates are; null while they are turned off, when they are notes like all others. */
export function useTemplateFolder(vault: VaultStore) {
  const on = useFeature("templates");
  const { folder } = templateSettings(useVaultSettings(vault, TEMPLATE_SETTINGS));
  return on ? folder : null;
}

export function TemplateDialogs() {
  const request = dialog.use();
  const on = useFeature("templates");
  if (!request || !on) return null;
  if (request.kind === "note") return <NewNote day={request.day} />;
  if (request.kind === "insert") return <Insert />;
  return request.kind === "make" ? <Make /> : <Daily />;
}

function useTemplates() {
  const { vault } = useWorkspace();
  useVaultSnapshot(vault);
  const settings = templateSettings(useVaultSettings(vault, TEMPLATE_SETTINGS));
  return { settings, templates: templatesIn(vault, settings.folder) };
}

/** Does something once, closes the window when it worked, and says what went wrong when it did not. */
function useWork() {
  const { notice } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const work = async (what: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await what();
      close();
    } catch (error) {
      notice((error as Error).message);
      setBusy(false);
    }
  };
  return { busy, work };
}

const optionsOf = (templates: Template[]) => templates.map((t) => ({ value: t.path, label: t.name }));

function None() {
  return (
    <>
      <p className="modal-message">There are no templates yet. Make one first: it is a normal note that new notes start with.</p>
      <div className="modal-button-container">
        <button className="mod-cta" onClick={makeTemplate} autoFocus>
          Make a template
        </button>
      </div>
    </>
  );
}

// ---------- a note from a template ----------

/** What was chosen last, on this device: the template, and the folder for the notes of each. */
interface Last {
  template?: string;
  folders?: Record<string, string>;
}
const lastKey = (vault: VaultStore) => `notesvault.templates.${vault.id}`;
function readLast(vault: VaultStore): Last {
  try {
    return (JSON.parse(localStorage.getItem(lastKey(vault)) ?? "{}") as Last | null) ?? {};
  } catch {
    return {};
  }
}

function NewNote({ day }: { day: string }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const { templates } = useTemplates();
  const { busy, work } = useWork();
  const [last] = useState(() => readLast(vault));
  const [chosen, setChosen] = useState(last.template);
  const [typed, setTyped] = useState<string | null>(null);
  const [where, setWhere] = useState<string | null>(null);

  const template = templates.find((t) => t.path === chosen) ?? templates[0];
  const name = typed ?? (template ? `${stem(template.path)} ${day}` : "");
  const folders = vault.getVisibleEntries().filter((e) => e.kind === "folder" && !vault.isClosed(e.path)).map((e) => e.path).sort((a, b) => a.localeCompare(b));
  const wanted = where ?? (template && last.folders?.[template.path]) ?? "";
  const folder = folders.includes(wanted) ? wanted : "";

  const create = () => {
    const problem = validateName(name.trim());
    if (problem) return ws.notice(problem);
    void work(async () => {
      const path = await noteFromTemplate(vault, template.path, folder, name.trim(), dateOf(day));
      localStorage.setItem(lastKey(vault), JSON.stringify({ template: template.path, folders: { ...last.folders, [template.path]: folder } }));
      ws.openFile(path);
    });
  };

  return (
    <Modal title={`New note: ${dayLabel(day)}`} onClose={close}>
      {!template ? (
        <None />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <div className="task-edit-fields">
            <div>
              Template
              <Select aria-label="Template" autoFocus value={template.path} options={optionsOf(templates)} onChange={setChosen} />
            </div>
            <div>
              Folder
              <Select aria-label="Folder" value={folder} options={[{ value: "", label: "Top of the vault" }, ...folders.map((f) => ({ value: f, label: f }))]} onChange={setWhere} />
            </div>
          </div>
          <input className="modal-input" dir="auto" aria-label="Name" value={name} onChange={(e) => setTyped(e.target.value)} />
          <div className="modal-button-container">
            <button type="submit" className="mod-cta" disabled={busy || !name.trim()}>
              Create
            </button>
            <button type="button" onClick={makeTemplate}>
              Make a template
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function Insert() {
  const ws = useWorkspace();
  const { templates, settings } = useTemplates();
  const { busy, work } = useWork();
  const [chosen, setChosen] = useState(templates[0]?.path);
  const path = ws.activeLeaf.path ?? "";

  const insert = () =>
    work(async () => {
      const view = editorViews.get(ws.activeLeaf.id);
      if (!view) throw new Error("Open a note for writing first.");
      const text = fillTemplate(await ws.vault.refresh(chosen), stem(path), new Date(), settings);
      const isEmpty = !view.state.doc.toString().trim();
      // Properties only work at the top of a note.
      if (isEmpty) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: view.state.toText(text).length }, userEvent: "input.paste" });
      else view.dispatch(view.state.replaceSelection(text.replace(FRONTMATTER, "").replace(/^\s*\n/, "")), { userEvent: "input.paste", scrollIntoView: true });
      view.focus();
    });

  return (
    <Modal title="Insert template" onClose={close}>
      {!templates.length ? (
        <None />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void insert();
          }}
        >
          <Select className="modal-input" autoFocus aria-label="Template" value={chosen} options={optionsOf(templates)} onChange={setChosen} />
          <div className="modal-button-container">
            <button type="submit" className="mod-cta" disabled={busy}>
              Insert
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------- templates ----------

const EMPTY = "";
const THIS = "/this";

function Make() {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const { settings } = useTemplates();
  const { busy, work } = useWork();
  const open = ws.activeLeaf.path ?? "";
  const canCopy = isMarkdown(open) && vault.exists(open) && vault.lockOf(open) === null;
  const [start, setStart] = useState(STARTERS[0].name);
  const [typed, setTyped] = useState<string | null>(null);
  const [daily, setDaily] = useState<boolean | null>(null);
  const name = typed ?? (start === THIS ? stem(open) : start);
  const forDays = daily ?? start === STARTERS[0].name;

  const create = () => {
    const problem = validateName(name.trim());
    if (problem) return ws.notice(problem);
    const path = templatePath(settings.folder, name.trim());
    if (vault.getMarkdownFiles().some((f) => key(f.path) === key(path))) return ws.notice(`There is a template "${name.trim()}" already. Choose another name.`);
    if (vault.lockOf(path) !== null) return ws.notice(`The folder "${settings.folder}" is locked. Templates have to be in a folder that is not.`);
    void work(async () => {
      if (start === THIS) await saves.flush(open);
      const text = start === THIS ? await vault.refresh(open) : (STARTERS.find((s) => s.name === start)?.text ?? "");
      await vault.create(path, text);
      if (forDays) await setDailyTemplate(vault, path);
      ws.openFile(path);
    });
  };

  return (
    <Modal title="Make a template" onClose={close}>
      <form
        className="template-make"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <div className="task-edit-fields">
          <div>
            Start with
            <Select
              aria-label="Start with"
              value={start}
              options={[
                ...STARTERS.map((s) => ({ value: s.name, label: s.name, note: s.note })),
                ...(canCopy ? [{ value: THIS, label: "The open note", note: stem(open) }] : []),
                { value: EMPTY, label: "Nothing", note: "An empty note" },
              ]}
              onChange={setStart}
            />
          </div>
          <label>
            Name
            <input aria-label="Name" dir="auto" value={name} onChange={(e) => setTyped(e.target.value)} />
          </label>
        </div>
        <label className="template-daily">
          <input type="checkbox" checked={forDays} onChange={(e) => setDaily(e.target.checked)} /> Use it for new daily notes
        </label>
        <p className="modal-message">
          It opens as a note in the folder {settings.folder}. <code>{"{{date}}"}</code>, <code>{"{{time}}"}</code> and <code>{"{{title}}"}</code> are filled in when it is used. Also <code>{"{{date+1}}"}</code> for the day
          after, and <code>{"{{date:dddd D MMMM}}"}</code> for another format.
        </p>
        <div className="modal-button-container">
          <button type="submit" className="mod-cta" disabled={busy || !name.trim()}>
            Make
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Daily() {
  const { vault } = useWorkspace();
  const { templates } = useTemplates();
  const { busy, work } = useWork();
  const now = dailyTemplate(useVaultSettings(vault, DAILY_SETTINGS));
  const value = templates.find((t) => now && key(t.path) === key(now))?.path ?? "";
  return (
    <Modal title="Template for daily notes" onClose={close}>
      <p className="modal-message">New daily notes start with it. Those that are there stay as they are.</p>
      <Select
        className="modal-input"
        aria-label="Template for daily notes"
        value={value}
        disabled={busy}
        options={[{ value: "", label: "None", note: "An empty note" }, ...optionsOf(templates)]}
        onChange={(path) => void work(() => setDailyTemplate(vault, path || null))}
      />
      <div className="modal-button-container">
        <button onClick={makeTemplate}>Make a template</button>
        {value && <EditButton path={value} />}
      </div>
    </Modal>
  );
}

function EditButton({ path }: { path: string }) {
  const { openFile } = useWorkspace();
  return (
    <button
      onClick={() => {
        openFile(path);
        close();
      }}
    >
      Change the template
    </button>
  );
}
