"use client";

import { ExternalLink, NotebookPen, RefreshCw } from "@/components/ui/appIcons";
import { useEffect, useRef, useState } from "react";
import { api, type EntryStat, type PageMode } from "@/lib/api";
import { type PageInfo, parsePageInfo, readPageInfo } from "@/lib/clip/save";
import { useFeature } from "@/lib/features";
import { decodePage, safePage } from "@/lib/cite/safePage";
import { QuoteBar, usePassage, usePlaces } from "./Passages";
import { type Leaf, useWorkspace } from "./WorkspaceContext";

/** A page's own links open in a new tab; it can do nothing else. */
const NO_SCRIPTS = "allow-popups allow-popups-to-escape-sandbox";
/** Still no scripts, but this app can see what is selected. Only for pages that went through safePage. */
const READABLE = `${NO_SCRIPTS} allow-same-origin`;
/** For the real site: its scripts run in its own origin. It cannot take over the app's window. */
const SITE = `${NO_SCRIPTS} allow-scripts allow-same-origin allow-forms`;

type Live = { state: "loading" } | { state: "site"; url: string } | { state: "copy"; html: string } | { state: "failed"; reason: string };

/** Shows an HTML file. One saved by the web clipper can also be shown live. */
export function PageView({ leaf, entry, visible }: { leaf: Leaf; entry: EntryStat; visible: boolean }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const file = `${api.files.rawUrl(vault.id, entry.path)}&v=${entry.version}`;
  const locked = vault.lockOf(entry.path) !== null;
  /** The saved page, ready to be shown. */
  const [copy, setCopy] = useState<{ file: string; html: string } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  /** Counts up when the saved copy is there to be read. */
  const [ready, setReady] = useState(0);
  const [info, setInfo] = useState<PageInfo | null | undefined>(undefined);
  const [chosen, setChosen] = useState<PageMode | null>(null);
  const [live, setLive] = useState<Live>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  // Tabs in the background are part of the page, too: theirs load when they are first looked at.
  const [seen, setSeen] = useState(visible);
  if (visible && !seen) setSeen(true);

  useEffect(() => {
    if (!seen) return;
    const controller = new AbortController();
    if (locked) {
      vault.readBytes(entry.path).then(
        (bytes) => {
          if (controller.signal.aborted) return;
          const html = decodePage(bytes);
          setCopy({ file, html: safePage(html) });
          setInfo(parsePageInfo(html.slice(0, 8192)));
        },
        (e: Error) => !controller.signal.aborted && ws.notice(e.message),
      );
      return () => controller.abort();
    }
    readPageInfo(file, controller.signal).then(setInfo, () => !controller.signal.aborted && setInfo(null));
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, seen, locked, vault]);

  const clipperOn = useFeature("clipper");
  const citingOn = useFeature("citing");
  const mode = info && clipperOn ? (chosen ?? info.view) : "saved";
  const url = info?.url;
  useEffect(() => {
    if (mode !== "live" || !url) return;
    let cancelled = false;
    api.savedPages.live(url).then(
      (page) => {
        if (cancelled) return;
        // This app inside itself, with scripts allowed, would not be locked in.
        if (page.framable && new URL(page.url).origin === location.origin) setLive({ state: "failed", reason: "This page is part of this app." });
        else setLive(page.framable ? { state: "site", url: page.url } : { state: "copy", html: page.html ?? "" });
      },
      (e: Error) => !cancelled && setLive({ state: "failed", reason: e.message }),
    );
    return () => {
      cancelled = true;
    };
  }, [mode, url, attempt]);

  const showsCopy = info !== undefined && (mode === "saved" || live.state === "failed");
  const loaded = copy?.file === file;
  useEffect(() => {
    // One in a locked folder came with its information.
    if (!showsCopy || loaded || locked) return;
    const controller = new AbortController();
    fetch(file, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Could not read "${entry.path}".`);
        setCopy({ file, html: safePage(decodePage(new Uint8Array(await response.arrayBuffer()))) });
      })
      .catch((e: Error) => !controller.signal.aborted && ws.notice(e.message));
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showsCopy, loaded, locked, file]);

  const body = () => (showsCopy ? (frame.current?.contentDocument?.body ?? null) : null);
  const jump = ws.jump?.leafId === leaf.id && ws.jump.place && ws.jump.path === entry.path ? ws.jump : null;
  // A passage is in the saved copy; the live page can have changed since.
  const [jumped, setJumped] = useState<object | null>(null);
  if (jump && jumped !== jump) {
    setJumped(jump);
    if (mode === "live") setChosen("saved");
  }
  const { cited, open } = usePlaces(leaf, entry.path, body, showsCopy ? ready : 0);
  const passage = usePassage(visible && showsCopy, () => frame.current?.contentDocument?.getSelection() ?? null, () => {
    const root = body();
    return root && { root };
  });

  // The frame is listened to once, when it has loaded, and the quotes change after that.
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  const onFrame = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    setReady((n) => n + 1);
    doc.addEventListener("pointerdown", () => ws.setActiveLeaf(leaf.id));
    doc.addEventListener("click", (e) => latest.current(e.target as Element | null));
  };

  const show = (next: PageMode) => {
    setLive({ state: "loading" });
    setChosen(next);
    setAttempt((n) => n + 1);
  };

  const update = async () => {
    if (!(await ws.askConfirm("Save a new copy?", "The page as it is now replaces the saved copy.", "Save new copy"))) return;
    setSaving(true);
    try {
      vault.receiveFile((await api.savedPages.update(vault.id, entry.path)).file);
      ws.notice("Saved a new copy.");
    } catch (e) {
      ws.notice(`The old copy is kept: ${(e as Error).message}`);
    }
    setSaving(false);
  };

  if (info === undefined) return <div className="page-view" />;
  const title = entry.path;
  const saved = info?.saved ? new Date(info.saved).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
  const text =
    mode === "saved"
      ? `Saved ${saved}`
      : live.state === "loading"
        ? "Loading the live page…"
        : live.state === "site"
          ? "From the site, as it is now"
          : live.state === "copy"
            ? "Live, without scripts: this site does not let other apps show it directly."
            : `The live page did not load (${live.reason}) This is the copy saved ${saved}.`;

  return (
    <div className="page-view">
      {info && (
        <div className="page-bar">
          {clipperOn && <div className="page-switch" role="group" aria-label="Which version to show">
            <button className={mode === "saved" ? "is-active" : ""} aria-pressed={mode === "saved"} onClick={() => show("saved")}>
              Saved copy
            </button>
            <button className={mode === "live" ? "is-active" : ""} aria-pressed={mode === "live"} onClick={() => show("live")}>
              Live
            </button>
          </div>}
          <span className="page-bar-text">{text}</span>
          {citingOn && showsCopy && ws.noteBeside(leaf.id) === null && (
            <button className="clickable-icon" aria-label="Take notes beside" title="Take notes beside" onClick={() => void ws.takeNotes(leaf.id)}>
              <NotebookPen size={16} />
            </button>
          )}
          {/* The server makes the copy, and it cannot write to a locked folder. */}
          {!locked && clipperOn && (
            <button className="clickable-icon" aria-label="Save new copy" title="Save new copy" disabled={saving} onClick={update}>
              <RefreshCw size={16} />
            </button>
          )}
          <a className="clickable-icon" aria-label="Open the original" title="Open the original" href={info.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={16} />
          </a>
        </div>
      )}
      {mode === "live" && live.state === "site" ? (
        <iframe key={`site${attempt}`} className="page-frame" title={title} src={live.url} sandbox={SITE} referrerPolicy="no-referrer" />
      ) : mode === "live" && live.state === "copy" ? (
        <iframe key={`copy${attempt}`} className="page-frame" title={title} srcDoc={live.html} sandbox={NO_SCRIPTS} />
      ) : mode === "live" && live.state === "loading" ? (
        <div className="app-loading">Loading…</div>
      ) : loaded ? (
        <iframe key={file} ref={frame} className="page-frame" title={title} srcDoc={copy.html} sandbox={READABLE} onLoad={onFrame} />
      ) : (
        <div className="app-loading">Loading…</div>
      )}
      <QuoteBar leaf={leaf} path={entry.path} url={info?.url} passage={passage} places={cited} />
    </div>
  );
}
