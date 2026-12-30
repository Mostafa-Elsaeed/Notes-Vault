"use client";

import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { cleanAnswer, notesRoom, readAnswer, refreshAiStatus, useAiStatus } from "@/lib/ai";
import { api, type BoardTask } from "@/lib/api";
import type { Material } from "@/lib/board/material";
import { pictureForAi } from "@/lib/board/picture";
import { readFiles } from "@/lib/board/readFiles";
import { renderAnswer } from "@/lib/markdown";
import { copyText } from "@/lib/shares";
import { basename, parentOf, stem, validateName } from "@/lib/vault/paths";
import { AI_PROVIDERS, AiInstruction, AiUnavailable } from "./Ai";
import { Modal } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

/** What the AI is asked about, as it is when the dialog opens. */
export interface BoardPart {
  /** How many things are selected; 0 stands for the whole board. */
  selected: number;
  material: Material;
  files: BinaryFiles;
}

const TASKS: { id: BoardTask; label: string; note: (board: string) => string }[] = [
  { id: "connections", label: "Find connections", note: (board) => `${board} - connections` },
  { id: "gaps", label: "Find gaps", note: (board) => `${board} - gaps` },
  { id: "document", label: "Write a document", note: (board) => `${board} - document` },
];

const names = (paths: string[]) => paths.map((p) => stem(p)).join(", ");
/** The title that the answer starts with, when it can be the name of a file. */
const titleOf = (text: string) => {
  const title = /^# +(.+)/.exec(text)?.[1].trim();
  return title && title.length <= 100 && !validateName(title) ? title : null;
};

/** Asks the AI about a part of a whiteboard. The answer only goes into the vault, or on the board, when the user wants it. */
export function BoardAi({ path, getPart, onAdd, onClose }: { path: string; getPart: () => BoardPart; onAdd: (text: string) => void; onClose: () => void }) {
  const ws = useWorkspace();
  const { vault, saves, notice } = ws;
  const status = useAiStatus();
  const [{ selected, material, files }] = useState(getPart);
  const [instruction, setInstruction] = useState("");
  const [answer, setAnswer] = useState<{ task: BoardTask; text: string; done: boolean } | null>(null);
  const [unread, setUnread] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    refreshAiStatus().catch(() => {});
    return () => abort.current?.abort();
  }, []);

  const start = async (task: BoardTask) => {
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    setError(null);
    setUnread([]);
    setAnswer({ task, text: "", done: false });
    try {
      // What was typed a moment ago is part of the notes, too.
      await saves.flush().catch(() => {});
      const [read, picture] = await Promise.all([
        readFiles(vault, material.files, notesRoom()),
        material.needsPicture ? pictureForAi(material.elements as unknown as NonDeletedExcalidrawElement[], files) : undefined,
      ]);
      if (signal.aborted) return;
      setUnread(read.unread);
      const response = await api.ai.board({ task, text: material.text, notes: read.notes, picture, instruction: task === "ask" ? instruction : undefined }, signal);
      const show = (text: string, done: boolean) => !signal.aborted && setAnswer({ task, text: cleanAnswer(text, ""), done });
      show(await readAnswer(response, (text) => show(text, false)), true);
    } catch (e) {
      if (signal.aborted) return;
      setAnswer(null);
      setError((e as Error).message);
    }
  };

  const back = () => {
    abort.current?.abort();
    setAnswer(null);
  };

  const html = useMemo(() => (answer?.text ? renderAnswer(answer.text, vault) : ""), [answer, vault]);

  const saveNote = async () => {
    if (!answer) return;
    const usual = TASKS.find((t) => t.id === answer.task)?.note(stem(path)) ?? `${stem(path)} - answer`;
    try {
      const to = vault.getAvailablePath(parentOf(path), (answer.task === "document" && titleOf(answer.text)) || usual, "md");
      await vault.create(to, `${answer.text}\n`);
      onClose();
      ws.openFile(to, { newLeaf: true });
      notice(`Saved as "${basename(to)}".`);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const title = `AI: ${stem(path)}`;
  if (!status?.available) return <AiUnavailable title={title} onClose={onClose} />;

  const isEmpty = !material.text && !material.files.length && !material.needsPicture;
  const lockedNote = material.locked.length > 0 && <p className="modal-message">Left out, as it is in a locked folder: {names(material.locked)}.</p>;

  if (!answer)
    return (
      <Modal title={title} onClose={onClose} className="mod-ai">
        {isEmpty ? (
          <p className="modal-message">There is nothing here yet that the AI could look at.</p>
        ) : (
          <>
            <p className="modal-message">
              Sends {selected ? "what is selected" : "the whole board"}
              {material.needsPicture ? ", also as a picture," : ""} to {AI_PROVIDERS[status.provider!].name} ({status.model}). {selected ? "" : "Select something first to ask about that alone. "}
              Nothing is saved until you say so.
            </p>
            {material.files.length > 0 && <p className="modal-message">With the text of: {names(material.files)}.</p>}
            {lockedNote}
            {error && <p className="setting-error">{error}</p>}
            <div className="ai-actions">
              {TASKS.map(({ id, label }) => (
                <button key={id} onClick={() => void start(id)}>
                  {label}
                </button>
              ))}
            </div>
            <AiInstruction value={instruction} onChange={setInstruction} label="Your own question" placeholder="e.g. which of these ideas is the cheapest?" button="Ask" onSubmit={() => void start("ask")} />
          </>
        )}
      </Modal>
    );

  return (
    <Modal title={title} onClose={onClose} className="mod-ai">
      {!answer.done && <p className="modal-message">{answer.text ? "Writing…" : "Thinking…"}</p>}
      {answer.done && !answer.text && <p className="modal-message">The AI returned an empty answer.</p>}
      {answer.text && (
        <div
          className="ai-preview mod-rendered markdown-rendered"
          dir="auto"
          // A link would close the answer before it is saved.
          onClick={(e) => (e.target as HTMLElement).closest("a.internal-link, a.tag") && e.preventDefault()}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
      {unread.length > 0 && <p className="modal-message">No text could be read from: {names(unread)}.</p>}
      {error && <p className="setting-error">{error}</p>}
      <div className="modal-button-container">
        {answer.done && answer.text && (
          <>
            <button className="mod-cta" onClick={() => void saveNote()}>
              Save as a note
            </button>
            <button
              onClick={() => {
                onAdd(answer.text);
                onClose();
              }}
            >
              Put on the board
            </button>
            <button
              onClick={() =>
                copyText(answer.text).then(
                  () => notice("Answer copied."),
                  (e: Error) => notice(e.message),
                )
              }
            >
              Copy
            </button>
          </>
        )}
        <button onClick={back}>{answer.done ? "Back" : "Stop"}</button>
      </div>
    </Modal>
  );
}
