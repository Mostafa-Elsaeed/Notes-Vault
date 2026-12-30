"use client";

import { Lock } from "@/components/ui/appIcons";
import { useEffect, useRef, useState } from "react";
import { MIN_PASSPHRASE, WrongPassphrase } from "@/lib/vault/crypto";
import { useSettings } from "@/lib/settings";
import { basename } from "@/lib/vault/paths";
import { Modal } from "./ui";
import { type FolderLockRequest, useWorkspace } from "./WorkspaceContext";

const TITLES = { add: "Lock", unlock: "Unlock", change: "Change the passphrase of", remove: "Remove the lock of" };
const BUTTONS = { add: "Lock folder", unlock: "Unlock", change: "Change passphrase", remove: "Remove lock" };

/** Everything about a locked folder that needs its passphrase. */
export function FolderLockDialog({ request, onClose }: { request: FolderLockRequest; onClose: () => void }) {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const { kind, folder } = request;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const setsNew = kind === "add" || kind === "change";

  const problem = !setsNew
    ? null
    : next.length < MIN_PASSPHRASE
      ? `Use at least ${MIN_PASSPHRASE} characters.`
      : repeat && next !== repeat
        ? "The two passphrases are not the same."
        : null;
  const ready = (kind === "add" || current !== "") && (!setsNew || (!problem && next === repeat)) && (kind !== "add" || understood);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setError(null);
    const progress = (what: string) => (done: number, total: number) => setBusy(total > 0 ? `${what}: ${done} of ${total} files…` : "Working…");
    setBusy(kind === "unlock" ? "Unlocking…" : "Working…");
    try {
      if (kind === "add") {
        await saves.flush();
        await vault.addLock(folder, next, progress("Encrypting"));
        ws.notice(`"${basename(folder)}" is encrypted. It is still open: lock it from its menu when you are done.`);
      } else if (kind === "unlock") {
        // Nearly always there is nothing to encrypt here, so no count is shown.
        await vault.unlock(folder, current);
      } else if (kind === "change") {
        await vault.changePassphrase(folder, current, next);
        ws.notice("The passphrase is changed.");
      } else {
        await saves.flush();
        await vault.removeLock(folder, current, progress("Decrypting"));
        ws.notice(`"${basename(folder)}" is a normal folder again.`);
      }
      onClose();
    } catch (err) {
      setBusy(null);
      setError((err as Error).message);
      if (err instanceof WrongPassphrase) {
        setCurrent("");
      }
    }
  };

  const field = (label: string, value: string, set: (v: string) => void, focus = false) => (
    <label className="gh-field">
      <span>{label}</span>
      {/* Not "current-password": the browser would offer the account's password, or save this one over it. */}
      <input type="password" autoFocus={focus} autoComplete="new-password" value={value} disabled={busy !== null} onChange={(e) => set(e.target.value)} />
    </label>
  );

  return (
    // Not to be closed halfway: files are being rewritten.
    <Modal title={`${TITLES[kind]} "${basename(folder)}"`} onClose={() => !busy && onClose()} className="mod-lock">
      <form onSubmit={submit}>
        {kind === "add" && (
          <>
            <p className="modal-message">
              Everything in this folder is encrypted on this device, before it reaches the server. Without the passphrase it cannot
              be read, not even by someone who has the server&apos;s database.
            </p>
            <ul className="lock-facts">
              <li>File and folder names, sizes and dates stay visible.</li>
              <li>Search, AI, connected apps, plugins and public links do not work in it. Existing public links of its notes stop working.</li>
              <li>The older versions of its notes are deleted. Backups, and the history of a linked GitHub repository, still have the old text.</li>
            </ul>
          </>
        )}
        {kind === "remove" && (
          <p className="modal-message">Its files are decrypted and stored readable on the server again. Older versions from while it was locked are deleted.</p>
        )}
        {kind === "change" && (
          <p className="modal-message">Copies of this folder from before the change (backups, GitHub history) still open with the old passphrase.</p>
        )}
        {kind !== "add" && field(kind === "change" ? "Current passphrase" : "Passphrase", current, setCurrent, true)}
        {setsNew && field(kind === "change" ? "New passphrase" : "Passphrase", next, setNext, kind === "add")}
        {setsNew && field("Repeat it", repeat, setRepeat)}
        {setsNew && next && problem && <p className="setting-item-description">{problem}</p>}
        {kind === "add" && (
          <label className="admin-checkbox lock-understood">
            <input type="checkbox" checked={understood} disabled={busy !== null} onChange={(e) => setUnderstood(e.target.checked)} /> I understand
            that nobody can recover these files if I forget the passphrase.
          </label>
        )}
        {error && <p className="setting-error">{error}</p>}
        <div className="modal-button-container">
          {busy && <span className="suggestion-position">{busy}</span>}
          <button type="submit" className="mod-cta" disabled={!ready || busy !== null}>
            {BUTTONS[kind]}
          </button>
          <button type="button" disabled={busy !== null} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Shown in place of a file in a locked folder. */
export function LockedView({ folder }: { folder: string }) {
  const ws = useWorkspace();
  return (
    <div className="view-content locked-view">
      <Lock size={32} />
      <div className="empty-state-title">&quot;{basename(folder)}&quot; is locked</div>
      <button className="mod-cta" onClick={() => ws.setFolderLock({ kind: "unlock", folder })}>
        Unlock
      </button>
    </div>
  );
}

/** Locks the open folders again when the app has not been used for a while. */
export function useAutoLock(open: boolean, lockAll: () => void) {
  const minutes = useSettings().lockAfter;
  const run = useRef(lockAll);
  useEffect(() => {
    run.current = lockAll;
  }, [lockAll]);
  useEffect(() => {
    if (!open || !minutes) return;
    let last = Date.now();
    // The clock is compared, not a timer: timers stand still while a tablet sleeps.
    const check = () => {
      if (Date.now() - last >= minutes * 60_000) run.current();
    };
    const used = () => {
      check();
      last = Date.now();
    };
    const timer = setInterval(check, 5_000);
    const events = ["pointerdown", "pointermove", "keydown", "wheel"];
    for (const name of events) window.addEventListener(name, used, { capture: true, passive: true });
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      for (const name of events) window.removeEventListener(name, used, { capture: true });
      document.removeEventListener("visibilitychange", check);
    };
  }, [open, minutes]);
}
