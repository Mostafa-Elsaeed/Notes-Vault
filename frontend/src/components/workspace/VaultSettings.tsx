"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useFeature } from "@/lib/features";
import { GitHubVaultPanel, VaultStatusRow } from "./GitHubSettings";
import { KeptFiles } from "./KeptFiles";
import { Setting } from "./ui";
import { exportVaults } from "./VaultBackup";
import { useWorkspace } from "./WorkspaceContext";

export function VaultSettings({ initialVaultId }: { initialVaultId?: string }) {
  const ws = useWorkspace();
  const [selected, setSelected] = useState(initialVaultId ?? ws.vault.id);
  const vault = ws.vaults.find((v) => v.id === selected) ?? ws.vault;
  const current = vault.id === ws.vault.id;

  const rename = async () => {
    const name = await ws.askText("Rename vault", vault.name);
    if (!name || name === vault.name) return;
    try {
      await api.vaults.rename(vault.id, name);
      location.reload();
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  const exportOn = useFeature("export");
  const githubOn = useFeature("github");

  const remove = async () => {
    const ok = await ws.askConfirm(
      `Delete vault "${vault.name}"?`,
      "All notes in this vault will be deleted permanently. This cannot be undone.",
      "Delete",
    );
    if (!ok) return;
    await api.vaults.remove(vault.id);
    if (current) localStorage.removeItem("notesvault.lastVault");
    location.reload();
  };

  const create = async () => {
    const name = await ws.askText("Vault name", "New vault");
    if (!name) return;
    try {
      ws.switchVault((await api.vaults.create(name)).id);
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  return (
    <>
      <h2>Vaults</h2>
      <p className="setting-item-description">Pick a vault to see its settings. Each vault has its own notes and its own GitHub sync.</p>
      <div className="gh-vault-list" role="tablist" aria-label="Vaults">
        {ws.vaults.map((v) => (
          <VaultStatusRow
            key={v.id}
            id={v.id}
            name={v.name}
            current={v.id === ws.vault.id}
            active={v.id === vault.id}
            onSelect={() => setSelected(v.id)}
          />
        ))}
      </div>
      <div className="setting-actions vault-list-actions">
        <button onClick={create}>New vault</button>
      </div>
      {exportOn && <p className="setting-item-description">To export or import vaults, go to Account.</p>}

      <h3 className="vault-settings-title">{vault.name}</h3>
      <Setting name="Vault" description={current ? "This is the open vault." : "Open it to see and edit its notes."}>
        {!current && (
          <button className="mod-cta" onClick={() => ws.switchVault(vault.id)}>
            Open vault
          </button>
        )}
      </Setting>
      <Setting name="Name">
        <button onClick={rename}>Rename</button>
      </Setting>
      {exportOn && (
        <Setting name="Export" description="Only this vault, as a zip file.">
          <button onClick={() => void exportVaults(ws, [vault.id])}>Export vault</button>
        </Setting>
      )}

      {githubOn && (
        <>
          <h3 className="vault-settings-title">GitHub sync</h3>
          <GitHubVaultPanel key={vault.id} vaultId={vault.id} vaultName={vault.name} />
        </>
      )}

      <KeptFiles />

      <h3 className="vault-settings-title">Danger zone</h3>
      <Setting name="Delete this vault" description="Deletes every note and attachment in it, on this server and on the linked servers that get its changes.">
        <button className="mod-warning" onClick={remove}>
          Delete vault
        </button>
      </Setting>
    </>
  );
}
