"use client";

// Choosing the icon of a folder, below its name in the list of files.

import { X } from "@/components/ui/appIcons";
import { useMemo } from "react";
import { IconPicker } from "@/components/ui/IconPicker";
import { FOLDER_ICONS, iconAt, parseIcons, saveIcon } from "@/lib/folderIcons";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { useVaultSettings } from "./hooks";
import { useWorkspace } from "./WorkspaceContext";

/** Finds the icon of a folder. */
export function useFolderIcons(vault: VaultStore) {
  const text = useVaultSettings(vault, FOLDER_ICONS);
  return useMemo(() => {
    const icons = parseIcons(text);
    return (path: string) => iconAt(icons, path);
  }, [text]);
}

export function FolderIconPicker({ path, icon, onClose }: { path: string; icon: string | undefined; onClose: () => void }) {
  const { vault, notice } = useWorkspace();
  const save = (next: string | null) => {
    onClose();
    saveIcon(vault, path, next).catch((error) => notice((error as Error).message));
  };
  return (
    <div className="folder-icon-picker" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())} onContextMenu={(e) => e.stopPropagation()}>
      <IconPicker icon={icon} onIcon={save} autoFocus={matchMedia("(hover: hover)").matches} />
      <footer>
        {icon && (
          <button type="button" onClick={() => save(null)}>
            Remove icon
          </button>
        )}
        <button type="button" className="clickable-icon" aria-label="Close the icons" title="Close (Escape)" onClick={onClose}>
          <X size={16} />
        </button>
      </footer>
    </div>
  );
}
