"use client";

import { useMemo, useRef } from "react";
import type { PublicNote } from "@/lib/api";
import { useCodeColors } from "@/lib/code/useCodeColors";
import { renderMarkdown } from "@/lib/markdown";
import { type PublicFolder, publicVault } from "@/lib/publicVault";

export function NoteArticle({ note, folder }: { note: PublicNote; folder?: PublicFolder }) {
  const html = useMemo(() => renderMarkdown(note.content ?? "", "", publicVault(note.images ?? {}, folder)), [note, folder]);
  const article = useRef<HTMLDivElement>(null);
  useCodeColors(article, html, true);

  return (
    <article className="shared-note-content markdown-rendered">
      <h1 className="inline-title">{note.title}</h1>
      <div ref={article} dangerouslySetInnerHTML={{ __html: html }} />
      {note.modifiedAt && <footer className="shared-note-footer">Last changed {new Date(note.modifiedAt).toLocaleString()}</footer>}
      {!folder && <SharedBrand />}
    </article>
  );
}

export const SharedBrand = () => (
  <div className="shared-note-footer shared-note-brand">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/quanta.svg" alt="" width={20} height={20} /> Shared with Quanta
  </div>
);
