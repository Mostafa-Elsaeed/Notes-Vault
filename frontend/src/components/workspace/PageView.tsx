"use client";

import { ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type EntryStat, type PageMode } from "@/lib/api";
import { type PageInfo, readPageInfo } from "@/lib/clip/save";
import { useWorkspace } from "./WorkspaceContext";

/** A page's own links open in a new tab; it can do nothing else. */
const NO_SCRIPTS = "allow-popups allow-popups-to-escape-sandbox";
/** For the real site: its scripts run in its own origin. It cannot take over the app's window. */
const SITE = `${NO_SCRIPTS} allow-scripts allow-same-origin allow-forms`;

type Live = { state: "loading" } | { state: "site"; url: string } | { state: "copy"; html: string } | { state: "failed"; reason: string };

/** Shows an HTML file. One saved by the web clipper can also be shown live. */
export function PageView({ entry, active }: { entry: EntryStat; active: boolean }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const file = `${api.files.rawUrl(vault.id, entry.path)}&v=${entry.version}`;
  const [info, setInfo] = useState<PageInfo | null | undefined>(undefined);
  const [chosen, setChosen] = useState<PageMode | null>(null);
  const [live, setLive] = useState<Live>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  // Tabs in the background are part of the page, too: theirs load when they are first looked at.
  const [seen, setSeen] = useState(active);
  if (active && !seen) setSeen(true);

  useEffect(() => {
    if (!seen) return;
    const controller = new AbortController();
    readPageInfo(file, controller.signal).then(setInfo, () => !controller.signal.aborted && setInfo(null));
    return () => controller.abort();
  }, [file, seen]);

  const mode = info ? (chosen ?? info.view) : "saved";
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
          <div className="page-switch" role="group" aria-label="Which version to show">
            <button className={mode === "saved" ? "is-active" : ""} aria-pressed={mode === "saved"} onClick={() => show("saved")}>
              Saved copy
            </button>
            <button className={mode === "live" ? "is-active" : ""} aria-pressed={mode === "live"} onClick={() => show("live")}>
              Live
            </button>
          </div>
          <span className="page-bar-text">{text}</span>
          <button className="clickable-icon" aria-label="Save new copy" title="Save new copy" disabled={saving} onClick={update}>
            <RefreshCw size={16} />
          </button>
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
      ) : (
        <iframe key={file} className="page-frame" title={title} src={file} sandbox={NO_SCRIPTS} />
      )}
    </div>
  );
}
