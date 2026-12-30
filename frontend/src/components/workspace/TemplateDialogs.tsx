"use client";

// Making notes from templates, making templates, and choosing those for daily and monthly notes.

import { useEffect, useMemo, useState } from "react";
import { putTemplate } from "@/components/editor/templateCompletion";
import { Select } from "@/components/ui/Select";
import { closeCalendar } from "@/lib/calendar/open";
import { dateOf, dayLabel, isoDay } from "@/lib/days";
import { useFeature } from "@/lib/features";
import { type Period, PERIODS } from "@/lib/periodNotes";
import { editorViews } from "@/lib/plugins/editors";
import { createStore } from "@/lib/store";
import {
  fillTemplate,
  noteFromTemplate,
  periodFolder,
  periodTemplate,
  setPeriodFolder,
  setPeriodTemplate,
  type Template,
  TEMPLATE_SETTINGS,
  templatePath,
  templateSettings,
  templatesIn,
} from "@/lib/templates";
import { TEMPLATES_TAB } from "@/lib/viewTab";
import { key, stem, validateName } from "@/lib/vault/paths";
import { readSettings } from "@/lib/vault/edit";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { useVaultSettings, useVaultSnapshot } from "./hooks";
import { Modal } from "./ui";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

type Request = { kind: "note"; day: string; template?: string } | { kind: "insert" } | { kind: "period"; period: Period };
const dialog = createStore<Request | null>(null);
const close = () => dialog.set(null);
export const newFromTemplate = (day = isoDay(new Date()), template?: string) => dialog.set({ kind: "note", day, template });
export const insertTemplate = () => dialog.set({ kind: "insert" });
export const openTemplates = (ws: Pick<Workspace, "openFile">) => {
  close();
  // It would cover the first cards.
  closeCalendar();
  ws.openFile(TEMPLATES_TAB);
};
export const choosePeriodTemplate = (period: Period) => dialog.set({ kind: "period", period });

/** Where templates are; null while they are turned off, when they are notes like all others. */
export function useTemplateFolder(vault: VaultStore) {
  const on = useFeature("templates");
  const { folder } = templateSettings(useVaultSettings(vault, TEMPLATE_SETTINGS));
  return on ? folder : null;
}

export function useTemplateSettings() {
  const text = useVaultSettings(useWorkspace().vault, TEMPLATE_SETTINGS);
  return useMemo(() => templateSettings(text), [text]);
}

export function TemplateDialogs() {
  const { vault, notice } = useWorkspace();
  const request = dialog.use();
  const on = useFeature("templates");
  // Daily and monthly notes keep their template when it gets another name.
  useEffect(() => {
    const ref = vault.on("rename", (entry: { path: string }, before: string) => {
      for (const period of Object.keys(PERIODS) as Period[])
        void readSettings(vault, PERIODS[period].settings)
          .then((text) => {
            const used = periodTemplate(text);
            return used && key(used) === key(before) ? setPeriodTemplate(vault, period, entry.path) : undefined;
          })
          .catch((error) => notice((error as Error).message));
    });
    return () => vault.offref(ref);
  }, [vault, notice]);
  if (!request || !on) return null;
  if (request.kind === "note") return <NewNote day={request.day} template={request.template} />;
  return request.kind === "insert" ? <Insert /> : <PeriodNotes period={request.period} />;
}

export function useTemplates() {
  const { vault } = useWorkspace();
  useVaultSnapshot(vault);
  const settings = useTemplateSettings();
  return { settings, templates: templatesIn(vault, settings.folder) };
}

/** The template that daily or monthly notes start with, when it is there. */
export function usePeriodTemplate(period: Period): string | null {
  const now = periodTemplate(useVaultSettings(useWorkspace().vault, PERIODS[period].settings));
  return useTemplates().templates.find((t) => now && key(t.path) === key(now))?.path ?? null;
}

type Adding = Pick<Workspace, "vault" | "openFile" | "notice" | "askText" | "saves">;

/** Makes a template and opens it. When the name is taken, it gets a number. */
export async function addTemplate({ vault, openFile, notice }: Adding, folder: string, name: string, text: string) {
  try {
    if (vault.lockOf(templatePath(folder, name)) !== null) throw new Error(`The folder "${folder}" is locked. Templates have to be in a folder that is not.`);
    openFile((await vault.create(vault.getAvailablePath(folder, name, "md"), text)).path);
  } catch (error) {
    notice((error as Error).message);
  }
}

export async function nameAndAddTemplate(ws: Adding, folder: string, name = "", text = "") {
  const typed = (await ws.askText("New template", name, "What is it for? For example: Meeting"))?.trim();
  if (!typed) return;
  const problem = validateName(typed);
  if (problem) ws.notice(problem);
  else await addTemplate(ws, folder, typed, text);
}

/** Makes a template from a note, which stays as it is. */
export async function saveAsTemplate(ws: Adding, path: string) {
  try {
    await ws.saves.flush(path);
    const { folder } = templateSettings(await readSettings(ws.vault, TEMPLATE_SETTINGS));
    await nameAndAddTemplate(ws, folder, stem(path), await ws.vault.refresh(path));
  } catch (error) {
    ws.notice((error as Error).message);
  }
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
  const ws = useWorkspace();
  return (
    <>
      <p className="modal-message">There are no templates yet. Take one of the examples, or make your own.</p>
      <div className="modal-button-container">
        <button className="mod-cta" onClick={() => openTemplates(ws)} autoFocus>
          Choose a template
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

function NewNote({ day, template: wantedTemplate }: { day: string; template?: string }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const { templates } = useTemplates();
  const { busy, work } = useWork();
  const [last] = useState(() => readLast(vault));
  const [chosen, setChosen] = useState(wantedTemplate ?? last.template);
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
      await ws.saves.flush(template.path);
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
            <button type="button" onClick={() => openTemplates(ws)}>
              All templates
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
      await ws.saves.flush(chosen);
      const text = fillTemplate(await ws.vault.refresh(chosen), stem(path), new Date(), settings);
      const { from, to } = view.state.selection.main;
      putTemplate(view, text, from, to);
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

/** What new daily or monthly notes start with, and where they go. */
function PeriodNotes({ period }: { period: Period }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const { word, settings } = PERIODS[period];
  const { templates } = useTemplates();
  const { busy, work } = useWork();
  const value = usePeriodTemplate(period) ?? "";
  const folder = periodFolder(useVaultSettings(vault, settings));
  const [typed, setTyped] = useState<string | null>(null);
  const wanted = (typed ?? folder).trim().replace(/^\/+|\/+$/g, "");
  const saveFolder = async () => {
    const problem = wanted && wanted.split("/").map(validateName).find(Boolean);
    if (problem) throw new Error(problem);
    await setPeriodFolder(vault, period, wanted);
  };
  return (
    <Modal title={`Template for ${word} notes`} onClose={close}>
      <p className="modal-message">New {word} notes start with it. Those that are there stay as they are.</p>
      <Select
        className="modal-input"
        aria-label={`Template for ${word} notes`}
        value={value}
        disabled={busy}
        options={[{ value: "", label: "None", note: "An empty note" }, ...optionsOf(templates)]}
        onChange={(path) => void work(() => setPeriodTemplate(vault, period, path || null))}
      />
      <form
        className="period-folder"
        onSubmit={(e) => {
          e.preventDefault();
          void work(saveFolder);
        }}
      >
        <label>
          Folder for new {word} notes
          <input type="text" dir="auto" placeholder="Top of the vault" value={typed ?? folder} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {wanted !== folder && (
          <button className="mod-cta" disabled={busy}>
            Save
          </button>
        )}
      </form>
      <div className="modal-button-container">
        <button onClick={() => openTemplates(ws)}>All templates</button>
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
