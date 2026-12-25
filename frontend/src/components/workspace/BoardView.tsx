"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { EntryStat } from "@/lib/api";
import { type BoardFile, parseBoard } from "@/lib/board/file";
import { useWorkspace } from "./WorkspaceContext";

// Loaded with the first whiteboard: it is much larger than the rest of the app.
const Board = dynamic(
  () => {
    // Must be set before Excalidraw loads, or its fonts come from a public server.
    (window as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = "/excalidraw/";
    return import("./Board").then((m) => m.Board);
  },
  { ssr: false, loading: () => <div className="app-loading">Loading…</div> },
);

/** Opens an .excalidraw file as a whiteboard to write and draw on. */
export function BoardView({ entry, active, nav }: { entry: EntryStat; active: boolean; nav: React.ReactNode }) {
  const { vault, saves } = useWorkspace();
  const [file, setFile] = useState<BoardFile | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Tabs in the background are part of the page, too: theirs load when they are first looked at.
  const [seen, setSeen] = useState(active);
  if (active && !seen) setSeen(true);
  const { path } = entry;

  useEffect(() => {
    if (!seen) return;
    let cancelled = false;
    void (async () => {
      try {
        await saves.flush(path);
        const board = parseBoard(await vault.refresh(path));
        if (!cancelled) setFile(board);
      } catch (e) {
        if (!cancelled) setProblem(e instanceof SyntaxError ? "This file is damaged and cannot be shown as a whiteboard." : (e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [vault, saves, path, seen]);

  if (problem || !file)
    return (
      <div className="board">
        <div className="board-head">
          <div className="board-bar">{nav}</div>
        </div>
        <div className="app-loading">{problem ?? "Loading…"}</div>
      </div>
    );
  return <Board path={path} file={file} active={active} nav={nav} />;
}
