"use client";

// Hiding the folders for tasks, habits and templates, and showing what is hidden.

import { Eye, EyeOff } from "@/components/ui/appIcons";
import { useState } from "react";
import { isOn, useFeatures } from "@/lib/features";
import { hasDot, OWN_FOLDERS, withDot } from "@/lib/ownFolders";
import { getSettings, updateSettings, useSettings } from "@/lib/settings";
import { key } from "@/lib/vault/paths";
import { useVaultSettings, useVaultSnapshot } from "./hooks";
import { type MenuItem, Setting, Toggle } from "./ui";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

type OwnFolder = (typeof OWN_FOLDERS)[number];

export function toggleHidden({ notice }: Pick<Workspace, "notice">) {
  const showHidden = !getSettings().showHidden;
  updateSettings({ showHidden });
  notice(showHidden ? "Hidden folders are shown." : "Hidden folders are hidden again.");
}

const folderNow = ({ vault }: Pick<Workspace, "vault">, own: OwnFolder) => own.read(vault.cachedRead(own.file) ?? "{}");

async function hide(ws: Workspace, own: OwnFolder, hidden: boolean) {
  const folder = folderNow(ws, own);
  const to = withDot(folder, hidden);
  if (ws.vault.exists(to)) return ws.notice(`There is a folder "${to}" already. Rename or move it first.`);
  // Without a folder yet, only its name for later changes.
  if (!ws.vault.exists(folder)) await own.write(ws.vault, to);
  else if (!(await ws.renameTo(folder, to))) return;
  ws.notice(hidden ? `The folder is hidden now, as "${to}".` : `The folder is shown again, as "${to}".`);
}

/** For the menu of a folder; empty for those that Quanta does not work with. */
export function hideItems(ws: Workspace, path: string): MenuItem[] {
  const own = OWN_FOLDERS.find((f) => isOn(f.id) && key(folderNow(ws, f)) === key(path));
  if (!own) return [];
  const hidden = hasDot(path);
  return [
    {
      title: hidden ? "Stop hiding this folder" : "Hide this folder",
      icon: hidden ? <Eye size={16} /> : <EyeOff size={16} />,
      onClick: () => void hide(ws, own, !hidden).catch((error: Error) => ws.notice(error.message)),
    },
  ];
}

function HideFolder({ own }: { own: OwnFolder }) {
  const ws = useWorkspace();
  useVaultSnapshot(ws.vault);
  const folder = own.read(useVaultSettings(ws.vault, own.file));
  const [busy, setBusy] = useState(false);
  const change = async (hidden: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await hide(ws, own, hidden);
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Setting name={`Hide the folder for ${own.id}`} description={`It is "${folder}" now.`}>
      <Toggle label={`Hide the folder for ${own.id}`} value={hasDot(folder)} onChange={(v) => void change(v)} />
    </Setting>
  );
}

export function FolderSettings() {
  const { showHidden } = useSettings();
  const features = useFeatures();
  const { hint } = useKeyHint();
  return (
    <>
      <h2>Hidden folders</h2>
      <Setting name="Show hidden folders" description={`In the list of files, the quick switcher and the suggestions for links, on this device${hint("file-explorer:toggle-hidden")}. They have a dot in front of their name.`}>
        <Toggle label="Show hidden folders" value={showHidden} onChange={(v) => updateSettings({ showHidden: v })} />
      </Setting>
      <h3>Hide a folder</h3>
      <p className="setting-item-description">
        For this vault, on all your devices. The pages for tasks, habits and templates work as before, and search still finds what is in them. Obsidian, public pages and connected AI apps do not see hidden folders.
      </p>
      {OWN_FOLDERS.filter((f) => isOn(f.id, features)).map((own) => (
        <HideFolder key={own.id} own={own} />
      ))}
    </>
  );
}
