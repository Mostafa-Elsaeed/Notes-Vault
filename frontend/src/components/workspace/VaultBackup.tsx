"use client";

// Settings → Account: save vaults as a zip file, and add vaults from one.

import { useRef, useState } from "react";
import { Download, Upload } from "@/components/ui/appIcons";
import { Checkbox } from "@/components/ui/Checkbox";
import { Message } from "@/components/ui/Message";
import { type Option, Select } from "@/components/ui/Select";
import { api } from "@/lib/api";
import { useFeature } from "@/lib/features";
import { type Answer, type Compared, isPlugin } from "@/lib/import/plan";
import { key } from "@/lib/vault/paths";
import { saveFromServer } from "@/lib/vault/VaultStore";
import { Setting, Toggle } from "./ui";
import { answerFor, LEAVE_OUT, NEW, type Part, useImport } from "./useImport";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

/** @param ids None for all vaults. */
export async function exportVaults(ws: Workspace, ids: string[] = []) {
  try {
    await ws.saves.flush();
    saveFromServer(api.files.zipUrl(...ids));
    ws.notice("Your zip file is being made. The download starts in a moment.");
  } catch (e) {
    ws.notice((e as Error).message);
  }
}

export function VaultBackup() {
  return useFeature("export") ? (
    <>
      <ExportVaults />
      <ImportVaults />
    </>
  ) : null;
}

function ExportVaults() {
  const ws = useWorkspace();
  const [left, setLeft] = useState<string[]>([]);
  const chosen = ws.vaults.filter((v) => !left.includes(v.id));
  return (
    <>
      <h3 className="vault-settings-title">Export and import</h3>
      <Setting name="Export vaults" description="One zip file with a folder for each vault: all notes, folders and attachments. Locked folders stay encrypted in it.">
        <button className="mod-icon-text" disabled={!chosen.length} onClick={() => void exportVaults(ws, left.length ? chosen.map((v) => v.id) : [])}>
          <Download size={16} /> {left.length ? `Export ${chosen.length}` : "Export all"}
        </button>
      </Setting>
      {ws.vaults.length > 1 && (
        <div className="export-vaults">
          {ws.vaults.map((v) => (
            <Checkbox key={v.id} checked={!left.includes(v.id)} onChange={(on) => setLeft(on ? left.filter((id) => id !== v.id) : [...left, v.id])}>
              {v.name}
            </Checkbox>
          ))}
        </div>
      )}
    </>
  );
}

const ANSWERS: Option<Answer>[] = [
  { value: "both", label: "Keep both", note: "The imported one is added as \"Name (imported)\"" },
  { value: "mine", label: "Keep mine", note: "The imported one is left out" },
  { value: "theirs", label: "Take the imported one", note: "Yours stays in the version history, or as \"Name (before import)\"" },
];
/** Two settings files, or two files of one list, would be of no use. */
const SINGLE: Option<Answer>[] = [{ value: "mine", label: "Keep mine" }, { value: "theirs", label: "Take the imported one" }];

const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

function ImportVaults() {
  const ws = useWorkspace();
  const it = useImport();
  const input = useRef<HTMLInputElement>(null);
  const { parts, busy, isDone } = it;
  const hasPlugins = parts.some((p) => p.found.files.some((f) => isPlugin(f.path)));
  const chosen = parts.filter((p) => p.target !== LEAVE_OUT);
  return (
    <>
      <Setting name="Import vaults" description="From a zip file of Quanta, or of an Obsidian vault. You see what would change first. Nothing in your vaults is deleted.">
        <button className="mod-icon-text" disabled={!!busy} onClick={() => input.current?.click()}>
          <Upload size={16} /> Choose a zip file
        </button>
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          aria-label="Zip file to import"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // So that the same file can be chosen again.
            e.target.value = "";
            if (file) void it.open(file);
          }}
        />
      </Setting>

      {parts.map((part, nr) => (part.outcome ? <Imported key={nr} part={part} /> : <PartToImport key={nr} part={part} nr={nr} it={it} />))}
      {hasPlugins && !isDone && (
        <Setting name="Bring plugins along" description="Plugins are programs that can read your notes. Only switch this on for a zip file that you trust.">
          <Toggle label="Bring plugins along" value={it.withPlugins} onChange={(on) => !busy && void it.choosePlugins(on)} />
        </Setting>
      )}
      {it.error && <Message tone="error">{it.error}</Message>}
      {busy && (
        <div className="import-progress" role="status">
          <span>{busy.text}{busy.all > 0 && `: ${busy.done} of ${busy.all}`}…</span>
          <progress value={busy.all ? busy.done : undefined} max={busy.all || 1} aria-label={busy.text} />
        </div>
      )}
      {parts.length > 0 && (
        <div className="setting-actions">
          {busy ? (
            <button onClick={it.stop}>Stop</button>
          ) : isDone ? (
            // The list of vaults, and an open one that got files, are read again.
            <button className="mod-cta" onClick={() => void ws.saves.flush().then(() => location.reload())}>Done</button>
          ) : (
            <>
              <button onClick={it.reset}>Cancel</button>
              <button className="mod-cta" disabled={!chosen.length} onClick={() => void it.run()}>Import</button>
            </>
          )}
        </div>
      )}
    </>
  );
}

function PartToImport({ part, nr, it }: { part: Part; nr: number; it: ReturnType<typeof useImport> }) {
  const ws = useWorkspace();
  const { found, comparison, answer } = part;
  const compared = comparison?.files ?? [];
  const count = (state: Compared["state"]) => compared.filter((c) => c.state === state).length;
  const different = compared.filter((c) => c.state === "different");
  const targets: Option<string>[] = [
    { value: NEW, label: `As a new vault: ${part.name}` },
    // The one with the same name first.
    ...[...ws.vaults].sort((a, b) => Number(key(b.name) === key(found.name)) - Number(key(a.name) === key(found.name))).map((v) => ({ value: v.id, label: `Into ${v.name}` })),
    { value: LEAVE_OUT, label: "Leave out" },
  ];
  return (
    <section className="import-vault" aria-label={found.name}>
      <Setting name={found.name} description={files(comparison ? compared.length : found.files.length)}>
        <Select aria-label={`Where ${found.name} goes`} value={part.target} options={targets} disabled={!!it.busy} onChange={(target) => void it.choose(nr, target)} />
      </Setting>
      {comparison && part.target !== LEAVE_OUT && (
        <div className="import-counts">
          <span><b>{count("new")}</b> new</span>
          {part.target !== NEW && <span><b>{count("same")}</b> the same</span>}
          {part.target !== NEW && <span><b>{different.length}</b> different</span>}
        </div>
      )}
      {different.length > 0 && (
        <>
          <Setting name="When a file is different" description="For settings and the lists of tasks, only one can stay: yours, unless you take the imported one.">
            <Select aria-label="When a file is different" value={answer} options={ANSWERS} disabled={!!it.busy} onChange={(next) => it.change(nr, { answer: next, answers: {} })} />
          </Setting>
          <details className="import-more">
            <summary>Decide file by file</summary>
            <ul className="import-files">
              {different.map((one) => {
                const now = answerFor(part)(one);
                return (
                  <li key={one.path}>
                    <span>{one.path}</span>
                    <Select
                      aria-label={one.path}
                      value={one.isSingle && now === "both" ? "mine" : now}
                      options={one.isSingle ? SINGLE : ANSWERS}
                      disabled={!!it.busy}
                      onChange={(next) => it.change(nr, { answers: { ...part.answers, [one.path]: next } })}
                    />
                  </li>
                );
              })}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

function Imported({ part }: { part: Part }) {
  const ws = useWorkspace();
  const { written, failed } = part.outcome!;
  const id = part.created ?? part.target;
  return (
    <section className="import-vault" aria-label={part.found.name}>
      <Setting name={part.created ? part.name : (ws.vaults.find((v) => v.id === id)?.name ?? part.name)} description={`${files(written)} imported.${failed.length ? ` ${files(failed.length)} not.` : ""}`}>
        {id !== ws.vault.id && <button onClick={() => ws.switchVault(id)}>Open vault</button>}
      </Setting>
      {failed.length > 0 && (
        <ul className="import-files">
          {failed.map(({ path, why }) => (
            <li key={path}><span><b>{path}</b><br />{why}</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}
