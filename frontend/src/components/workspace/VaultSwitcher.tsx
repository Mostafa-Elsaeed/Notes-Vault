"use client";

// The vault name at the bottom of the left sidebar: a menu to open another vault, with a settings button per vault.

import { Check, ChevronsUpDown, FolderCog, GripVertical, LogOut, Plus, Settings } from "@/components/ui/appIcons";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { moveTo } from "@/lib/arrange";
import { humanBytes } from "@/lib/quota";
import { signOut as signOutOf } from "@/lib/signOut";
import { useFeature } from "@/lib/features";
import { StorageBar, useStorageStatus } from "./StorageBar";
import { useCardDrag } from "./useCardDrag";
import { useWorkspace } from "./WorkspaceContext";

export function VaultSwitcher({ onSettings, onAccount }: { onSettings: (vaultId?: string) => void; onAccount: () => void }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await signOutOf(ws.saves);
      router.replace("/login");
    } catch (e) {
      ws.notice((e as Error).message);
      setSigningOut(false);
    }
  };
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const showStorage = useFeature("storageBar");
  const [storage, refreshStorage] = useStorageStatus(showStorage);
  const vaultSize = (id: string) => storage?.vaults.find((v) => v.id === id)?.bytes ?? 0;

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      // Escape first puts back a vault that is being moved.
      if (document.body.classList.contains("is-dragging-card")) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  const canArrange = useFeature("arrangeTools") && ws.vaults.length > 1;
  const move = async (id: string, target: string | undefined) => {
    const before = ws.vaults;
    const next = target ? moveTo(before, id, target) : before;
    if (next === before) return;
    ws.setVaults(next);
    try {
      await api.vaults.arrange(next.map((v) => v.id));
    } catch (e) {
      ws.setVaults(before);
      ws.notice((e as Error).message);
    }
  };
  const drag = useCardDrag((id, target) => void move(id, target));
  /** ↑ and ↓ go through the menu, and with Shift they take the vault along. */
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const focused = document.activeElement as HTMLElement | null;
    const id = focused?.closest<HTMLElement>("[data-drop]")?.dataset.drop;
    if (e.shiftKey) {
      const at = ws.vaults.findIndex((v) => v.id === id);
      if (canArrange && id) void move(id, ws.vaults[at + by]?.id);
      return;
    }
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = id ? items.findIndex((x) => x.closest<HTMLElement>("[data-drop]")?.dataset.drop === id) : items.indexOf(focused!);
    items[at < 0 ? (by > 0 ? 0 : items.length - 1) : (at + by + items.length) % items.length].focus();
  };

  const settings = (vaultId?: string) => {
    setOpen(false);
    onSettings(vaultId);
  };

  const create = async () => {
    setOpen(false);
    const name = await ws.askText("New vault", "New vault");
    if (!name) return;
    try {
      ws.switchVault((await api.vaults.create(name)).id);
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  return (
    <div className="vault-switcher" ref={ref}>
      {open && (
        <div className="vault-switcher-menu" role="menu" aria-label="Vaults" onKeyDown={onKeyDown}>
          <div className="vault-switcher-title">Vaults</div>
          {ws.vaults.map((v) => {
            const current = v.id === ws.vault.id;
            return (
              <div
                key={v.id}
                className={`vault-switcher-row${current ? " is-active" : ""}`}
                data-drop={v.id}
                data-kind="vault"
                onPointerDown={canArrange ? (e) => drag(e, v.id) : undefined}
              >
                <button
                  className="vault-switcher-open"
                  role="menuitem"
                  title={`${current ? "The open vault" : `Open ${v.name}`}${canArrange ? ". Drag to move it, or press Shift + ↑ ↓" : ""}`}
                  onClick={() => (current ? setOpen(false) : ws.switchVault(v.id))}
                >
                  <span className="vault-switcher-check">{current && <Check size={14} />}</span>
                  <span className="vault-switcher-name">{v.name}</span>
                </button>
                {showStorage && storage && (
                  <span className="vault-switcher-size" title={`${v.name} uses ${humanBytes(vaultSize(v.id))}`}>
                    {humanBytes(vaultSize(v.id))}
                  </span>
                )}
                <button
                  className="clickable-icon vault-switcher-gear"
                  aria-label={`Settings for ${v.name}`}
                  title={`Settings for ${v.name}`}
                  onClick={() => settings(v.id)}
                >
                  <Settings size={15} />
                </button>
                {canArrange && <GripVertical className="vault-switcher-grip" size={15} aria-hidden="true" />}
              </div>
            );
          })}
          <div className="menu-separator" />
          <button className="vault-switcher-action" role="menuitem" onClick={create}>
            <Plus size={15} /> New vault
          </button>
          <button className="vault-switcher-action" role="menuitem" onClick={() => settings()}>
            <FolderCog size={15} /> Manage vaults
          </button>
        </div>
      )}
      <div
        className="workspace-sidedock-vault-profile"
        role="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Switch vault"
        onClick={() =>
          setOpen((o) => {
            // Fetch the sizes fresh each time the menu is opened.
            if (!o) refreshStorage();
            return !o;
          })
        }
      >
        <ChevronsUpDown size={14} />
        <span className="workspace-drawer-vault-name">{ws.vault.name}</span>
      </div>
      {showStorage && <StorageBar status={storage} />}
      <div className="sidebar-account">
        <button className="sidebar-account-who" title="Account settings" onClick={onAccount}>
          <span className="sidebar-account-avatar" aria-hidden="true">
            {(ws.email[0] ?? "?").toUpperCase()}
          </span>
          <span className="sidebar-account-email">{ws.email}</span>
        </button>
        <button
          className="clickable-icon sidebar-account-signout"
          aria-label="Sign out"
          title="Sign out"
          disabled={signingOut}
          onClick={signOut}
        >
          <LogOut size={16} />
        </button>
      </div>
    </div>
  );
}
