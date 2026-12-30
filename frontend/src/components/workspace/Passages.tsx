"use client";

import { Copy, Quote } from "@/components/ui/appIcons";
import { useEffect, useMemo, useRef, useState } from "react";
import { describe, mark, reveal } from "@/lib/cite/passages";
import { type Citation, citations, type Place } from "@/lib/cite/place";
import { type Passage, quoteBlock } from "@/lib/cite/quote";
import { hasRtl, readRange } from "@/lib/cite/rtl";
import { useFeature } from "@/lib/features";
import { key, stem } from "@/lib/vault/paths";
import { useVaultSnapshot } from "./hooks";
import { type Leaf, takeJump, useWorkspace, wasTaken } from "./WorkspaceContext";

interface Selected {
  range: Range;
  text: string;
}

/** Where a selection starts: the element that its place is described in, and the page number in a PDF. */
type Where = { root: Element; page?: number } | null;

export interface PassageTool {
  /** Something is selected. */
  selected: boolean;
  /** What is selected, with its place. */
  read: () => { text: string; place: Place } | null;
  clear: () => void;
}

/** What is selected at this moment; null when that is nothing, or somewhere else. */
function current({ selection, where }: { selection: () => Selection | null; where: (range: Range) => Where }): Selected | null {
  const now = selection();
  const range = now && now.rangeCount > 0 && !now.isCollapsed ? now.getRangeAt(0) : null;
  const text = range && where(range) ? now!.toString() : "";
  return range && text.trim() ? { range: range.cloneRange(), text } : null;
}

/** Watches what is selected. By looking again and again: not every browser tells about changes in a frame without scripts. */
export function usePassage(wanted: boolean, selection: () => Selection | null, where: (range: Range) => Where): PassageTool {
  const allowed = useFeature("citing");
  const on = wanted && allowed;
  const [selected, setSelected] = useState(false);
  const last = useRef<Selected | null>(null);
  const latest = useRef({ selection, where });
  useEffect(() => {
    latest.current = { selection, where };
  });

  useEffect(() => {
    if (!on) return;
    let empty = 0;
    const look = () => {
      const now = current(latest.current);
      if (now) {
        empty = 0;
        last.current = now;
        setSelected(true);
      } else if (++empty === 2) {
        // Not at once: a tap on the button can take the selection away before the button hears of it.
        last.current = null;
        setSelected(false);
      }
    };
    const timer = setInterval(look, 300);
    return () => {
      clearInterval(timer);
      last.current = null;
      setSelected(false);
    };
  }, [on]);

  return {
    selected,
    read: () => {
      // The selection may have grown since the last look. Without one, the tap on the button has taken it away.
      const chosen = current(latest.current) ?? last.current;
      const at = chosen && latest.current.where(chosen.range);
      if (!at) return null;
      const range = chosen.range.cloneRange();
      // A selection over several pages is found by its beginning.
      if (!at.root.contains(range.endContainer)) range.setEnd(at.root, at.root.childNodes.length);
      const place = describe(at.root, range, at.page);
      return place && { text: at.page && hasRtl(chosen.text) ? readRange(chosen.range) : chosen.text, place };
    },
    clear: () => {
      last.current = null;
      setSelected(false);
      latest.current.selection()?.removeAllRanges();
    },
  };
}

/** The passages of a file that notes quote, and the one to go to. */
export function useCited(leaf: Leaf, path: string) {
  const ws = useWorkspace();
  const snapshot = useVaultSnapshot(ws.vault);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => citations(ws.vault, path), [ws.vault, path, snapshot]);
  const text = JSON.stringify(all);
  // The same list as long as nothing in it is different, however often the vault changes.
  const on = useFeature("citing");
  const cited = useMemo(() => (on ? (JSON.parse(text) as Citation[]) : []), [on, text]);
  const jump = ws.jump?.leafId === leaf.id && ws.jump.place && key(ws.jump.path) === key(path) ? ws.jump : null;
  /** Opens the note that a highlight belongs to. */
  const open = (target: Element | null) => {
    const index = target?.closest?.<HTMLElement>("mark.nv-quote")?.dataset.place;
    const citation = index === undefined ? undefined : cited[Number(index)];
    if (citation) ws.openBeside(citation.note, leaf.id, { link: citation.link });
  };
  return { cited, jump, open };
}

/** Highlights the quoted passages of a page that is all there at once, and goes to one when asked. */
export function usePlaces(leaf: Leaf, path: string, root: () => Element | null, ready: number) {
  const ws = useWorkspace();
  const { cited, jump, open } = useCited(leaf, path);
  useEffect(() => {
    const el = ready ? root() : null;
    if (!el) return;
    const places = cited.map((c) => c.place);
    // Once more, in case its note is not saved yet.
    if (jump && !wasTaken(jump)) places.push(jump.place!);
    const found = mark(el, places);
    if (!jump || !takeJump(jump)) return;
    // It may be marked as one of the quotes already.
    const wanted = JSON.stringify(jump.place);
    const at = places.findIndex((p, i) => found[i] && JSON.stringify(p) === wanted);
    if (at < 0 || !reveal(el, at)) ws.notice("This passage is not on the page any more.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cited, jump, ready]);
  return { cited, open };
}

/** What can be done with the selected text. */
export function QuoteBar({ leaf, path, url, passage, places }: { leaf: Leaf; path: string; url?: string; passage: PassageTool; places: Citation[] }) {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  if (!passage.selected) return places.length === 0 ? null : <div className="quote-count">{places.length === 1 ? "1 quote" : `${places.length} quotes`}</div>;

  const read = (): Passage | null => {
    const now = passage.read();
    return now && { ...now, path, url };
  };
  const add = async () => {
    const selected = read();
    if (!selected || busy) return;
    setBusy(true);
    if (await ws.quote(leaf.id, selected)) passage.clear();
    setBusy(false);
  };
  const copy = async () => {
    const selected = read();
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(quoteBlock(selected, ws.vault.linkText(path, ""), stem(path)));
      ws.notice("Copied, with a link to the passage.");
      passage.clear();
    } catch {
      ws.notice("The browser does not allow copying here.");
    }
  };
  const note = ws.noteBeside(leaf.id);

  return (
    // The selection must survive the tap.
    <div className="quote-bar" role="toolbar" aria-label="Selected text" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
      <button className="mod-cta" onClick={() => void add()} disabled={busy}>
        <Quote size={16} />
        <span>Quote in {note ? `“${stem(note)}”` : "a new note"}</span>
      </button>
      <button onClick={() => void copy()} aria-label="Copy quote with link" title="Copy quote with link">
        <Copy size={16} />
      </button>
    </div>
  );
}
