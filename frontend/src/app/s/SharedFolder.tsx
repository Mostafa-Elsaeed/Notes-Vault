"use client";

import { ArrowLeft, Download, FileText, Folder, Paperclip, PenTool } from "@/components/ui/appIcons";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api, type PublicFile, type PublicNote } from "@/lib/api";
import { isBoard, parseBoard } from "@/lib/board/file";
import { serveFonts } from "@/lib/board/load";
import { publicName, publicTree, type PublicTree, startFile } from "@/lib/publicTree";
import { basename, isImage, isMarkdown, isSound, stem } from "@/lib/vault/paths";
import { NoteArticle, SharedBrand } from "./NoteArticle";

/** What is open is in the address after "#": links and the back button work, and the server's log does not get it. */
const useHash = () =>
  useSyncExternalStore(
    (changed) => {
      window.addEventListener("hashchange", changed);
      return () => window.removeEventListener("hashchange", changed);
    },
    () => location.hash.slice(1),
    () => "",
  );

/** Folders are opened at first as long as the list stays short. */
const SHORT = 40;

/** A shared folder: the list of what is in it, next to the file that is open. On a phone one after the other. */
export function SharedFolder({ token, folder, onLocked }: { token: string; folder: PublicNote; onLocked: () => void }) {
  const files = useMemo(() => folder.files ?? [], [folder]);
  const title = folder.title ?? "";
  const tree = useMemo(() => publicTree(files), [files]);
  const chosen = useHash();
  const file = files.find((f) => f.id === chosen) ?? startFile(tree, title);

  return (
    <div className={`shared-folder${files.some((f) => f.id === chosen) ? " has-chosen" : ""}`}>
      <title>{file ? `${publicName(file.path)} – ${title}` : title}</title>
      <nav className="shared-folder-list" aria-label="Files">
        <h1 dir="auto">{title}</h1>
        {files.length === 0 && <p>This folder is empty.</p>}
        <Branch tree={tree} current={file} open={files.length <= SHORT} />
        <SharedBrand />
      </nav>
      <main className="shared-note-page" key={file?.id}>
        <a className="shared-folder-back" href="#">
          <ArrowLeft size={16} /> <span dir="auto">{title}</span>
        </a>
        {file && (isMarkdown(file.path) ? <NoteInFolder token={token} file={file} files={files} onLocked={onLocked} /> : <OtherFile token={token} file={file} />)}
      </main>
    </div>
  );
}

function Branch({ tree, current, open }: { tree: PublicTree; current?: PublicFile; open: boolean }) {
  return (
    <ul>
      {tree.folders.map((f) => (
        <li key={f.path}>
          <details open={open || !!current?.path.startsWith(f.path + "/")}>
            <summary>
              <Folder size={15} /> <span dir="auto">{f.name}</span>
            </summary>
            <Branch tree={f} current={current} open={open} />
          </details>
        </li>
      ))}
      {tree.files.map((f) => (
        <li key={f.id}>
          <a href={`#${f.id}`} aria-current={f.id === current?.id ? "page" : undefined}>
            {isMarkdown(f.path) ? <FileText size={15} /> : isBoard(f.path) ? <PenTool size={15} /> : <Paperclip size={15} />} <span dir="auto">{publicName(f.path)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function NoteInFolder({ token, file, files, onLocked }: { token: string; file: PublicFile; files: PublicFile[]; onLocked: () => void }) {
  const [note, setNote] = useState<PublicNote | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    api.publicShares.readNote(token, file.id).then(
      (n) => {
        if (gone) return;
        // The password was changed in the meantime.
        if (n.locked) onLocked();
        else setNote(n);
      },
      (e) => !gone && setError((e as Error).message),
    );
    return () => {
      gone = true;
    };
  }, [token, file.id, onLocked]);
  const fileUrl = useCallback((id: string) => api.publicShares.fileUrl(token, id), [token]);
  const folder = useMemo(() => ({ files, links: note?.links ?? {}, fileUrl }), [files, note, fileUrl]);

  if (error) return <p className="shared-file-message">{error}</p>;
  return note && <NoteArticle note={note} folder={folder} />;
}

function OtherFile({ token, file }: { token: string; file: PublicFile }) {
  const url = api.publicShares.fileUrl(token, file.id);
  const name = basename(file.path);
  return (
    <article className="shared-note-content markdown-rendered">
      <h1 className="inline-title" dir="auto">
        {publicName(file.path)}
      </h1>
      {isBoard(file.path) ? (
        <BoardPicture url={url} title={stem(file.path)} />
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {isImage(file.path) && <img src={url} alt={name} />}
          {isSound(file.path) && <audio controls preload="metadata" src={url} />}
          <p>
            <a className="shared-file-download" href={url} download={name}>
              <Download size={16} /> Download {name}
            </a>
          </p>
        </>
      )}
    </article>
  );
}

function BoardPicture({ url, title }: { url: string; title: string }) {
  const [picture, setPicture] = useState<string | null>(null);
  const [message, setMessage] = useState("Loading…");
  useEffect(() => {
    let gone = false;
    let made: string | undefined;
    void (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error();
        const board = parseBoard(await response.text());
        serveFonts();
        const { boardToSvg } = await import("@/lib/board/svg");
        const svg = await boardToSvg(board);
        if (gone) return;
        if (!svg) return setMessage("This whiteboard is empty.");
        made = URL.createObjectURL(svg);
        setPicture(made);
      } catch {
        if (!gone) setMessage("This whiteboard could not be shown.");
      }
    })();
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  // eslint-disable-next-line @next/next/no-img-element
  return picture ? <img className="shared-board" src={picture} alt={title} /> : <p>{message}</p>;
}
