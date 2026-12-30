"use client";

import { RotateCcw, X } from "@/components/ui/appIcons";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type RevisionInfo } from "@/lib/api";
import { useCodeColors } from "@/lib/code/useCodeColors";
import { diffLines } from "@/lib/diff";
import { isOn } from "@/lib/features";
import { renderMarkdown } from "@/lib/markdown";
import { useWorkspace } from "./WorkspaceContext";

/** A slider over a note's past versions, shown in place of the note while it is open. */
export function TimeTravel({
  path,
  readCurrent,
  onRestore,
  onClose,
}: {
  path: string;
  /** The note's text right now, including what is still being saved. */
  readCurrent: () => string;
  onRestore: (content: string) => Promise<void>;
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  /** Oldest first. The slider has one more stop at the end: the current text. */
  const [revisions, setRevisions] = useState<RevisionInfo[] | null>(null);
  const [current, setCurrent] = useState("");
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState<{ index: number; text: string } | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const [busy, setBusy] = useState(false);
  const cache = useRef(new Map<string, Promise<string>>());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await saves.flush(path);
        const list = (await api.files.revisions(vault.id, path)).reverse();
        if (cancelled) return;
        const text = readCurrent();
        setCurrent(text);
        setRevisions(list);
        setIndex(list.length);
        setShown({ index: list.length, text });
      } catch (e) {
        if (cancelled) return;
        ws.notice((e as Error).message);
        onClose();
      }
    })();
    return () => {
      cancelled = true;
    };
    // Loaded once for each note it is opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, vault, saves]);

  // Load the version under the slider (and its neighbours, so small steps feel instant).
  useEffect(() => {
    if (!revisions) return;
    let cancelled = false;
    const load = (i: number) => {
      const { id } = revisions[i];
      let text = cache.current.get(id);
      if (!text) {
        text = vault.readRevision(path, id);
        text.catch(() => cache.current.delete(id));
        cache.current.set(id, text);
      }
      return text;
    };
    // A short pause, so sweeping across the slider does not fetch every version on the way.
    const timer = setTimeout(async () => {
      try {
        const text = index === revisions.length ? current : await load(index);
        if (cancelled) return;
        setShown({ index, text });
        for (const i of [index - 1, index + 1]) if (revisions[i]) load(i).catch(() => {});
      } catch (e) {
        if (!cancelled) ws.notice((e as Error).message);
      }
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, revisions, current, vault]);

  const html = useMemo(() => (shown && !showChanges ? renderMarkdown(shown.text, path, vault) : ""), [shown, showChanges, path, vault]);
  const rendered = useRef<HTMLDivElement>(null);
  useCodeColors(rendered, html, isOn("codeDetection"));
  const changes = useMemo(() => (shown && showChanges ? diffLines(shown.text, current) : []), [shown, showChanges, current]);

  const isNow = !revisions || index === revisions.length;
  const label = !revisions ? "Loading…" : isNow ? "Now" : new Date(revisions[index].createdAt).toLocaleString();

  const restore = async () => {
    if (!shown || shown.index !== index) return;
    if (!(await ws.askConfirm("Restore this version?", "The current text is kept as a version, so you can go back to it.", "Restore"))) return;
    setBusy(true);
    try {
      await onRestore(shown.text);
      ws.notice("Version restored.");
      onClose();
    } catch (e) {
      ws.notice((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="time-travel">
      <div className="time-travel-bar">
        <input
          type="range"
          className="slider"
          aria-label="Version"
          aria-valuetext={label}
          min={0}
          max={revisions?.length ?? 0}
          value={index}
          disabled={!revisions?.length}
          onChange={(e) => setIndex(Number(e.target.value))}
        />
        <div className="time-travel-row">
          <span className="time-travel-label">
            {label}
            {!!revisions?.length && !isNow && <span className="time-travel-count"> · {index + 1} of {revisions.length}</span>}
          </span>
          <label className="time-travel-changes">
            <input type="checkbox" checked={showChanges} onChange={(e) => setShowChanges(e.target.checked)} /> Show changes
          </label>
          <button disabled={isNow || busy || shown?.index !== index} onClick={restore}>
            <RotateCcw size={14} /> Restore
          </button>
          <button className="clickable-icon" aria-label="Close version history" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      </div>
      {revisions?.length === 0 && (
        <div className="pane-empty">No earlier versions yet. They are kept as you edit, at most every 2 minutes.</div>
      )}
      <div className="markdown-reading-view">
        {showChanges ? (
          <div className="markdown-preview-view time-travel-diff">
            {isNow && <div className="pane-empty">Move the slider to see what has changed since an earlier version.</div>}
            {!isNow &&
              changes.map((line, i) => (
                <div key={i} className={`diff-line is-${line.type}`}>
                  <span className="diff-sign">{line.type === "added" ? "+" : line.type === "removed" ? "−" : ""}</span>
                  <span>{line.text || " "}</span>
                </div>
              ))}
          </div>
        ) : (
          <div ref={rendered} className="markdown-preview-view markdown-rendered is-past" dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </div>
    </div>
  );
}
