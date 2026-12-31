"use client";

import { Copy, ExternalLink, Globe } from "@/components/ui/appIcons";
import { useState } from "react";
import type { NoteShare } from "@/lib/api";
import { copyText, removeShare, saveShare, shareAround, shareUrl, useShares } from "@/lib/shares";
import { basename, isHidden, isMarkdown, isSameOrInside, key, stem } from "@/lib/vault/paths";
import { OwnFeature } from "./OwnFeature";
import { Modal, Setting } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const MIN_PASSWORD = 8;

/** Turns the public link of a note or a folder on and off, and sets its password. */
export function ShareDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const ws = useWorkspace();
  const shares = useShares(ws.vault.id);
  const share = shares.find((s) => key(s.path) === key(path));
  const around = shareAround(shares, path);
  const isFolder = ws.vault.getEntry(path)?.kind === "folder";
  const what = isFolder ? "see this folder" : "read this note";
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
    <Modal title={`Share "${isFolder ? basename(path) : stem(path)}"`} onClose={onClose} className="mod-share">
      {around && (
        <p className="modal-message share-around">
          <Globe size={16} />
          <span>
            Already public with the folder &quot;{around.path}&quot;.{" "}
            <button className="mod-link" onClick={() => ws.setNoteTool({ kind: "share", path: around.path })}>
              Options of that link
            </button>
          </span>
        </p>
      )}
      {share ? (
        <>
          <p className="modal-message">
            {share.hasPassword ? `Anyone with the link and the password can ${what}.` : `Anyone with the link can ${what}.`}{" "}
            {isFolder ? "What you add to it later is public, too." : "They always see its latest text."}
          </p>
          <ShareLink share={share} />
          <Setting
            name={share.hasPassword ? "Change password" : "Add a password"}
            description={share.hasPassword ? "Everyone has to enter the new one, also people who already opened it." : "The link stays the same."}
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
            {isFolder ? <FolderContents folder={path} /> : "Creates a read-only web page for this note and the images in it. Nothing else in the vault can be opened from it."}{" "}
            Properties and HTML comments are left out.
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
                  await ws.saves.flush(isFolder ? undefined : path);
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

/** Says what is about to become public, so that nothing in a folder is forgotten. */
function FolderContents({ folder }: { folder: string }) {
  const { vault } = useWorkspace();
  const inside = vault.getAllEntries().filter((e) => e.kind === "file" && key(e.path) !== key(folder) && isSameOrInside(e.path, folder) && !isHidden(e.path));
  const open = inside.filter((e) => vault.lockOf(e.path) === null && !e.path.toLowerCase().endsWith(".pdf.ink"));
  const notes = open.filter((e) => isMarkdown(e.path)).length;
  const others = open.length - notes;
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return (
    <>
      Creates a read-only website of this folder with its subfolders: <b>{[count(notes, "note"), ...(others ? [count(others, "other file")] : [])].join(" and ")}</b>, and
      everything you add later. {inside.length > open.length && inside.some((e) => vault.lockOf(e.path) !== null) && "Locked folders in it stay private. "}
      Links to notes outside of it do not work for visitors, but images from outside that a note shows are included.
    </>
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
    <OwnFeature id="sharing" title="Shared notes" name="Enable shared notes" description="Notes and folders with a public link. When off, sharing is hidden from the menus. Links that are there already keep working: stop them first if they should not.">
      <p className="setting-item-description">
        Notes and folders in &quot;{ws.vault.name}&quot; that have a public link. To share one, right-click it in the file list, or hold it with a finger, and choose{" "}
        <b>Share to web</b>.
      </p>
      {shares.length === 0 && <p className="setting-item-description">Nothing is shared.</p>}
      {shares.map((share) => (
        <div key={share.token} className="shared-note">
          <Setting
            name={share.path}
            description={`${share.isFolder ? "Folder with everything in it. " : ""}${share.hasPassword ? "Password protected" : "Open link"}, shared ${new Date(share.createdAt).toLocaleDateString()}`}
          >
            <button className="mod-warning" onClick={() => stop(share.path)}>
              Stop sharing
            </button>
          </Setting>
          <ShareLink share={share} />
        </div>
      ))}
    </OwnFeature>
  );
}
