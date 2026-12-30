"use client";

import { useEffect, useMemo, useState } from "react";
import { renderMarkdown } from "@/lib/markdown";
import { isMarkdown, stem } from "@/lib/vault/paths";
import { useWorkspace } from "./WorkspaceContext";

/** The start of a long note is enough. */
const MOST = 4000;
/** Going through the list with the arrows does not draw every note on the way. */
const WAIT_MS = 120;
const FRONTMATTER = /^---\n[\s\S]*?\n---\n?/;

/** The note that is selected in the prompt, beside it. Only where there is room: see globals.css. */
export function PromptPreview({ path }: { path: string }) {
  const { vault } = useWorkspace();
  const [shown, setShown] = useState<{ path: string; text: string } | null>(null);
  useEffect(() => {
    let isOver = false;
    const timer = setTimeout(async () => {
      const text = isMarkdown(path) && vault.exists(path) && !vault.isClosed(path) ? await vault.read(path).catch(() => null) : null;
      if (!isOver) setShown(text === null ? null : { path, text });
    }, WAIT_MS);
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [vault, path]);
  const text = shown?.text.replace(FRONTMATTER, "").trimStart().slice(0, MOST) ?? "";
  const html = useMemo(() => (shown ? renderMarkdown(text, shown.path, vault) : ""), [shown, text, vault]);
  if (!shown) return null;
  const hasTitle = text.split("\n", 1)[0].trim() === `# ${stem(shown.path)}`;
  return (
    <div className="prompt-preview" aria-hidden="true">
      {!hasTitle && <h3 dir="auto">{stem(shown.path)}</h3>}
      {html.trim() ? <div className="markdown-rendered" dir="auto" inert dangerouslySetInnerHTML={{ __html: html }} /> : <p>Empty</p>}
    </div>
  );
}
