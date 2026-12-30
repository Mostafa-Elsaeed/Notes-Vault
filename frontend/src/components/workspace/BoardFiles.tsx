"use client";

import { useState } from "react";
import { canRead } from "@/lib/board/readFiles";
import { PromptBox, type PromptProps } from "./PromptBox";
import { usePromptFiles } from "./promptFiles";
import { useWorkspace } from "./WorkspaceContext";

/** Asks which notes and PDFs to put on a whiteboard. */
export function BoardFiles({ board, onChoose, onClose }: PromptProps & { board: string; onChoose: (path: string) => void }) {
  const { vault } = useWorkspace();
  const [query, setQuery] = useState("");
  const { find } = usePromptFiles();
  // A card shows the name, which a locked folder keeps to itself.
  const fits = (path: string) => canRead(path) && (!vault.lockOf(path) || vault.lockOf(path) === vault.lockOf(board));
  const items = find(query, fits).map((s) => ({ ...s, stays: true, run: () => onChoose(s.id) }));
  return <PromptBox query={query} onQuery={setQuery} placeholder="Which note or PDF?" items={items} verb="put it on the board" ctrl="to add more" onClose={onClose} />;
}
