"use client";

import { CornerDownLeft } from "@/components/ui/appIcons";
import { useEffect, useMemo, useRef, useState } from "react";
import { isBoard } from "@/lib/board/file";
import { useSettings } from "@/lib/settings";
import { basename, isMarkdown, parentOf, stem } from "@/lib/vault/paths";
import { viewsNow } from "@/lib/viewTab";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace } from "./WorkspaceContext";

/** Fuzzy match like Obsidian's prompts: every query character must appear in order. Lower score is better. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  const t = text.toLowerCase();
  if (!q) return 0;
  let score = 0;
  let last = -1;
  for (const ch of q) {
    const i = t.indexOf(ch, last + 1);
    if (i < 0) return null;
    score += i - last - 1;
    last = i;
  }
  return score + (t.startsWith(q) ? -100 : t.includes(q) ? -50 : 0);
}

/** How many notes are above the pages in the quick switcher, before something is typed. */
const RECENT = 5;

interface Suggestion {
  id: string;
  title: string;
  note?: string;
  run: (newLeaf: boolean) => void;
}

/** Quick switcher (Alt+O) and command palette (Alt+P). */
export function Prompt({ kind, onClose }: { kind: "switcher" | "commands"; onClose: () => void }) {
  const ws = useWorkspace();
  const { label } = useKeyHint();
  const { showHidden } = useSettings();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const suggestions = useMemo<Suggestion[]>(() => {
    if (kind === "commands") {
      return ws.commands
        .filter((c) => !c.available || c.available())
        .map((c) => ({ c, score: fuzzyScore(query, c.name) }))
        .filter((x) => x.score !== null)
        .sort((a, b) => a.score! - b.score!)
        .map(({ c }) => ({ id: c.id, title: c.name, run: () => c.run() }));
    }

    const files = ws.vault
      .getFiles(showHidden)
      .map((f) => ({ f, score: fuzzyScore(query, f.path) }))
      .filter((x) => x.score !== null)
      .sort((a, b) => a.score! - b.score! || b.f.mtime - a.f.mtime)
      .slice(0, 50)
      .map(({ f }) => ({
        id: f.path,
        title: isMarkdown(f.path) || isBoard(f.path) ? stem(f.path) : basename(f.path),
        note: parentOf(f.path),
        run: (newLeaf: boolean) => ws.openFile(f.path, { newLeaf }),
      }));

    const views = viewsNow().flatMap(({ path, title }) => {
      const score = fuzzyScore(query, title);
      return score === null ? [] : [{ id: path, title, note: "Page", score, run: (newLeaf: boolean) => ws.openFile(path, { newLeaf }) }];
    });
    // The last notes come first; what was typed decides otherwise.
    if (!query.trim()) files.splice(RECENT, 0, ...views);
    else files.unshift(...views.filter((v) => v.score < 0));

    const exact = ws.vault.getFiles(showHidden).some((f) => stem(f.path).toLowerCase() === query.trim().toLowerCase());
    if (query.trim() && !exact) {
      files.push({
        id: "__create",
        title: query.trim(),
        note: "Enter to create",
        run: (newLeaf: boolean) => void ws.openLink(query.trim(), "", newLeaf),
      });
    }
    return files;
  }, [kind, query, ws, showHidden]);

  useEffect(() => {
    list.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const choose = (s: Suggestion | undefined, newLeaf: boolean) => {
    if (!s) return;
    onClose();
    s.run(newLeaf);
  };

  return (
    <div className="modal-container">
      <div className="modal-bg" onMouseDown={onClose} />
      <div className="prompt">
        <div className="prompt-input-container">
          <input
            className="prompt-input"
            autoFocus
            value={query}
            placeholder={kind === "commands" ? "Select a command..." : "Find or create a note..."}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
                e.preventDefault();
                setSelected((s) => Math.min(s + 1, suggestions.length - 1));
              } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
                e.preventDefault();
                setSelected((s) => Math.max(s - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(suggestions[selected], e.ctrlKey || e.metaKey);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
          />
        </div>
        <div className="prompt-results" ref={list}>
          {suggestions.length === 0 && <div className="suggestion-empty">No matches.</div>}
          {suggestions.map((s, i) => (
            <div
              key={s.id}
              className={`suggestion-item${i === selected ? " is-selected" : ""}`}
              onMouseMove={() => setSelected(i)}
              onClick={(e) => choose(s, e.ctrlKey || e.metaKey)}
            >
              <div className="suggestion-content">
                <div className="suggestion-title">{s.title}</div>
                {s.note && <div className="suggestion-note">{s.note}</div>}
              </div>
              {kind === "commands" && label(s.id) && <kbd className="suggestion-hotkey">{label(s.id)}</kbd>}
            </div>
          ))}
        </div>
        <div className="prompt-instructions">
          <span>
            <kbd>↑↓</kbd> to navigate
          </span>
          <span>
            <kbd>
              <CornerDownLeft size={10} />
            </kbd>{" "}
            to {kind === "commands" ? "use" : "open"}
          </span>
          {kind === "switcher" && (
            <span>
              <kbd>ctrl ↵</kbd> to open in new tab
            </span>
          )}
          <span>
            <kbd>esc</kbd> to dismiss
          </span>
        </div>
      </div>
    </div>
  );
}
