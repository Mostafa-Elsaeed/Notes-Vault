"use client";

import { Copy, ExternalLink } from "lucide-react";
import { useState } from "react";
import type { NoteShare } from "@/lib/api";
import { copyText, removeShare, saveShare, shareUrl, useShares } from "@/lib/shares";
import { key, stem } from "@/lib/vault/paths";
import { Modal, Setting } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const MIN_PASSWORD = 8;

/** Turns a note's public link on and off, and sets its password. */
export function ShareDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const ws = useWorkspace();
  const share = useShares(ws.vault.id).find((s) => key(s.path) === key(path));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      setPassword("");
      if (done) ws.notice(done);
    } catch (e) {
      ws.notice((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const passwordField = (
    <input
      type="password"
      autoComplete="new-password"
      aria-label="Link password"
      placeholder={`At least ${MIN_PASSWORD} characters`}
      value={password}
      onChange={(e) => setPassword(e.target.value)}
    />
  );
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD;

  return (
    <Modal title={`Share "${stem(path)}"`} onClose={onClose} className="mod-share">
      {share ? (
        <>
          <p className="modal-message">
            {share.hasPassword ? "Anyone with the link and the password can read this note." : "Anyone with the link can read this note."} They
            always see its latest text.
          </p>
          <ShareLink share={share} />
          <Setting
            name={share.hasPassword ? "Change password" : "Add a password"}
            description={share.hasPassword ? "Everyone has to enter the new one, also people who already opened the note." : "The link stays the same."}
          >
            {passwordField}
            <button
              disabled={busy || password.length < MIN_PASSWORD}
              onClick={() => run(() => saveShare(ws.vault.id, path, { password }), "Password set.")}
            >
              Set
            </button>
          </Setting>
          <div className="modal-button-container">
            {share.hasPassword && (
              <button disabled={busy} onClick={() => run(() => saveShare(ws.vault.id, path, { removePassword: true }), "Password removed.")}>
                Remove password
              </button>
            )}
            <button className="mod-warning" disabled={busy} onClick={() => run(() => removeShare(ws.vault.id, path), "The link no longer works.")}>
              Stop sharing
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="modal-message">
            Creates a read-only web page for this note and the images in it. Nothing else in the vault can be opened from it. Properties and
            HTML comments are left out.
          </p>
          <Setting name="Password (optional)" description="Leave empty for a link that opens for everyone who has it.">
            {passwordField}
          </Setting>
          <div className="modal-button-container">
            <button
              className="mod-cta"
              disabled={busy || tooShort}
              onClick={() =>
                run(async () => {
                  await ws.saves.flush(path);
                  await saveShare(ws.vault.id, path, password ? { password } : {});
                })
              }
            >
              Create link
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ShareLink({ share }: { share: NoteShare }) {
  const ws = useWorkspace();
  const url = shareUrl(share);
  return (
    <div className="share-link">
      <input readOnly value={url} aria-label="Public link" onFocus={(e) => e.target.select()} />
      <button
        className="mod-cta"
        onClick={() =>
          copyText(url).then(
            () => ws.notice("Link copied."),
            (e) => ws.notice(e.message),
          )
        }
      >
        <Copy size={14} /> Copy
      </button>
      <a className="clickable-icon" href={url} target="_blank" rel="noreferrer" aria-label="Open the public page">
        <ExternalLink size={16} />
      </a>
    </div>
  );
}

/** Settings → Shared notes: everything in this vault that is public, in one place. */
export function SharedNotesSettings() {
  const ws = useWorkspace();
  const shares = useShares(ws.vault.id);

  const stop = async (path: string) => {
    try {
      await removeShare(ws.vault.id, path);
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  return (
    <>
      <h2>Shared notes</h2>
      <p className="setting-item-description">
        Notes in &quot;{ws.vault.name}&quot; that have a public link. To share one, open it and choose <b>Share to web</b> from its menu.
      </p>
      {shares.length === 0 && <p className="setting-item-description">Nothing is shared.</p>}
      {shares.map((share) => (
        <div key={share.token} className="shared-note">
          <Setting
            name={share.path}
            description={`${share.hasPassword ? "Password protected" : "Open link"}, shared ${new Date(share.createdAt).toLocaleDateString()}`}
          >
            <button className="mod-warning" onClick={() => stop(share.path)}>
              Stop sharing
            </button>
          </Setting>
          <ShareLink share={share} />
        </div>
      ))}
    </>
  );
}
