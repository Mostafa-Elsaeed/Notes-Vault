"use client";

// Settings → Vaults: notes that a one-way sync removed from this server. They can be put back for 30 days.

import { useState } from "react";
import { api, type KeptFile } from "@/lib/api";
import { formatAgo, useLoad } from "./AdminSettings";
import { useWorkspace } from "./WorkspaceContext";

const SHOWN = 50;

export function KeptFiles() {
  const ws = useWorkspace();
  const { data, reload } = useLoad(api.kept.list);
  const [now] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  if (!data?.length) return null;

  const restore = async (files: KeptFile[]) => {
    setBusy(true);
    let done = 0;
    try {
      for (const file of files) {
        // The lock of a folder comes back together with the first of its files.
        if (files.length > 1 && !(await api.kept.list()).some((k) => k.id === file.id)) continue;
        const { path } = await api.kept.restore(file.id);
        done++;
        if (files.length === 1) ws.notice(`Restored: ${path}`);
      }
    } catch (e) {
      ws.notice((e as Error).message);
    }
    if (files.length > 1) ws.notice(`${done} of ${files.length} restored.`);
    setBusy(false);
    reload();
    const vaults = await api.vaults.list().catch(() => ws.vaults);
    if (vaults.length !== ws.vaults.length) setTimeout(() => location.reload(), 1200);
  };

  const remove = async (file: KeptFile) => {
    if (!(await ws.askConfirm(`Delete "${file.path}" for good?`, "It cannot be restored after that.", "Delete"))) return;
    await api.kept.remove(file.id).catch((e) => ws.notice((e as Error).message));
    reload();
  };

  return (
    <>
      <h3 className="vault-settings-title">Kept notes</h3>
      <p className="setting-item-description">
        This server follows another one. Notes that were deleted there, or removed here by a revert, stay here for 30 days. A restored note is only on
        this server.
      </p>
      <ul className="kept-files">
        {data.slice(0, SHOWN).map((file) => (
          <li key={file.id}>
            <div>
              <div>{file.path}</div>
              <div className="setting-item-description">
                {file.vaultName} · {file.reason === "deleted" ? "deleted" : "reverted"} {formatAgo(file.keptAt, now)} · until {new Date(file.until).toLocaleDateString()}
              </div>
            </div>
            <button disabled={busy} onClick={() => void restore([file])}>Restore</button>
            <button disabled={busy} className="mod-warning" onClick={() => void remove(file)}>Delete</button>
          </li>
        ))}
      </ul>
      {data.length > SHOWN && <p className="setting-item-description">And {data.length - SHOWN} more.</p>}
      {data.length > 1 && (
        <div className="setting-actions">
          <button disabled={busy} onClick={() => void restore(data)}>{busy ? "Restoring…" : `Restore all ${data.length}`}</button>
        </div>
      )}
    </>
  );
}
