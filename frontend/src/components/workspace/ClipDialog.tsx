"use client";

import { useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Article } from "@/lib/clip/article";
import { clipFolders, saveClip, savePage } from "@/lib/clip/save";
import { renderAnswer } from "@/lib/markdown";
import { day } from "@/lib/noteSearch";
import { type ClipAs, getSettings, updateSettings } from "@/lib/settings";
import { validateName } from "@/lib/vault/paths";
import { Modal } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const CHOICES: { id: ClipAs; name: string; description: string }[] = [
  { id: "article", name: "Article", description: "Only the text and images, as a note you can edit and search." },
  { id: "saved", name: "Full page, saved copy", description: "The page with its design, kept in the vault. Works offline." },
  { id: "live", name: "Full page, live view", description: "Shows the page as it is now. A copy is kept for when the site is down." },
];

/** Saves a web page as a note: enter the address, look at the article, save. */
export function ClipDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const [url, setUrl] = useState("");
  const [clip, setClip] = useState<{ article: Article; markdown: string } | null>(null);
  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState(() => getSettings().clipFolder);
  const [images, setImages] = useState(() => getSettings().clipImages);
  const [as, setAs] = useState(() => getSettings().clipAs);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closed = useRef(false);
  const folders = useMemo(() => clipFolders(vault), [vault]);
  // Shown without its images: loading them would tell the site about the visitor.
  const preview = useMemo(() => (clip ? renderAnswer(clip.markdown, vault) : ""), [clip, vault]);

  const close = () => {
    closed.current = true;
    onClose();
  };

  const load = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setClip(null);
    setBusy("Loading the page…");
    try {
      const address = url.trim();
      const page = await api.clip.page(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : `https://${address}`);
      const { extractArticle, toMarkdown } = await import("@/lib/clip/article");
      const article = extractArticle(page.html, page.url);
      setTitle(article.title);
      setClip({ article, markdown: toMarkdown(article.html) });
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  };

  const save = async () => {
    if (!clip) return;
    const target = folder.trim().replace(/^\/+|\/+$/g, "");
    const problem = target && target.split("/").map(validateName).find(Boolean);
    if (problem || target.startsWith(".")) {
      setError(`Folder: ${problem || "Hidden folders cannot be used."}`);
      return;
    }
    if (target && vault.lockOf(target)) {
      setError("Web pages are saved by the server, so they cannot go into a locked folder. Save it elsewhere, then move it there.");
      return;
    }
    setError(null);
    setBusy(as === "article" ? "Saving…" : "Saving the page with its design. This can take up to 30 seconds…");
    updateSettings({ clipFolder: target, clipImages: images, clipAs: as });
    try {
      const name = title.trim() || clip.article.title;
      const saved =
        as === "article"
          ? await saveClip(vault, clip.article, { title: name, folder: target, images, today: day(Date.now()) }, (done, total) =>
              setBusy(`Saving images: ${done} of ${total}…`),
            )
          : await savePage(vault, clip.article.url, { title: name, folder: target, view: as });
      if (as === "article" && saved.missing > 0) ws.notice(
          saved.missing === 1
            ? "1 image could not be saved. The note loads it from the web."
            : `${saved.missing} images could not be saved. The note loads them from the web.`,
        );
      if (closed.current) {
        ws.notice(`Saved "${title}".`);
        return;
      }
      ws.openFile(saved.path);
      close();
    } catch (err) {
      if (closed.current) ws.notice(`Could not save "${title}": ${(err as Error).message}`);
      setError((err as Error).message);
      setBusy(null);
    }
  };

  const count = clip?.article.images.length ?? 0;
  return (
    <Modal title="Clip web page" onClose={close} className="mod-ai">
      <form className="clip-form" onSubmit={load}>
        <input
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Web address"
          placeholder="https://example.com/article"
          autoFocus
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button type="submit" className={clip ? "" : "mod-cta"} disabled={!url.trim() || busy !== null}>
          Load
        </button>
      </form>
      {!clip && !error && !busy && (
        <p className="setting-item-description">Saves a page in this vault: as a readable article, or complete with its design.</p>
      )}
      {clip && (
        <>
          <fieldset className="clip-as">
            <legend>Save as</legend>
            {CHOICES.map((choice) => (
              <label key={choice.id} className={as === choice.id ? "is-active" : ""}>
                <input type="radio" name="clip-as" checked={as === choice.id} onChange={() => setAs(choice.id)} />
                <span>
                  <b>{choice.name}</b>
                  <small>{choice.description}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {as === "article" && clip.article.sparse && (
            <p className="setting-error">There is very little text on this page. It may need a sign-in, or only show its content in a browser.</p>
          )}
          {as === "article" && (
            <div
              className="clip-preview markdown-rendered"
              dir="auto"
              onClick={(e) => (e.target as HTMLElement).closest('a[href="#"]') && e.preventDefault()}
              dangerouslySetInnerHTML={{ __html: preview }}
            />
          )}
          <div className="gh-field-row">
            <label className="gh-field">
              <span>Title</span>
              <input dir="auto" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="gh-field">
              <span>Folder</span>
              <input list="clip-folders" value={folder} placeholder="Top of the vault" onChange={(e) => setFolder(e.target.value)} />
              <datalist id="clip-folders">
                {folders.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </label>
          </div>
          {as === "article" && count > 0 && (
            <label className="admin-checkbox">
              <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} /> Save {count === 1 ? "the image" : `the ${count} images`} in
              the vault too
            </label>
          )}
        </>
      )}
      {error && <p className="setting-error">{error}</p>}
      <div className="modal-button-container">
        {busy && <span className="suggestion-position">{busy}</span>}
        {clip && (
          <button className="mod-cta" disabled={busy !== null} onClick={save}>
            Save
          </button>
        )}
        <button onClick={close}>{busy ? "Close" : "Cancel"}</button>
      </div>
    </Modal>
  );
}
