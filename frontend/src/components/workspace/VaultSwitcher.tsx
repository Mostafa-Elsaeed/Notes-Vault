"use client";

// The vault name at the bottom of the left sidebar: a menu to open another vault, with a settings button per vault.

import { Check, ChevronsUpDown, FolderCog, LogOut, Plus, Settings } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { forgetChats } from "@/lib/chat";
import { useWorkspace } from "./WorkspaceContext";

export function VaultSwitcher({ onSettings, onAccount }: { onSettings: (vaultId?: string) => void; onAccount: () => void }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await ws.saves.flush();
      await api.auth.logout();
      forgetChats();
      router.replace("/login");
    } catch (e) {
      ws.notice((e as Error).message);
      setSigningOut(false);
    }
  };
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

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
        <div className="vault-switcher-menu" role="menu" aria-label="Vaults">
          <div className="vault-switcher-title">Vaults</div>
          {ws.vaults.map((v) => {
            const current = v.id === ws.vault.id;
            return (
              <div key={v.id} className={`vault-switcher-row${current ? " is-active" : ""}`}>
                <button
                  className="vault-switcher-open"
                  role="menuitem"
                  title={current ? "The open vault" : `Open ${v.name}`}
                  onClick={() => (current ? setOpen(false) : ws.switchVault(v.id))}
                >
                  <span className="vault-switcher-check">{current && <Check size={14} />}</span>
                  <span className="vault-switcher-name">{v.name}</span>
                </button>
                <button
                  className="clickable-icon vault-switcher-gear"
                  aria-label={`Settings for ${v.name}`}
                  title={`Settings for ${v.name}`}
                  onClick={() => settings(v.id)}
                >
                  <Settings size={15} />
                </button>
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
        onClick={() => setOpen((o) => !o)}
      >
        <ChevronsUpDown size={14} />
        <span className="workspace-drawer-vault-name">{ws.vault.name}</span>
      </div>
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
