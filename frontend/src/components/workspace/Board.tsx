"use client";

import "@excalidraw/excalidraw/index.css";
import {
  CaptureUpdateAction,
  Excalidraw,
  getCommonBounds,
  getFreeDrawSvgPath,
  hashElementsVersion,
  MainMenu,
  newElementWith,
  restoreElements,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawFreeDrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { ArrowLeft, ArrowRight, Eraser, FileText, Hand, Highlighter, ExternalLink, FilePlus, ImageDown, Lasso, Maximize, Minimize, MoreVertical, PenLine, Redo2, Shapes, Sparkles, Trash2, Undo2 } from "@/components/ui/appIcons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { EntryStat } from "@/lib/api";
import { type BoardElement, type BoardFile, mergeBoards, type Paper, PAPER_LINE, PAPERS, parseBoard, sameElements, writeBoard } from "@/lib/board/file";
import { FingerGestures, type View } from "@/lib/board/fingers";
import { isCaught, type Point, Stroke } from "@/lib/board/ink";
import { targetOf } from "@/lib/board/links";
import { boardPicture } from "@/lib/board/picture";
import { DRAGGED, draggedPaths } from "@/lib/draggedFiles";
import { useFeature } from "@/lib/features";
import { type BoardSettings, type BoardTool, getSettings, updateSettings, useSettings } from "@/lib/settings";
import { key, parentOf, stem } from "@/lib/vault/paths";
import { BoardAi } from "./BoardAi";
import { BoardFiles } from "./BoardFiles";
import { FINGER_NAMES, InkOptions, INKS } from "./InkTools";
import { useBoardCards } from "./useBoardCards";
import { useWorkspace } from "./WorkspaceContext";

const TOOLS: { id: BoardTool; name: string; icon: React.ReactNode }[] = [
  { id: "pen", name: "Pen", icon: <PenLine size={20} /> },
  { id: "highlighter", name: "Highlighter", icon: <Highlighter size={20} /> },
  { id: "eraser", name: "Eraser", icon: <Eraser size={20} /> },
  { id: "lasso", name: "Select by drawing around", icon: <Lasso size={20} /> },
  { id: "shapes", name: "Shapes, text and images", icon: <Shapes size={20} /> },
];
const PAPER_NAMES: Record<Paper, string> = { blank: "Blank", ruled: "Lines", grid: "Grid", dots: "Dots" };
/** Boards are large files, so they are saved after a longer break than notes. */
const SAVE_DELAY = 1500;

/** So long after the last line, the writer is taken to pause. */
const PEN_PAUSE = 400;

/** Where each board was last looked at, until the page is closed. */
const views = new Map<string, View>();
let fingerHintShown = false;

type Scene = { elements: readonly ExcalidrawElement[]; appState: AppState; files: BinaryFiles };
type Drawing = { pointer: number; type: string; left: number; top: number } & ({ stroke: Stroke } | { loop: Point[] });

const paperState = (paper: Paper) => ({ viewBackgroundColor: paper === "blank" ? "#ffffff" : "transparent" });
const newId = () => Array.from({ length: 2 }, () => Math.random().toString(36).slice(2, 12)).join("");

/**
 * A whiteboard for handwriting. Excalidraw keeps the elements, the undo history and the shape tools. Ink is drawn here,
 * on a layer of its own: with every position the pen reports, its pressure, and nothing to wait for. Fingers and the
 * writing hand never reach Excalidraw unless the user wants to write with them.
 */
export function Board({ path, file, active, nav }: { path: string; file: BoardFile; active: boolean; nav: React.ReactNode }) {
  const ws = useWorkspace();
  const { vault, saves, notice } = ws;
  const settings = useSettings();
  const { board } = settings;
  const [excalidraw, setExcalidraw] = useState<ExcalidrawImperativeAPI | null>(null);
  const [tool, setTool] = useState<BoardTool>("pen");
  const [paper, setPaper] = useState(file.paper);
  const [hasSelection, setHasSelection] = useState(false);
  const [full, setFull] = useState(false);
  const [asking, setAsking] = useState<"files" | "ai" | null>(null);
  const cards = useBoardCards(path, excalidraw);
  /** Locked folders are private: nothing in them goes to an AI. */
  const aiOn = useFeature("boardAi") && !vault.lockOf(path);
  /** On narrow screens the widths and colors only show when asked for. */
  const [optionsOpen, setOptionsOpen] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);

  // ---------- saving, and changes from other devices ----------

  /** The board as the server last had it, to tell what has changed here since. */
  const known = useRef(file);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  useEffect(() => {
    api.current = excalidraw;
  }, [excalidraw]);
  const written = useRef<string | null>(null);
  const scene = useRef<Scene | null>(null);
  const savedHash = useRef<number | null>(null);
  const paperRef = useRef(paper);

  /** Hands lines that are still on the ink layer to Excalidraw. */
  const settle = useRef(() => {});

  const save = useCallback(() => {
    saves.schedule(
      path,
      () => {
        settle.current();
        // Not asked from Excalidraw: it may be closed, and empty, by now.
        written.current = writeBoard({ ...scene.current!, paper: paperRef.current });
        return written.current;
      },
      SAVE_DELAY,
    );
  }, [saves, path]);

  const onChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      if (appState.isLoading) return;
      scene.current = { elements, appState, files };
      // What fingers may do is decided here, not by Excalidraw's own pen mode.
      if (appState.penMode) api.current?.updateScene({ appState: { penMode: false }, captureUpdate: CaptureUpdateAction.NEVER });
      setHasSelection(Object.keys(appState.selectedElementIds).length > 0);
      const hash = hashElementsVersion(elements);
      if (savedHash.current !== null && savedHash.current !== hash) save();
      savedHash.current = hash;
    },
    [save],
  );

  const changePaper = (next: Paper) => {
    paperRef.current = next;
    setPaper(next);
    excalidraw?.updateScene({ appState: paperState(next), captureUpdate: CaptureUpdateAction.NEVER });
    updateSettings({ board: { ...getSettings().board, paper: next } });
    save();
  };

  useEffect(() => {
    if (!excalidraw) return;
    const ref = vault.on("modify", (e: EntryStat) => {
      const text = key(e.path) === key(path) ? vault.cachedRead(path) : undefined;
      if (text === undefined || !scene.current) return;
      let theirs: BoardFile;
      try {
        theirs = parseBoard(text);
      } catch {
        return;
      }
      if (text === written.current) {
        known.current = theirs;
        return;
      }
      const { elements, files } = scene.current;
      const mine: BoardFile = { elements: elements as ExcalidrawElement[], appState: {}, files, paper: paperRef.current };
      const merged = mergeBoards({ ...known.current, appState: {} }, mine, theirs);
      known.current = theirs;
      if (merged.paper !== paperRef.current) {
        paperRef.current = merged.paper;
        setPaper(merged.paper);
      }
      if (!sameElements(merged.elements, mine.elements)) {
        const next = restoreElements(merged.elements as ExcalidrawElement[], null);
        savedHash.current = hashElementsVersion(next);
        excalidraw.addFiles(Object.values(theirs.files) as BinaryFileData[]);
        excalidraw.updateScene({ elements: next, appState: paperState(merged.paper), captureUpdate: CaptureUpdateAction.NEVER });
      }
      if (!sameElements(merged.elements, theirs.elements)) save();
    });
    return () => vault.offref(ref);
  }, [excalidraw, vault, path, save]);

  // Coming back to the board: another device may have written on it.
  useEffect(() => {
    if (!active || !excalidraw) return;
    const refresh = async () => {
      if (document.visibilityState !== "visible") return void saves.flush(path);
      await saves.flush(path);
      // Without a connection the board stays as it is.
      await vault.refresh(path).catch(() => {});
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    void refresh();
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [active, excalidraw, vault, saves, path]);

  // ---------- view ----------

  const [initialData] = useState<ExcalidrawInitialDataState>(() => {
    const view = views.get(key(path));
    // Like a page: from its top left corner, below the options of the pen.
    const [left, top] = file.elements.length ? getCommonBounds(file.elements as ExcalidrawElement[]) : [0, 0];
    const start = view ?? { x: 40 - left, y: 80 - top, zoom: 1 };
    return {
      elements: file.elements as ExcalidrawElement[],
      files: file.files as BinaryFiles,
      appState: {
        ...(file.appState as Partial<AppState>),
        ...paperState(file.paper),
        scrollX: start.x,
        scrollY: start.y,
        zoom: { value: start.zoom as AppState["zoom"]["value"] },
      },
    };
  });

  /** Moves the paper with the board. */
  const onScrollChange = useCallback(
    (x: number, y: number, zoom: { value: number }) => {
      views.set(key(path), { x, y, zoom: zoom.value });
      const el = stage.current;
      if (!el) return;
      let line = PAPER_LINE * zoom.value;
      while (line < 14) line *= 2;
      el.style.setProperty("--paper-line", `${line}px`);
      el.style.setProperty("--paper-x", `${(x * zoom.value) % line}px`);
      el.style.setProperty("--paper-y", `${(y * zoom.value) % line}px`);
    },
    [path],
  );
  useEffect(() => {
    if (!excalidraw) return;
    const { scrollX, scrollY, zoom } = excalidraw.getAppState();
    onScrollChange(scrollX, scrollY, zoom);
    return excalidraw.onScrollChange(onScrollChange);
  }, [excalidraw, onScrollChange]);

  const press = useCallback((button: "undo" | "redo") => {
    settle.current();
    stage.current?.querySelector<HTMLButtonElement>(`[data-testid="button-${button}"]`)?.click();
  }, []);

  // ---------- pen and fingers ----------

  const live = useRef<{ tool: BoardTool; board: BoardSettings }>({ tool, board });
  useEffect(() => {
    live.current = { tool, board };
  }, [tool, board]);

  useEffect(() => {
    if (!excalidraw) return;
    settle.current();
    excalidraw.setActiveTool({ type: tool === "eraser" ? "eraser" : "selection" });
    excalidraw.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.NEVER });
  }, [excalidraw, tool]);

  useEffect(() => {
    const area = stage.current;
    const canvas = ink.current;
    if (!excalidraw || !area || !canvas) return;
    const context = canvas.getContext("2d")!;
    const roles = new Map<number, "ink" | "finger">();
    let drawing: Drawing | null = null;
    /**
     * Finished lines. Excalidraw needs a moment to take one over, longer the fuller the board is, so they wait here
     * until the pen rests: the next letter must not wait for the last one.
     */
    let waiting: { stroke: Stroke; path: Path2D }[] = [];
    /** Lines that Excalidraw has and will show in a moment. */
    let leaving: typeof waiting = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastType = "";
    let space = false;
    let penSeen = false;

    const view = (): View => {
      const { scrollX, scrollY, zoom } = excalidraw.getAppState();
      return { x: scrollX, y: scrollY, zoom: zoom.value };
    };
    const gestures = new FingerGestures(
      view,
      ({ x, y, zoom }) =>
        // At once: a line that starts in the same moment must start where the page is then.
        flushSync(() =>
          excalidraw.updateScene({
            appState: { scrollX: x, scrollY: y, zoom: { value: zoom as AppState["zoom"]["value"] } },
            captureUpdate: CaptureUpdateAction.NEVER,
          }),
        ),
      (fingers) => fingers === 2 && press("undo"),
    );

    /** The same shape that Excalidraw will give the line. */
    const outline = (stroke: Stroke, ahead: { point: Point; pressure: number }[] | null) => {
      const element = stroke.toElement("");
      return new Path2D(
        getFreeDrawSvgPath({
          ...element,
          points: ahead ? [...element.points, ...ahead.map((a) => a.point)] : element.points,
          pressures: ahead && !stroke.simulatePressure ? [...element.pressures, ...ahead.map((a) => a.pressure)] : element.pressures,
          lastCommittedPoint: ahead ? null : element.lastCommittedPoint,
        } as unknown as ExcalidrawFreeDrawElement),
      );
    };

    const paint = (predicted: PointerEvent[] = []) => {
      const { x, y, zoom } = view();
      const scale = zoom * (canvas.width / canvas.clientWidth || 1);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      const fill = (stroke: Stroke, path: Path2D) => {
        context.setTransform(scale, 0, 0, scale, (x + stroke.x) * scale, (y + stroke.y) * scale);
        context.globalAlpha = stroke.opacity / 100;
        context.fillStyle = stroke.strokeColor;
        context.fill(path);
      };
      for (const line of [...leaving, ...waiting]) fill(line.stroke, line.path);
      if (drawing && "stroke" in drawing) {
        const { stroke } = drawing;
        const ahead = predicted.map((e) => {
          const [px, py] = place(e, drawing!);
          return { point: [px - stroke.x, py - stroke.y] as Point, pressure: e.pressure };
        });
        fill(stroke, outline(stroke, ahead));
      }
      if (drawing && "loop" in drawing) {
        context.setTransform(scale, 0, 0, scale, x * scale, y * scale);
        context.globalAlpha = 1;
        context.strokeStyle = "#6965db";
        context.lineWidth = 1.5 / zoom;
        context.setLineDash([6 / zoom, 4 / zoom]);
        context.beginPath();
        for (const [px, py] of drawing.loop) context.lineTo(px, py);
        context.stroke();
        context.setLineDash([]);
      }
    };

    const place = (e: { clientX: number; clientY: number }, { left, top }: { left: number; top: number }): Point => {
      const { x, y, zoom } = view();
      return [(e.clientX - left) / zoom - x, (e.clientY - top) / zoom - y];
    };
    const touch = (e: PointerEvent) => {
      const { left, top } = area.getBoundingClientRect();
      return { id: e.pointerId, x: e.clientX - left, y: e.clientY - top, size: Math.max(e.width, e.height), time: e.timeStamp };
    };
    const hold = (e: Event) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    };

    /** With something selected, the pen moves or resizes it instead of drawing another loop. */
    const onSelection = ([x, y]: Point) => {
      const { selectedElementIds, zoom } = excalidraw.getAppState();
      const chosen = excalidraw.getSceneElements().filter((el) => selectedElementIds[el.id]);
      if (!chosen.length) return false;
      const [x1, y1, x2, y2] = getCommonBounds(chosen);
      const edge = 28 / zoom.value;
      return x > x1 - edge && x < x2 + edge && y > y1 - edge && y < y2 + edge;
    };

    const start = (e: PointerEvent) => {
      const { tool: now, board: options } = live.current;
      const { left, top } = area.getBoundingClientRect();
      const base = { pointer: e.pointerId, type: e.pointerType, left, top };
      const [x, y] = place(e, base);
      if (now === "lasso") {
        if (onSelection([x, y])) return false;
        drawing = { ...base, loop: [[x, y]] };
      } else {
        const which = now === "highlighter" ? "highlighter" : "pen";
        const { color, width } = options[which];
        // A highlighter is a felt tip of one width.
        const pressure = which === "highlighter" ? 0.5 : e.pressure;
        const noPressure = which === "pen" && e.pointerType !== "pen";
        drawing = { ...base, stroke: new Stroke(x, y, pressure, color, width, INKS[which].opacity, noPressure) };
      }
      return true;
    };

    const select = (loop: Point[]) => {
      const elements = excalidraw.getSceneElements();
      const caught = loop.length > 2 ? elements.filter((el) => !el.locked && isCaught(el as Parameters<typeof isCaught>[0], loop)) : [];
      const groups = new Set(caught.flatMap((el) => el.groupIds));
      const ids = elements.filter((el) => caught.includes(el) || el.groupIds.some((g) => groups.has(g))).map((el) => [el.id, true as const]);
      excalidraw.updateScene({
        appState: { selectedElementIds: Object.fromEntries(ids), selectedGroupIds: {} },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    };

    const finish = () => {
      const done = drawing;
      drawing = null;
      if (!done) return;
      if ("loop" in done) {
        select(done.loop);
        return paint();
      }
      waiting.push({ stroke: done.stroke, path: outline(done.stroke, null) });
      paint();
      handOverSoon();
      save();
    };

    const element = ({ stroke }: (typeof waiting)[number]) =>
      restoreElements([stroke.toElement(newId()) as unknown as ExcalidrawElement], null)[0];

    /** One line at a time, so that each can be undone. */
    const handOver = () => {
      const line = waiting.shift();
      if (!line) return;
      leaving.push(line);
      flushSync(() =>
        excalidraw.updateScene({
          elements: [...excalidraw.getSceneElementsIncludingDeleted(), element(line)],
          captureUpdate: CaptureUpdateAction.IMMEDIATELY,
        }),
      );
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          leaving = leaving.filter((l) => l !== line);
          paint();
        }),
      );
    };
    const handOverSoon = (delay = PEN_PAUSE) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (drawing) return;
        handOver();
        if (waiting.length) handOverSoon(0);
      }, delay);
    };
    settle.current = () => {
      clearTimeout(timer);
      while (waiting.length) handOver();
    };

    const down = (e: PointerEvent) => {
      if (!(e.target instanceof HTMLCanvasElement)) return;
      lastType = e.pointerType;
      const { tool: now, board: options } = live.current;
      const inking = now !== "eraser" && now !== "shapes";
      if (e.pointerType === "pen") {
        penSeen = true;
        gestures.penStarts(e.timeStamp);
      }
      if (e.pointerType === "touch") {
        if (options.fingers !== "draw") {
          hold(e);
          roles.set(e.pointerId, "finger");
          if (options.fingers === "move") gestures.down(touch(e));
          return;
        }
        if (inking && drawing) {
          // A second finger: this is a zoom, not a line.
          hold(e);
          if (drawing.type === "touch") {
            const first = drawing.pointer;
            const last = "loop" in drawing ? drawing.loop.at(-1)! : [drawing.stroke.x + drawing.stroke.points.at(-1)![0], drawing.stroke.y + drawing.stroke.points.at(-1)![1]];
            const { x, y, zoom } = view();
            drawing = null;
            paint();
            roles.set(first, "finger");
            gestures.down({ id: first, x: (last[0] + x) * zoom, y: (last[1] + y) * zoom, size: 0, time: e.timeStamp });
            gestures.down(touch(e));
          }
          roles.set(e.pointerId, "finger");
          return;
        }
      }
      if (!inking || e.button !== 0 || space) return;
      if (drawing) return hold(e);
      clearTimeout(timer);
      if (!start(e)) return;
      hold(e);
      roles.set(e.pointerId, "ink");
      e.target.setPointerCapture(e.pointerId);
      // For the keyboard: undo, copy and paste.
      area.querySelector<HTMLElement>(".excalidraw")?.focus({ preventScroll: true });
      paint();
    };

    const move = (e: PointerEvent) => {
      const role = roles.get(e.pointerId);
      if (!role) {
        const { tool: now } = live.current;
        // A hovering pen is nothing Excalidraw needs to think about while writing.
        if (e.pointerType === "pen" && (now === "pen" || now === "highlighter") && e.target instanceof HTMLCanvasElement) e.stopPropagation();
        return;
      }
      hold(e);
      if (role === "finger") return gestures.move(touch(e));
      if (drawing?.pointer !== e.pointerId) return;
      const { zoom } = view();
      const all = e.getCoalescedEvents?.() ?? [];
      for (const part of all.length ? all : [e]) {
        const [x, y] = place(part, drawing);
        if ("loop" in drawing) drawing.loop.push([x, y]);
        else drawing.stroke.add(x, y, drawing.stroke.opacity < 100 ? 0.5 : part.pressure, zoom);
      }
      paint("stroke" in drawing && drawing.stroke.opacity === 100 ? e.getPredictedEvents?.() : []);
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
      else gestures.up(e.pointerId, e.timeStamp);
      const { tool: now, board: options } = live.current;
      if (!penSeen && !fingerHintShown && options.fingers === "move" && (now === "pen" || now === "highlighter")) {
        fingerHintShown = true;
        notice("Fingers move the page. To write with a finger, change it with the hand button.");
      }
    };

    /** The browser's own reactions to touches: long presses, double taps, handwriting input. */
    const touches = (e: TouchEvent) => {
      if (!(e.target instanceof HTMLCanvasElement)) return;
      const { tool: now, board: options } = live.current;
      if ((lastType === "touch" && options.fingers !== "draw") || (now !== "eraser" && now !== "shapes")) hold(e);
    };
    const clicks = (e: Event) => {
      if (e.target instanceof HTMLCanvasElement && live.current.tool !== "shapes") hold(e);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.type === "keydown" && (e.ctrlKey || e.metaKey)) settle.current();
      if (e.code === "Space") space = e.type === "keydown";
    };

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * ratio);
      canvas.height = Math.round(canvas.clientHeight * ratio);
      paint();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const stopFollowing = excalidraw.onScrollChange(() => (waiting.length || leaving.length || drawing) && paint());

    const options = { capture: true, passive: false };
    const listeners: [string, (e: never) => void][] = [
      ["pointerdown", down],
      ["pointermove", move],
      ["pointerup", up],
      ["pointercancel", up],
      ["touchstart", touches],
      ["touchmove", touches],
      ["touchend", touches],
      ["contextmenu", clicks],
      ["dblclick", clicks],
    ];
    for (const [name, fn] of listeners) area.addEventListener(name, fn as EventListener, options);
    window.addEventListener("keydown", keys, true);
    window.addEventListener("keyup", keys);
    return () => {
      finish();
      clearTimeout(timer);
      settle.current = () => {};
      // Excalidraw is closed already: what it did not get goes straight into the file.
      if (scene.current && waiting.length) scene.current = { ...scene.current, elements: [...scene.current.elements, ...waiting.map(element)] };
      waiting = [];
      stopFollowing();
      observer.disconnect();
      for (const [name, fn] of listeners) area.removeEventListener(name, fn as EventListener, options);
      window.removeEventListener("keydown", keys, true);
      window.removeEventListener("keyup", keys);
    };
  }, [excalidraw, press, notice, save]);

  // ---------- actions ----------

  const removeSelected = () => {
    if (!excalidraw) return;
    const { selectedElementIds } = excalidraw.getAppState();
    excalidraw.updateScene({
      elements: excalidraw.getSceneElementsIncludingDeleted().map((el) => (selectedElementIds[el.id] ? newElementWith(el, { isDeleted: true }) : el)),
      appState: { selectedElementIds: {}, selectedGroupIds: {} },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  const savePicture = async () => {
    settle.current();
    const elements = excalidraw?.getSceneElements() ?? [];
    if (!elements.length) return notice("There is nothing on this board yet.");
    try {
      const blob = await boardPicture(elements, excalidraw!.getFiles(), 8000);
      const { path: saved } = await vault.upload(parentOf(path), new File([blob], `${stem(path)}.png`, { type: "image/png" }));
      notice(`Saved as "${saved}".`);
    } catch (e) {
      notice(`Could not save the picture: ${(e as Error).message}`);
    }
  };

  const chooseSave = (at: { clientX: number; clientY: number }) => {
    const pdf = ws.pdfItems(path, () => {
      settle.current();
      const elements = (excalidraw?.getSceneElements() ?? []) as readonly BoardElement[];
      return { elements: [...elements], appState: {}, files: excalidraw?.getFiles() ?? {}, paper };
    });
    ws.showMenu(at, [{ title: "Save as picture", icon: <ImageDown size={16} />, onClick: () => void savePicture() }, ...pdf]);
  };

  const below = (e: React.MouseEvent) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    return { clientX: left, clientY: bottom + 4 };
  };
  const choose = <T extends string>(at: ReturnType<typeof below>, all: readonly T[], names: Record<T, string>, current: T, set: (value: T) => void) => {
    ws.showMenu(
      at,
      all.map((id) => ({ title: names[id], icon: id === current ? "✓" : null, onClick: () => set(id) })),
    );
  };

  const toggleFull = () => {
    const next = !full;
    setFull(next);
    // Hides the browser's bars, too, where that is possible.
    if (next) void document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen();
  };
  useEffect(() => {
    const changed = () => !document.fullscreenElement && setFull(false);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  const open = useCallback((name: string, newLeaf: boolean) => void ws.openLink(name, path, newLeaf), [ws, path]);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  /** The sign with a link on a card. */
  const onLinkOpen = useCallback((element: { link: string | null }, e: CustomEvent<{ nativeEvent: MouseEvent | React.PointerEvent<HTMLCanvasElement> }>) => {
    const name = targetOf(element.link);
    if (!name) return;
    e.preventDefault();
    const { ctrlKey, metaKey } = e.detail.nativeEvent;
    openRef.current(name, ctrlKey || metaKey);
  }, []);
  const chosenFile = hasSelection ? cards.chosenFile() : null;
  const ask = (what: "files" | "ai") => {
    // The last lines are part of the board, too.
    settle.current();
    setOptionsOpen(false);
    setAsking(what);
  };
  const drop = (e: React.DragEvent) => {
    const paths = draggedPaths(e.dataTransfer);
    if (!paths.length) return;
    e.preventDefault();
    e.stopPropagation();
    if (cards.addFiles(paths, e) < paths.length) notice("Only notes and PDFs can be put on a board as cards.");
  };

  const choosePaper = (at: ReturnType<typeof below>) => choose(at, PAPERS, PAPER_NAMES, paper, changePaper);
  const chooseFingers = (at: ReturnType<typeof below>) =>
    choose(at, ["move", "ignore", "draw"], FINGER_NAMES, board.fingers, (fingers) => updateSettings({ board: { ...getSettings().board, fingers } }));

  /** What has no place in the row of a phone. */
  const showMore = (e: React.MouseEvent) => {
    const at = below(e);
    const leaf = ws.activeLeaf;
    setOptionsOpen(false);
    ws.showMenu(at, [
      ...(chosenFile ? [{ title: `Open "${stem(chosenFile)}"`, icon: <ExternalLink size={16} />, onClick: () => ws.openFile(chosenFile) }] : []),
      { title: "Add a note or PDF", icon: <FilePlus size={16} />, onClick: () => ask("files") },
      ...(aiOn ? [{ title: hasSelection ? "Ask AI about the selection" : "Ask AI about this board", icon: <Sparkles size={16} />, onClick: () => ask("ai") }] : []),
      { title: `Paper: ${PAPER_NAMES[paper]}`, icon: <FileText size={16} />, onClick: () => choosePaper(at) },
      { title: FINGER_NAMES[board.fingers], icon: <Hand size={16} />, onClick: () => chooseFingers(at) },
      { title: "Save as picture or PDF", icon: <ImageDown size={16} />, onClick: () => chooseSave(at) },
      { title: full ? "Leave full screen" : "Full screen", icon: full ? <Minimize size={16} /> : <Maximize size={16} />, onClick: toggleFull },
      ...(leaf.index > 0 ? [{ title: "Navigate back", icon: <ArrowLeft size={16} />, onClick: () => ws.navigate(leaf.id, -1) }] : []),
      ...(leaf.index < leaf.history.length - 1 ? [{ title: "Navigate forward", icon: <ArrowRight size={16} />, onClick: () => ws.navigate(leaf.id, 1) }] : []),
    ]);
  };

  const pickTool = (id: BoardTool) => {
    // A second tap on the pen opens its widths and colors.
    setOptionsOpen(id === tool && !optionsOpen);
    setTool(id);
  };

  const inkTool = tool === "pen" || tool === "highlighter" ? tool : null;
  const button = (name: string, icon: React.ReactNode, onClick: (e: React.MouseEvent) => void, on?: boolean) => (
    <button className={`clickable-icon${on ? " is-active" : ""}`} aria-label={name} title={name} aria-pressed={on} onClick={onClick}>
      {icon}
    </button>
  );

  const editor = useMemo(
    () => (
      <Excalidraw
        excalidrawAPI={setExcalidraw}
        initialData={initialData}
        onChange={onChange}
        theme={settings.theme}
        aiEnabled={false}
        onLinkOpen={onLinkOpen}
        UIOptions={{ canvasActions: { toggleTheme: false, changeViewBackgroundColor: false, saveToActiveFile: false } }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.Help />
          <MainMenu.DefaultItems.ClearCanvas />
        </MainMenu>
      </Excalidraw>
    ),
    [initialData, onChange, onLinkOpen, settings.theme],
  );

  return (
    <div className={`board${full ? " is-full" : ""}${tool === "shapes" ? "" : " is-writing"}`} data-tool={tool}>
      {/* All in one row. Where that is too narrow, the widths and colors open over the page, and phones get the rest in a menu. */}
      <div className="board-head">
        <div className="board-bar" role="toolbar" aria-label="Whiteboard">
          {nav}
          <div className="board-group">
            {TOOLS.map(({ id, name, icon }) => (
              <span key={id}>{button(name, icon, () => pickTool(id), tool === id)}</span>
            ))}
          </div>
          {inkTool && <InkOptions tool={inkTool} open={optionsOpen} setOpen={setOptionsOpen} />}
          {hasSelection && tool === "lasso" && (
            <div className="board-options">
              {button("Delete selected", <Trash2 size={20} />, removeSelected)}
              <span className="board-roomy">
                {chosenFile && button(`Open "${stem(chosenFile)}"`, <ExternalLink size={20} />, () => ws.openFile(chosenFile))}
              </span>
            </div>
          )}
          <div className="board-group board-end">
            {button("Undo", <Undo2 size={20} />, () => press("undo"))}
            {button("Redo", <Redo2 size={20} />, () => press("redo"))}
            {button("Add a note or PDF", <FilePlus size={20} />, () => ask("files"))}
            {aiOn && button(hasSelection ? "Ask AI about the selection" : "Ask AI about this board", <Sparkles size={20} />, () => ask("ai"))}
            <span className="board-wide">
              {button(`Paper: ${PAPER_NAMES[paper]}`, <FileText size={20} />, (e) => choosePaper(below(e)))}
              {button(FINGER_NAMES[board.fingers], <Hand size={20} />, (e) => chooseFingers(below(e)))}
              {button("Save as picture or PDF", <ImageDown size={20} />, (e) => chooseSave(below(e)))}
            </span>
            <span className="board-narrow">{button("More tools", <MoreVertical size={20} />, showMore)}</span>
            {button(full ? "Leave full screen" : "Full screen", full ? <Minimize size={20} /> : <Maximize size={20} />, toggleFull, full)}
          </div>
          <div className="board-group board-short-end">
            {button("Undo", <Undo2 size={20} />, () => press("undo"))}
            {button("Redo", <Redo2 size={20} />, () => press("redo"))}
            {button("More tools", <MoreVertical size={20} />, showMore)}
          </div>
        </div>
      </div>
      <div className={`board-stage theme-${settings.theme}`} data-paper={paper} ref={stage} onPointerDownCapture={() => setOptionsOpen(false)} onDragOverCapture={(e) => e.dataTransfer.types.includes(DRAGGED) && e.preventDefault()} onDropCapture={drop}>
        {editor}
        <canvas className="board-ink" ref={ink} />
      </div>
      {asking === "files" && <BoardFiles board={path} onChoose={(file) => cards.addFiles([file])} onClose={() => setAsking(null)} />}
      {asking === "ai" && <BoardAi path={path} getPart={cards.getPart} onAdd={cards.addText} onClose={() => setAsking(null)} />}
    </div>
  );
}
