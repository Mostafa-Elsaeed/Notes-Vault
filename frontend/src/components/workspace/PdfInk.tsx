"use client";

import { Check, Download, Eraser, Hand, Highlighter, Lasso, MoreVertical, PenLine, Redo2, Trash2, Undo2, ZoomIn, ZoomOut } from "@/components/ui/appIcons";
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { EntryStat } from "@/lib/api";
import { FingerGestures, type FingerMode, type View } from "@/lib/board/fingers";
import { type Point, Stroke } from "@/lib/board/ink";
import { inkPath } from "@/lib/pdf/files";
import { boxAround, INK_OPACITY, InkDocument, inLoop, type InkStroke, mergeInk, outline, parseInk, pathOf, toInk, touches, writeInk } from "@/lib/pdf/ink";
import { type BoardSettings, getSettings, updateSettings, useSettings } from "@/lib/settings";
import { key } from "@/lib/vault/paths";
import { FINGER_NAMES, InkOptions } from "./InkTools";
import { useWorkspace } from "./WorkspaceContext";

export type InkTool = "pen" | "highlighter" | "eraser" | "lasso";
export interface InkSelection {
  page: number;
  ids: Set<string>;
}

const TOOLS: { id: InkTool; name: string; icon: React.ReactNode }[] = [
  { id: "pen", name: "Pen", icon: <PenLine size={20} /> },
  { id: "highlighter", name: "Highlighter", icon: <Highlighter size={20} /> },
  { id: "eraser", name: "Eraser", icon: <Eraser size={20} /> },
  { id: "lasso", name: "Select by drawing around", icon: <Lasso size={20} /> },
];
/** From the widths of the whiteboard to the units of a page: a thin line is as thin as printed handwriting. */
const PAGE_WIDTH = 2.5;
/** In pixels on the screen. */
const ERASER = 9;
const SAVE_DELAY = 1500;

// ---------- the file ----------

/** What is written on a PDF, kept up to date with other devices; null while it loads. */
export function usePdfInk(pdf: string, on: boolean): InkDocument | null {
  const { vault, saves, notice } = useWorkspace();
  const [doc, setDoc] = useState<InkDocument | null>(null);

  useEffect(() => {
    if (!on) return;
    const path = inkPath(pdf);
    let cancelled = false;
    /** The lines as the server last had them, to tell what has changed here since. */
    let known: InkStroke[] = [];
    let written: string | null = null;
    let current: InkDocument | null = null;
    let damaged = false;

    const save = () =>
      saves.schedule(
        path,
        () => {
          written = writeInk(current!.all());
          return written;
        },
        SAVE_DELAY,
      );

    const receive = async (e: EntryStat) => {
      if (key(e.path) !== key(path) || !current) return;
      const text = await vault.read(path);
      if (cancelled) return;
      const theirs = parseInk(text);
      if (text !== written) {
        const merged = mergeInk(known, current.all(), theirs);
        const news = writeInk(merged) !== writeInk(theirs);
        current.receive(merged);
        if (news) save();
      }
      known = theirs;
    };
    const failed = (e: unknown) => console.error("What is written on the PDF could not be updated", e);
    const refs = (["create", "modify"] as const).map((name) => vault.on(name, (e: EntryStat) => void receive(e).catch(failed)));

    void (async () => {
      try {
        await saves.flush(path);
        known = vault.exists(path) ? parseInk(await vault.refresh(path)) : [];
      } catch (e) {
        // Writing now could replace what is in there.
        damaged = true;
        if (!cancelled) notice(`What is written on this PDF could not be opened: ${(e as Error).message}`);
      }
      if (cancelled || damaged) return;
      current = new InkDocument(known, save);
      setDoc(current);
    })();
    return () => {
      cancelled = true;
      for (const ref of refs) vault.offref(ref);
      setDoc(null);
    };
  }, [vault, saves, notice, pdf, on]);
  return doc;
}

const nothing = () => () => {};
const NO_STROKES: InkStroke[] = [];

// ---------- finished lines ----------

const Line = memo(function Line({ stroke }: { stroke: InkStroke }) {
  return <path d={pathOf(stroke)} fill={stroke.color} fillOpacity={INK_OPACITY[stroke.tool]} className={`is-${stroke.tool}`} />;
});

/** The lines on one page. Drawn as shapes, so they are sharp at every size. */
export function InkLayer({ doc, page, width, height, selection }: { doc: InkDocument | null; page: number; width: number; height: number; selection: InkSelection | null }) {
  const strokes = useSyncExternalStore(
    doc?.subscribe ?? nothing,
    () => doc?.on(page) ?? NO_STROKES,
    () => NO_STROKES,
  );
  if (!strokes.length) return null;
  const ids = selection?.page === page ? selection.ids : null;
  const chosen = ids ? strokes.filter((s) => ids.has(s.id)) : [];
  const box = boxAround(chosen);
  return (
    <svg className="pdf-ink" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {strokes.map((s) => (ids?.has(s.id) ? null : <Line key={s.id} stroke={s} />))}
      {box && (
        <g className="pdf-ink-chosen">
          {chosen.map((s) => (
            <Line key={s.id} stroke={s} />
          ))}
          <rect x={box.left - 4} y={box.top - 4} width={box.right - box.left + 8} height={box.bottom - box.top + 8} rx={3} vectorEffect="non-scaling-stroke" />
        </g>
      )}
    </svg>
  );
}

// ---------- writing ----------

type Drawing = { pointer: number; type: string; page: number; element: HTMLElement; left: number; top: number; scale: number } & (
  | { kind: "line"; stroke: Stroke; tool: "pen" | "highlighter" }
  | { kind: "loop"; loop: Point[] }
  | { kind: "erase"; at: Point; step: { open: boolean } }
  | { kind: "move"; from: Point; by: Point; strokes: InkStroke[] }
);

/**
 * Takes over the pen, the mouse and the fingers on the pages while something is written. A line is drawn on a layer over
 * the pages until it is finished, so there is nothing to wait for. Fingers scroll and zoom, and the writing hand is
 * ignored, like on a whiteboard.
 */
export function useInkSurface({
  scroller,
  canvas,
  doc,
  tool,
  selection,
  setSelection,
  getScale,
  setScale,
}: {
  scroller: React.RefObject<HTMLDivElement | null>;
  canvas: React.RefObject<HTMLCanvasElement | null>;
  /** null while nothing can be written */
  doc: InkDocument | null;
  tool: InkTool;
  selection: InkSelection | null;
  setSelection: (selection: InkSelection | null) => void;
  /** Pixels for a unit of the page */
  getScale: () => number;
  /** Called again and again while two fingers zoom; false when that is too small or too large. */
  setScale: (scale: number) => boolean;
}) {
  const { board } = useSettings();
  const { notice } = useWorkspace();
  const live = useRef<{ tool: InkTool; board: BoardSettings; selection: InkSelection | null }>({ tool, board, selection });
  useEffect(() => {
    live.current = { tool, board, selection };
  }, [tool, board, selection]);

  useEffect(() => {
    const area = scroller.current;
    const sheet = canvas.current;
    if (!doc || !area || !sheet) return;
    const context = sheet.getContext("2d")!;
    const roles = new Map<number, "ink" | "finger">();
    let drawing: Drawing | null = null;
    let penSeen = false;
    let lastType = "";

    // ----- fingers

    let speed = { x: 0, y: 0, time: 0 };
    let gliding = 0;
    const stopGliding = () => cancelAnimationFrame(gliding);
    const view = (): View => {
      const zoom = getScale();
      return { x: -area.scrollLeft / zoom, y: -area.scrollTop / zoom, zoom };
    };
    const gestures = new FingerGestures(
      view,
      ({ x, y, zoom }) => {
        const changed = Math.abs(zoom - getScale()) > 1e-6;
        if (changed && !setScale(zoom)) return;
        const { scrollLeft, scrollTop } = area;
        area.scrollLeft = -x * zoom;
        area.scrollTop = -y * zoom;
        const now = performance.now();
        const passed = Math.max(1, now - speed.time);
        const part = Math.min(1, passed / 50);
        speed = changed
          ? { x: 0, y: 0, time: now }
          : {
              x: speed.x * (1 - part) + ((area.scrollLeft - scrollLeft) / passed) * part,
              y: speed.y * (1 - part) + ((area.scrollTop - scrollTop) / passed) * part,
              time: now,
            };
      },
      (fingers) => fingers === 2 && doc.undo(),
    );
    /** Goes on scrolling after a finger was lifted, like the browser does. */
    const glide = () => {
      let last = performance.now();
      if (last - speed.time > 60) return;
      const step = (now: number) => {
        const passed = now - last;
        last = now;
        area.scrollLeft += speed.x * passed;
        area.scrollTop += speed.y * passed;
        const slower = 0.996 ** passed;
        speed = { x: speed.x * slower, y: speed.y * slower, time: now };
        if (Math.hypot(speed.x, speed.y) > 0.03) gliding = requestAnimationFrame(step);
      };
      gliding = requestAnimationFrame(step);
    };

    // ----- the layer for what is being drawn

    const paint = (predicted: PointerEvent[] = []) => {
      const ratio = sheet.width / sheet.clientWidth || 1;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, sheet.width, sheet.height);
      if (!drawing || drawing.kind === "move") return;
      const { left, top, scale, element } = drawing;
      const box = sheet.getBoundingClientRect();
      context.save();
      context.setTransform(scale * ratio, 0, 0, scale * ratio, (left - box.left) * ratio, (top - box.top) * ratio);
      context.beginPath();
      context.rect(0, 0, element.clientWidth / scale, element.clientHeight / scale);
      context.clip();
      if (drawing.kind === "line") {
        const { stroke, tool: which } = drawing;
        const ink = toInk(stroke, 0, which);
        for (const e of predicted) {
          const [x, y] = place(e, drawing);
          ink.points.push(stroke.simulatePressure ? [x, y] : [x, y, e.pressure]);
        }
        sheet.style.mixBlendMode = which === "highlighter" ? "multiply" : "normal";
        context.globalAlpha = INK_OPACITY[which];
        context.fillStyle = stroke.strokeColor;
        context.fill(new Path2D(outline(ink, !predicted.length)));
      } else {
        sheet.style.mixBlendMode = "normal";
        context.strokeStyle = "#6965db";
        context.lineWidth = 1.5 / scale;
        context.beginPath();
        if (drawing.kind === "erase") context.arc(drawing.at[0], drawing.at[1], ERASER / scale, 0, 2 * Math.PI);
        else {
          context.setLineDash([6 / scale, 4 / scale]);
          for (const [x, y] of drawing.loop) context.lineTo(x, y);
        }
        context.stroke();
      }
      context.restore();
    };

    const place = (e: { clientX: number; clientY: number }, { left, top, scale }: { left: number; top: number; scale: number }): Point => [
      (e.clientX - left) / scale,
      (e.clientY - top) / scale,
    ];
    const touch = (e: PointerEvent) => {
      const { left, top } = area.getBoundingClientRect();
      return { id: e.pointerId, x: e.clientX - left, y: e.clientY - top, size: Math.max(e.width, e.height), time: e.timeStamp };
    };
    const hold = (e: Event) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    };
    const capture = (e: PointerEvent) => {
      // Not the page: it may be taken away while it is scrolled off the screen.
      try {
        area.setPointerCapture(e.pointerId);
      } catch {
        /* lifted already */
      }
    };

    const start = (e: PointerEvent) => {
      const element = (e.target as Element).closest<HTMLElement>("[data-page]");
      const { tool: chosen, board: options, selection: selected } = live.current;
      if (!element) return setSelection(null);
      // The other end of some pens is an eraser.
      const now = e.button === 5 ? "eraser" : chosen;
      const { left, top } = element.getBoundingClientRect();
      const base = { pointer: e.pointerId, type: e.pointerType, page: Number(element.dataset.page), element, left, top, scale: getScale() };
      const at = place(e, base);
      if (now === "eraser") {
        drawing = { ...base, kind: "erase", at, step: { open: false } };
        erase(drawing, at);
      } else if (now === "lasso") {
        const strokes = selected?.page === base.page ? doc.on(base.page).filter((s) => selected.ids.has(s.id)) : [];
        const box = boxAround(strokes);
        const edge = 12 / base.scale;
        if (box && at[0] > box.left - edge && at[0] < box.right + edge && at[1] > box.top - edge && at[1] < box.bottom + edge) {
          drawing = { ...base, kind: "move", from: at, by: [0, 0], strokes };
        } else {
          setSelection(null);
          drawing = { ...base, kind: "loop", loop: [at] };
        }
      } else {
        const { color, width } = options[now];
        // A highlighter is a felt tip of one width.
        const pressure = now === "highlighter" ? 0.5 : e.pressure;
        const noPressure = now === "pen" && e.pointerType !== "pen";
        drawing = { ...base, kind: "line", tool: now, stroke: new Stroke(at[0], at[1], pressure, color, width * PAGE_WIDTH, 100, noPressure) };
      }
    };

    const erase = (drawn: Extract<Drawing, { kind: "erase" }>, to: Point) => {
      const hit = doc.on(drawn.page).filter((s) => touches(s, drawn.at, to, ERASER / drawn.scale));
      drawn.at = to;
      if (hit.length) doc.remove(hit, drawn.step);
    };

    const shift = (element: HTMLElement, by: Point | null) => {
      const group = element.querySelector(".pdf-ink-chosen");
      if (by) group?.setAttribute("transform", `translate(${by[0]} ${by[1]})`);
      else group?.removeAttribute("transform");
    };

    const finish = () => {
      const done = drawing;
      drawing = null;
      if (!done) return;
      if (done.kind === "line") {
        // In the same moment that it leaves the layer.
        flushSync(() => doc.add(toInk(done.stroke, done.page, done.tool)));
      } else if (done.kind === "loop") {
        const caught = doc.on(done.page).filter((s) => inLoop(s, done.loop));
        setSelection(caught.length ? { page: done.page, ids: new Set(caught.map((s) => s.id)) } : null);
      } else if (done.kind === "move") {
        if (done.by[0] || done.by[1]) flushSync(() => doc.move(done.strokes, ...done.by));
        shift(done.element, null);
      }
      paint();
    };

    const down = (e: PointerEvent) => {
      // The scroll bars
      const box = area.getBoundingClientRect();
      if (e.target === area && (e.clientX > box.left + area.clientWidth || e.clientY > box.top + area.clientHeight)) return;
      lastType = e.pointerType;
      stopGliding();
      const { board: options } = live.current;
      if (e.pointerType === "pen") {
        penSeen = true;
        gestures.penStarts(e.timeStamp);
      }
      if (e.pointerType === "touch") {
        hold(e);
        if (options.fingers !== "draw") {
          roles.set(e.pointerId, "finger");
          capture(e);
          speed = { x: 0, y: 0, time: 0 };
          if (options.fingers === "move") gestures.down(touch(e));
          return;
        }
        if (drawing) {
          // A second finger: this is a zoom, not a line. What the eraser took away already stays away.
          roles.set(e.pointerId, "finger");
          capture(e);
          if (drawing.type !== "touch") return;
          const { pointer, element } = drawing;
          drawing = null;
          shift(element, null);
          paint();
          roles.set(pointer, "finger");
          speed = { x: 0, y: 0, time: 0 };
          gestures.down({ id: pointer, x: lastTouch.x, y: lastTouch.y, size: 0, time: e.timeStamp });
          gestures.down(touch(e));
          return;
        }
        if ([...roles.values()].includes("finger")) {
          roles.set(e.pointerId, "finger");
          capture(e);
          return gestures.down(touch(e));
        }
        lastTouch = touch(e);
      }
      if (e.button !== 0 && e.button !== 5) return;
      hold(e);
      if (drawing) return;
      start(e);
      if (!drawing) return;
      roles.set(e.pointerId, "ink");
      capture(e);
      // Away from the note beside it: Ctrl + Z is for this page now, and a keyboard on the screen closes.
      (document.activeElement as HTMLElement | null)?.blur?.();
      paint();
    };
    let lastTouch = { x: 0, y: 0 };

    const move = (e: PointerEvent) => {
      const role = roles.get(e.pointerId);
      if (!role) return;
      hold(e);
      if (role === "finger") return gestures.move(touch(e));
      if (drawing?.pointer !== e.pointerId) return;
      if (e.pointerType === "touch") lastTouch = touch(e);
      const all = e.getCoalescedEvents?.() ?? [];
      for (const part of all.length ? all : [e]) {
        const at = place(part, drawing);
        if (drawing.kind === "line") drawing.stroke.add(at[0], at[1], drawing.tool === "highlighter" ? 0.5 : part.pressure, drawing.scale);
        else if (drawing.kind === "loop") drawing.loop.push(at);
        else if (drawing.kind === "erase") erase(drawing, at);
        else drawing.by = [at[0] - drawing.from[0], at[1] - drawing.from[1]];
      }
      if (drawing.kind === "move") shift(drawing.element, drawing.by);
      else paint(drawing.kind === "line" && drawing.tool === "pen" ? e.getPredictedEvents?.() : []);
    };

    const up = (e: PointerEvent) => {
      if (e.pointerType === "pen") gestures.penEnds(e.timeStamp);
      const role = roles.get(e.pointerId);
      if (!role) return;
      hold(e);
      roles.delete(e.pointerId);
      if (role === "ink") {
        // Also when the system takes the pen away: what is written stays.
        if (drawing?.pointer === e.pointerId) finish();
        return;
      }
      if (e.type === "pointercancel") gestures.cancel();
      else {
        gestures.up(e.pointerId, e.timeStamp);
        if (![...roles.values()].includes("finger")) glide();
      }
      if (!penSeen && !fingerHintShown && live.current.board.fingers === "move") {
        fingerHintShown = true;
        notice("Fingers move the page. To write with a finger, change it with the hand button.");
      }
    };

    /** The browser's own reactions to touches: long presses, double taps, handwriting input. */
    const touchesStart = (e: TouchEvent) => hold(e);
    const clicks = (e: Event) => {
      if (e.type !== "contextmenu" || lastType !== "mouse") hold(e);
    };
    const keys = (e: KeyboardEvent) => {
      if (!area.closest(".workspace-leaf.mod-active") || (e.target as Element).closest?.("input, textarea, select, [contenteditable=true], .modal")) return;
      const name = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (name === "z" || name === "y")) {
        hold(e);
        if (name === "y" || e.shiftKey) doc.redo();
        else doc.undo();
      } else if ((name === "delete" || name === "backspace") && live.current.selection) {
        hold(e);
        const { page, ids } = live.current.selection;
        doc.remove(doc.on(page).filter((s) => ids.has(s.id)));
        setSelection(null);
      }
    };

    const observer = new ResizeObserver(() => {
      const ratio = window.devicePixelRatio || 1;
      sheet.width = Math.round(sheet.clientWidth * ratio);
      sheet.height = Math.round(sheet.clientHeight * ratio);
      paint();
    });
    observer.observe(sheet);

    const options = { capture: true, passive: false };
    const listeners: [string, (e: never) => void][] = [
      ["pointerdown", down],
      ["pointermove", move],
      ["pointerup", up],
      ["pointercancel", up],
      ["touchstart", touchesStart],
      ["touchmove", touchesStart],
      ["touchend", touchesStart],
      ["mousedown", clicks],
      ["click", clicks],
      ["dblclick", clicks],
      ["contextmenu", clicks],
    ];
    for (const [name, fn] of listeners) area.addEventListener(name, fn as EventListener, options);
    window.addEventListener("keydown", keys, true);
    return () => {
      stopGliding();
      if (drawing?.kind === "line") doc.add(toInk(drawing.stroke, drawing.page, drawing.tool));
      drawing = null;
      paint();
      observer.disconnect();
      for (const [name, fn] of listeners) area.removeEventListener(name, fn as EventListener, options);
      window.removeEventListener("keydown", keys, true);
    };
  }, [doc, scroller, canvas, setSelection, getScale, setScale, notice]);
}

let fingerHintShown = false;

// ---------- the toolbar ----------

export function InkToolbar({
  pdf,
  doc,
  tool,
  setTool,
  selection,
  setSelection,
  onZoom,
  onSave,
  onClose,
}: {
  /** Path of the PDF */
  pdf: string;
  doc: InkDocument;
  tool: InkTool;
  setTool: (tool: InkTool) => void;
  selection: InkSelection | null;
  setSelection: (selection: InkSelection | null) => void;
  onZoom: (by: 1 | -1) => void;
  onSave: (e: React.MouseEvent) => void;
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const { board } = useSettings();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const head = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!optionsOpen) return;
    // Writing closes them.
    const close = (e: Event) => !head.current?.contains(e.target as Node) && setOptionsOpen(false);
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [optionsOpen]);

  const button = (name: string, icon: React.ReactNode, onClick: (e: React.MouseEvent) => void, on?: boolean) => (
    <button className={`clickable-icon${on ? " is-active" : ""}`} aria-label={name} title={name} aria-pressed={on} onClick={onClick}>
      {icon}
    </button>
  );
  const pick = (id: InkTool) => {
    setOptionsOpen(id === tool && !optionsOpen);
    setTool(id);
    setSelection(null);
  };
  const below = (e: React.MouseEvent) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    return { clientX: left, clientY: bottom + 4 };
  };
  const chooseFingers = (at: ReturnType<typeof below>) =>
    ws.showMenu(
      at,
      (["move", "ignore", "draw"] as FingerMode[]).map((fingers) => ({
        title: FINGER_NAMES[fingers],
        icon: fingers === board.fingers ? "✓" : null,
        onClick: () => updateSettings({ board: { ...getSettings().board, fingers } }),
      })),
    );
  const removeSelected = useCallback(() => {
    if (selection) doc.remove(doc.on(selection.page).filter((s) => selection.ids.has(s.id)));
    setSelection(null);
  }, [doc, selection, setSelection]);
  const more = (e: React.MouseEvent) => {
    const at = below(e);
    ws.showMenu(at, [
      { title: FINGER_NAMES[board.fingers], icon: <Hand size={16} />, onClick: () => chooseFingers(at) },
      { title: "Zoom in", icon: <ZoomIn size={16} />, onClick: () => onZoom(1) },
      { title: "Zoom out", icon: <ZoomOut size={16} />, onClick: () => onZoom(-1) },
      ...ws.pdfItems(pdf),
    ]);
  };

  return (
    <div className="board pdf-ink-tools">
      <div className="board-head" ref={head}>
        <div className="board-bar" role="toolbar" aria-label="Write on the PDF">
          {button("Stop writing", <Check size={20} />, onClose)}
          <div className="board-group">
            {TOOLS.map(({ id, name, icon }) => (
              <span key={id}>{button(name, icon, () => pick(id), tool === id)}</span>
            ))}
          </div>
          {(tool === "pen" || tool === "highlighter") && <InkOptions tool={tool} open={optionsOpen} setOpen={setOptionsOpen} />}
          {tool === "lasso" && selection && <div className="board-options">{button("Delete selected", <Trash2 size={20} />, removeSelected)}</div>}
          <div className="board-group board-end">
            {button("Undo", <Undo2 size={20} />, () => doc.undo())}
            {button("Redo", <Redo2 size={20} />, () => doc.redo())}
            {button("Zoom out", <ZoomOut size={20} />, () => onZoom(-1))}
            {button("Zoom in", <ZoomIn size={20} />, () => onZoom(1))}
            {button(FINGER_NAMES[board.fingers], <Hand size={20} />, (e) => chooseFingers(below(e)))}
            {button("Download", <Download size={20} />, onSave)}
          </div>
          <div className="board-group board-short-end">
            {button("Undo", <Undo2 size={20} />, () => doc.undo())}
            {button("Redo", <Redo2 size={20} />, () => doc.redo())}
            {button("More tools", <MoreVertical size={20} />, more)}
          </div>
        </div>
      </div>
    </div>
  );
}
