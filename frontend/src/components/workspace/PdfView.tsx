"use client";

import { Download, NotebookPen, PenLine, ZoomIn, ZoomOut } from "@/components/ui/appIcons";
import type { PDFDocumentProxy, RenderTask, TextLayer } from "pdfjs-dist/legacy/build/pdf.mjs";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { EntryStat } from "@/lib/api";
import { useFeature } from "@/lib/features";
import { mark, reveal } from "@/lib/cite/passages";
import type { Place } from "@/lib/cite/place";
import type { InkDocument } from "@/lib/pdf/ink";
import { InkLayer, type InkSelection, InkToolbar, type InkTool, useInkSurface, usePdfInk } from "./PdfInk";
import { QuoteBar, useCited, usePassage } from "./Passages";
import { type Jump, type Leaf, takeJump, useWorkspace, wasTaken } from "./WorkspaceContext";

// The build for older browsers, like the ones of some tablets.
const loadLibrary = async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  return pdfjs;
};

type Size = { width: number; height: number };
interface Shown {
  doc: PDFDocumentProxy;
  library: typeof import("pdfjs-dist/legacy/build/pdf.mjs");
  /** The size of the first page, for the ones that were not looked at yet. */
  first: Size;
}

const GAP = 12;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
/** More makes some phones and tablets show nothing at all. */
const MOST_PIXELS = 16_000_000;

/** Shows a PDF. Text can be selected and quoted, and the pages can be written on. */
export function PdfView({ leaf, entry, visible }: { leaf: Leaf; entry: EntryStat; visible: boolean }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const { path, version } = entry;
  const [shown, setShown] = useState<Shown | null>(null);
  const [problem, setProblem] = useState("");
  const [seen, setSeen] = useState(visible);
  if (visible && !seen) setSeen(true);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!seen) return;
    let cancelled = false;
    let destroy = () => {};
    (async () => {
      const [library, data] = await Promise.all([loadLibrary(), vault.readBytes(path)]);
      if (cancelled) return;
      const task = library.getDocument({
        data,
        cMapUrl: "/pdfjs/cmaps/",
        iccUrl: "/pdfjs/iccs/",
        standardFontDataUrl: "/pdfjs/standard_fonts/",
        wasmUrl: "/pdfjs/wasm/",
      });
      destroy = () => void task.destroy();
      let asked = false;
      task.onPassword = (answer: (password: string) => void) => {
        void ws.askText(asked ? "Wrong password. Try again" : "Password of this PDF").then((password) => {
          asked = true;
          if (password) answer(password);
          else {
            destroy();
            if (!cancelled) setProblem("This PDF needs a password.");
          }
        });
      };
      const doc = await task.promise;
      const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 });
      if (!cancelled) setShown({ doc, library, first: { width, height } });
    })().catch((e: Error) => !cancelled && setProblem((known) => known || `This PDF could not be opened: ${e.message}`));
    return () => {
      cancelled = true;
      destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, vault, path, version]);

  // The pages are as wide as the pane. Drawn again only when it stops changing.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      const next = el.clientWidth;
      if (!next) return;
      clearTimeout(timer);
      timer = setTimeout(() => setWidth(next), 120);
    });
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  const fit = shown && width ? Math.min(width - 2 * GAP, 1100) / shown.first.width : 0;
  const scale = fit * zoom;

  // Where the reader is, as a page and a part of it, to be there again after a change of size.
  const at = useRef({ page: 1, part: 0 });
  const pageElement = (n: number) => scroller.current?.querySelector<HTMLElement>(`[data-page="${n}"]`);
  const onScroll = () => {
    const el = scroller.current;
    if (!el || !el.clientHeight) return;
    const pages = [...el.querySelectorAll<HTMLElement>("[data-page]")];
    let low = 0;
    for (let high = pages.length - 1; low < high; ) {
      const middle = (low + high + 1) >> 1;
      if (pages[middle].offsetTop <= el.scrollTop + 1) low = middle;
      else high = middle - 1;
    }
    const top = pages[low];
    if (!top) return;
    at.current = { page: low + 1, part: (el.scrollTop - top.offsetTop) / top.offsetHeight };
    const middle = el.scrollTop + el.clientHeight / 2;
    let current = low;
    while (pages[current + 1] && pages[current + 1].offsetTop <= middle) current++;
    setPage(current + 1);
  };
  /** The size on the screen: ahead of `scale` while two fingers zoom, when the pages are only stretched. */
  const liveScale = useRef(0);
  useLayoutEffect(() => {
    liveScale.current = scale;
    scroller.current?.style.setProperty("--pdf-scale", String(scale));
    const target = pageElement(at.current.page);
    if (scale && target) scroller.current!.scrollTop = target.offsetTop + at.current.part * target.offsetHeight;
  }, [scale]);

  const goTo = (n: number) => {
    const target = pageElement(n);
    if (target) scroller.current!.scrollTop = target.offsetTop - GAP / 2;
  };

  // ---------- writing ----------

  const ink = usePdfInk(path, seen);
  const inkOn = useFeature("pdfInk");
  const citingOn = useFeature("citing");
  const [wantsToWrite, setWriting] = useState(false);
  const writing = wantsToWrite && inkOn;
  const [tool, setTool] = useState<InkTool>("pen");
  const [selection, setSelection] = useState<InkSelection | null>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const getScale = useCallback(() => liveScale.current, []);
  const latest = useRef(onScroll);
  useEffect(() => {
    latest.current = onScroll;
  });
  const stretch = useCallback(
    (next: number) => {
      const zoomed = next / fit;
      if (!(zoomed >= ZOOMS[0] && zoomed <= ZOOMS.at(-1)!)) return false;
      liveScale.current = next;
      scroller.current?.style.setProperty("--pdf-scale", String(next));
      clearTimeout(settling.current);
      settling.current = setTimeout(() => {
        latest.current();
        setZoom(zoomed);
      }, 250);
      return true;
    },
    [fit],
  );
  useEffect(() => () => clearTimeout(settling.current), []);
  useInkSurface({ scroller, canvas: layer, doc: writing && scale ? ink : null, tool, selection, setSelection, getScale, setScale: stretch });
  const stopWriting = () => {
    setWriting(false);
    setSelection(null);
  };

  const { cited, jump, open } = useCited(leaf, path);
  const jumped = useRef<object | null>(null);
  useEffect(() => {
    if (!jump || jumped.current === jump || !scale) return;
    jumped.current = jump;
    const { page = 1, quote } = jump.place!;
    if (page > shown!.doc.numPages) ws.notice("The PDF does not have this page any more.");
    // The page scrolls to the passage itself, once its text is there.
    else if (quote ? !wasTaken(jump) : takeJump(jump)) goTo(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump, scale, shown]);
  const { notice } = ws;
  const onLost = useCallback(() => notice("This passage is not on the page any more."), [notice]);

  const pageOf = (range: Range) => {
    const node = range.startContainer;
    const element = node instanceof Element ? node : node.parentElement;
    const layer = element?.closest(".textLayer");
    if (!layer || !scroller.current?.contains(layer)) return null;
    return { root: layer, page: Number(layer.closest<HTMLElement>("[data-page]")!.dataset.page) };
  };
  const passage = usePassage(visible && shown !== null && !writing, () => document.getSelection(), pageOf);
  useSteadySelection(scroller);

  const step = (by: 1 | -1) => setZoom((z) => (by > 0 ? ZOOMS.find((x) => x > z + 0.01) : ZOOMS.findLast((x) => x < z - 0.01)) ?? z);
  const chooseDownload = (e: React.MouseEvent) => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    ws.showMenu({ clientX: left, clientY: bottom + 4 }, [
      ...ws.pdfItems(path),
      { title: "Download the original", icon: <Download size={16} />, onClick: () => void ws.download(path) },
    ]);
  };
  const count = shown?.doc.numPages ?? 0;

  return (
    <div className="page-view">
      {writing && ink ? (
        <InkToolbar pdf={path} doc={ink} tool={tool} setTool={setTool} selection={selection} setSelection={setSelection} onZoom={step} onSave={chooseDownload} onClose={stopWriting} />
      ) : (
        <div className="page-bar pdf-bar">
          {count > 0 && (
            <label className="pdf-page-number">
              <input
                key={page}
                type="number"
                min={1}
                max={count}
                defaultValue={page}
                aria-label="Page"
                onKeyDown={(e) => e.key === "Enter" && goTo(Math.min(count, Math.max(1, Math.round(Number(e.currentTarget.value)) || 1)))}
              />
              <span>of {count}</span>
            </label>
          )}
          <span className="workspace-tab-header-spacer" />
          {shown && ink && inkOn && (
            <button className="clickable-icon" aria-label="Write on this PDF" title="Write on this PDF" onClick={() => setWriting(true)}>
              <PenLine size={16} />
            </button>
          )}
          <button className="clickable-icon" aria-label="Zoom out" title="Zoom out" disabled={zoom <= ZOOMS[0]} onClick={() => step(-1)}>
            <ZoomOut size={16} />
          </button>
          <button className="clickable-icon" aria-label="Zoom in" title="Zoom in" disabled={zoom >= ZOOMS.at(-1)!} onClick={() => step(1)}>
            <ZoomIn size={16} />
          </button>
          {citingOn && ws.noteBeside(leaf.id) === null && (
            <button className="clickable-icon" aria-label="Take notes beside" title="Take notes beside" onClick={() => void ws.takeNotes(leaf.id)}>
              <NotebookPen size={16} />
            </button>
          )}
          <button className="clickable-icon" aria-label="Download" title="Download" onClick={(e) => (ink?.all().length ? chooseDownload(e) : void ws.download(path))}>
            <Download size={16} />
          </button>
        </div>
      )}
      <div className={`pdf-stage${writing ? " is-writing" : ""}`} data-tool={writing ? tool : undefined}>
        <div className="pdf-pages" ref={scroller} onScroll={onScroll} onClick={(e) => open(e.target as Element)}>
          {problem ? (
            <div className="app-loading">{problem}</div>
          ) : !shown || !scale ? (
            <div className="app-loading">Loading…</div>
          ) : (
            Array.from({ length: count }, (_, i) => (
              <PdfPage
                key={i}
                shown={shown}
                number={i + 1}
                scale={scale}
                cited={cited}
                jump={jump?.place?.quote && (jump.place.page ?? 1) === i + 1 ? jump : null}
                onLost={onLost}
                scroller={scroller}
                ink={ink}
                selection={selection?.page === i + 1 ? selection : null}
              />
            ))
          )}
        </div>
        <canvas className="pdf-drawing" ref={layer} />
      </div>
      <QuoteBar leaf={leaf} path={path} passage={passage} places={cited} />
    </div>
  );
}

const PdfPage = memo(function PdfPage({
  shown,
  number,
  scale,
  cited,
  jump,
  onLost,
  scroller,
  ink,
  selection,
}: {
  shown: Shown;
  number: number;
  scale: number;
  cited: { place: Place }[];
  jump: Jump | null;
  onLost: () => void;
  scroller: React.RefObject<HTMLDivElement | null>;
  ink: InkDocument | null;
  selection: InkSelection | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [size, setSize] = useState(shown.first);
  /** Counts up when the text is there. */
  const [ready, setReady] = useState(0);

  // Only pages close to what is on the screen are drawn: a long PDF would need gigabytes.
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: scroller.current, rootMargin: "100% 0px" });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, [scroller]);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let drawing: RenderTask | undefined;
    let writing: TextLayer | undefined;
    const sheet = paper.current!;
    const text = layer.current!;
    (async () => {
      const page = await shown.doc.getPage(number);
      if (cancelled) return;
      const viewport = page.getViewport({ scale });
      const real = page.getViewport({ scale: 1 });
      setSize((s) => (s.width === real.width && s.height === real.height ? s : { width: real.width, height: real.height }));

      const density = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (viewport.width * viewport.height)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width * density);
      canvas.height = Math.floor(viewport.height * density);
      drawing = page.render({ canvas, viewport, transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0] });

      text.replaceChildren();
      writing = new shown.library.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport });
      await Promise.all([
        drawing.promise.then(() => !cancelled && sheet.replaceChildren(canvas)),
        writing.render().then(() => {
          if (cancelled) return;
          const end = document.createElement("div");
          end.className = "endOfContent";
          text.append(end);
          setReady((n) => n + 1);
        }),
      ]);
    })().catch((e: Error) => {
      if (!cancelled && !/cancel|abort/i.test(e.name)) console.error(`Page ${number} of the PDF could not be shown`, e);
    });
    return () => {
      cancelled = true;
      drawing?.cancel();
      writing?.cancel();
      setReady(0);
    };
  }, [near, shown, number, scale]);

  // What is far away gives its memory back. Not when only the size changes: the old picture stays until the new one is there.
  useEffect(() => {
    if (near) return;
    paper.current!.replaceChildren();
    layer.current!.replaceChildren();
  }, [near]);

  useEffect(() => {
    if (!ready) return;
    const root = layer.current!;
    const places = cited.map((c) => ((c.place.page ?? 1) === number ? c.place : {}));
    if (jump && !wasTaken(jump)) places.push(jump.place!);
    const found = mark(root, places);
    if (!jump || !takeJump(jump)) return;
    const wanted = JSON.stringify(jump.place);
    const at = places.findIndex((p, i) => found[i] && JSON.stringify(p) === wanted);
    if (at < 0 || !reveal(root, at)) onLost();
  }, [ready, cited, jump, number, onLost]);

  return (
    <div className="pdf-page" ref={host} data-page={number} style={{ width: `calc(var(--pdf-scale) * ${size.width}px)`, height: `calc(var(--pdf-scale) * ${size.height}px)` }}>
      <div ref={paper} />
      <div className="textLayer" ref={layer} />
      {near && <InkLayer doc={ink} page={number} width={size.width} height={size.height} selection={selection} />}
    </div>
  );
});

/**
 * Keeps a selection from jumping to the end of the page when the pointer is between two lines: an element without text is
 * put right behind the place where the selection ends. (What the viewer of PDF.js does.)
 */
function useSteadySelection(scroller: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    let before: Range | null = null;
    const put = () => {
      const selection = document.getSelection();
      const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
      const inside = range && scroller.current?.contains(range.startContainer);
      if (!inside) {
        before = null;
        for (const el of scroller.current?.querySelectorAll<HTMLElement>(".textLayer.selecting") ?? []) {
          el.classList.remove("selecting");
          const end = el.querySelector(".endOfContent");
          if (end) el.append(end);
        }
        return;
      }
      const atStart = before && (range.compareBoundaryPoints(Range.END_TO_END, before) === 0 || range.compareBoundaryPoints(Range.START_TO_END, before) === 0);
      const node = atStart ? range.startContainer : range.endContainer;
      const element = node instanceof Element ? node : node.parentElement;
      const layer = element?.closest<HTMLElement>(".textLayer");
      const end = layer?.querySelector<HTMLElement>(".endOfContent");
      before = range.cloneRange();
      if (!layer || !end) return;
      layer.classList.add("selecting");
      let line: Element | null = element!;
      while (line && line.parentElement !== layer && !line.parentElement?.classList.contains("markedContent")) line = line.parentElement;
      if (line && line !== end && line.parentElement) line.parentElement.insertBefore(end, atStart ? line : line.nextSibling);
    };
    document.addEventListener("selectionchange", put);
    return () => document.removeEventListener("selectionchange", put);
  }, [scroller]);
}
