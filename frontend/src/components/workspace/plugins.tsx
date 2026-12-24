"use client";

// Where community plugins show up in the app: ribbon icons, status bar items, sidebar views, context menu items,
// their settings tabs, and the Community plugins page to browse, install and turn them on.

import { Download, RefreshCw, Settings as SettingsIcon, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiError, type PluginListing } from "@/lib/api";
import { setIcon, type Menu as PluginMenu } from "@/lib/plugins/obsidian";
import { type PluginHost, pluginsAllowedHere } from "@/lib/plugins/PluginHost";
import type { MenuItem } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const noHost = () => () => {};

export function usePluginHost() {
  const { plugins } = useWorkspace();
  useSyncExternalStore(plugins?.subscribe ?? noHost, plugins?.getSnapshot ?? (() => 0), () => 0);
  return plugins;
}

/** Puts a DOM element built by a plugin into the React tree. */
export function DomSlot({ el, className }: { el: HTMLElement; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.appendChild(el);
    return () => {
      if (el.parentElement === host) host.removeChild(el);
    };
  }, [el]);
  return <div ref={ref} className={className} style={className ? undefined : { display: "contents" }} />;
}

/** An Obsidian / Lucide icon by name, as plugins name them. */
export function PluginIcon({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (ref.current) setIcon(ref.current, name);
  }, [name]);
  return <span ref={ref} className="plugin-icon" />;
}

/** Turns a menu plugins filled in into items for the app's menu. */
export function pluginMenuItems(menu: PluginMenu): MenuItem[] {
  const items: MenuItem[] = [];
  for (const item of menu.flatten()) {
    if (item === "separator") {
      if (items.length && !items[items.length - 1].separator) items.push({ separator: true });
      continue;
    }
    if (item.disabled || item.isLabel) continue;
    items.push({
      title: typeof item.title === "string" ? item.title : (item.title.textContent ?? ""),
      icon: item.icon ? <PluginIcon name={item.icon} /> : undefined,
      danger: item.warning,
      onClick: () => item.callback?.(new MouseEvent("click")),
    });
  }
  while (items.length && items[items.length - 1].separator) items.pop();
  return items;
}

export function PluginRibbon() {
  const plugins = usePluginHost();
  if (!plugins) return null;
  return (
    <>
      {plugins.app.plugins.ribbon.map((item) => (
        <DomSlot key={`${item.pluginId}:${item.title}`} el={item.el} />
      ))}
    </>
  );
}

export function PluginStatusBar() {
  const plugins = usePluginHost();
  if (!plugins) return null;
  return (
    <>
      {plugins.app.plugins.statusBar.map((el, i) => (
        <DomSlot key={i} el={el} />
      ))}
    </>
  );
}

/** Sidebar tabs for the views plugins opened (Obsidian puts them in the right sidebar). */
export function usePluginLeaves() {
  const plugins = usePluginHost();
  return plugins?.app.workspace.sidebarLeaves ?? [];
}

export function PluginLeafView({ leafId }: { leafId: string }) {
  const plugins = usePluginHost();
  const leaf = plugins?.app.workspace.sidebarLeaves.find((l) => l.id === leafId);
  useEffect(() => {
    if (leaf) leaf.view.onResize();
  }, [leaf]);
  if (!leaf) return <div className="pane-empty">This view was closed.</div>;
  return <DomSlot el={leaf.view.containerEl} className="plugin-view-container" />;
}

/** A plugin's own settings tab. */
export function PluginSettingTabView({ id }: { id: string }) {
  const plugins = usePluginHost();
  const tab = plugins?.app.plugins.settingTabs.get(id);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!tab || !host) return;
    tab.containerEl.addClass("vertical-tab-content-inner");
    tab.containerEl.empty();
    host.appendChild(tab.containerEl);
    try {
      tab.display();
    } catch (error) {
      console.error(error);
      tab.containerEl.createEl("p", { cls: "setting-error", text: `This plugin's settings failed to open: ${(error as Error).message}` });
    }
    return () => {
      try {
        tab.hide();
      } finally {
        tab.containerEl.remove();
      }
    };
  }, [tab]);
  if (!tab) return <p className="setting-item-description">This plugin is not running, so its options are not available.</p>;
  return <div ref={ref} />;
}

// ---------- the Community plugins page ----------

export function CommunityPluginSettings({ openTab }: { openTab: (id: string) => void }) {
  const ws = useWorkspace();
  const plugins = usePluginHost();
  const [browsing, setBrowsing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const allowed = pluginsAllowedHere();

  if (!plugins) return <p className="setting-item-description">Plugins start once the vault has loaded.</p>;

  const run = async (id: string, what: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await what();
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (browsing) return <PluginBrowser host={plugins} onBack={() => setBrowsing(false)} />;

  const installed = plugins.list();
  return (
    <>
      <h2>Community plugins</h2>
      <div className="setting-item">
        <div className="setting-item-info">
          <div className="setting-item-name">Turn on community plugins in this browser</div>
          <div className="setting-item-description">
            Plugins are code made by other people. They run with the same access as you, and can read and change every note in
            this vault. Only turn them on if you trust the plugins you install. This choice is kept per browser.
          </div>
        </div>
        <div className="setting-item-control">
          <div
            className={`checkbox-container${allowed ? " is-enabled" : ""}`}
            role="switch"
            aria-checked={allowed}
            aria-label="Turn on community plugins in this browser"
            tabIndex={0}
            onClick={() => run("allowed", () => plugins.setAllowedHere(!allowed))}
          />
        </div>
      </div>
      <div className="setting-item">
        <div className="setting-item-info">
          <div className="setting-item-name">Community plugins</div>
          <div className="setting-item-description">
            Browse Obsidian&apos;s community plugin directory and install plugins into this vault, under{" "}
            <code>.obsidian/plugins</code>. Desktop-only plugins cannot run in a browser.
          </div>
        </div>
        <div className="setting-item-control">
          <button className="mod-cta" onClick={() => setBrowsing(true)}>
            Browse
          </button>
        </div>
      </div>

      <h3>Installed plugins</h3>
      {installed.length === 0 && <p className="setting-item-description">No plugins installed in this vault yet.</p>}
      {installed.map((p) => {
        const id = p.manifest.id;
        const hasTab = plugins.app.plugins.settingTabs.has(id);
        return (
          <div key={id} className={`setting-item installed-plugin${p.error ? " has-error" : ""}`}>
            <div className="setting-item-info">
              <div className="setting-item-name">
                {p.manifest.name} <span className="installed-plugin-version">v{p.manifest.version}</span>
              </div>
              <div className="setting-item-description">
                {p.manifest.author && <>By {p.manifest.author}. </>}
                {p.manifest.description}
              </div>
              {p.error && <div className="setting-error">Failed to load: {p.error}</div>}
              {p.enabled && !allowed && (
                <div className="setting-item-description mod-warning">Turned on for the vault, but plugins are off in this browser.</div>
              )}
            </div>
            <div className="setting-item-control">
              {hasTab && (
                <button className="clickable-icon" aria-label="Options" title="Options" onClick={() => openTab(id)}>
                  <SettingsIcon size={16} />
                </button>
              )}
              <button
                className="clickable-icon"
                aria-label="Check for updates"
                title="Check for updates"
                disabled={busy !== null}
                onClick={() =>
                  run(id, async () => {
                    const before = p.manifest.version;
                    const m = await plugins.install(id);
                    ws.notice(m.version === before ? `${m.name} is up to date.` : `${m.name} updated to ${m.version}.`);
                  })
                }
              >
                <RefreshCw size={16} className={busy === id ? "is-spinning" : undefined} />
              </button>
              <button
                className="clickable-icon mod-warning"
                aria-label="Uninstall"
                title="Uninstall"
                disabled={busy !== null}
                onClick={async () => {
                  if (await ws.askConfirm("Uninstall plugin", `Remove ${p.manifest.name} and its settings from this vault?`, "Uninstall"))
                    void run(id, () => plugins.uninstall(id));
                }}
              >
                <Trash2 size={16} />
              </button>
              <div
                className={`checkbox-container${p.enabled ? " is-enabled" : ""}`}
                role="switch"
                aria-checked={p.enabled}
                aria-label={`Turn ${p.manifest.name} ${p.enabled ? "off" : "on"}`}
                tabIndex={0}
                onClick={() => busy === null && run(id, () => (p.enabled ? plugins.disable(id) : plugins.enable(id)))}
              />
            </div>
          </div>
        );
      })}
    </>
  );
}

function PluginBrowser({ host, onBack }: { host: PluginHost; onBack: () => void }) {
  const ws = useWorkspace();
  const [listing, setListing] = useState<PluginListing[] | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [installing, setInstalling] = useState<string | null>(null);

  useEffect(() => {
    api.plugins.directory().then(
      (d) => {
        setDisabled(!d.enabled);
        setListing(d.plugins);
      },
      (e) => setError(e.message),
    );
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = listing ?? [];
    const hits = q
      ? all.filter((p) => `${p.name} ${p.author} ${p.description}`.toLowerCase().includes(q))
      : all;
    return hits.slice(0, 100);
  }, [listing, query]);

  const install = async (p: PluginListing) => {
    setInstalling(p.id);
    try {
      const m = await host.install(p.id);
      ws.notice(`Installed ${m.name} ${m.version}. Turn it on under Installed plugins.`);
    } catch (e) {
      ws.notice(e instanceof ApiError ? e.message : `Could not install ${p.name}: ${(e as Error).message}`);
    } finally {
      setInstalling(null);
    }
  };

  return (
    <>
      <div className="plugin-browser-header">
        <button onClick={onBack}>← Back</button>
        <h2>Browse community plugins</h2>
      </div>
      {disabled && <p className="setting-error">The server admin has turned off installing community plugins.</p>}
      {error && <p className="setting-error">{error}</p>}
      <input
        type="search"
        className="setting-input plugin-browser-search"
        placeholder={listing ? `Search ${listing.length.toLocaleString()} plugins…` : "Loading the plugin directory…"}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
      />
      <div className="plugin-browser-list">
        {results.map((p) => {
          const installed = host.get(p.id);
          return (
            <div key={p.id} className="setting-item">
              <div className="setting-item-info">
                <div className="setting-item-name">{p.name}</div>
                <div className="setting-item-description">
                  By {p.author}. {p.description}
                </div>
              </div>
              <div className="setting-item-control">
                <button disabled={disabled || installing !== null} className={installed ? undefined : "mod-cta"} onClick={() => install(p)}>
                  {installing === p.id ? (
                    "Installing…"
                  ) : installed ? (
                    "Reinstall"
                  ) : (
                    <>
                      <Download size={14} /> Install
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
        {listing && results.length === 0 && <p className="setting-item-description">No plugins match.</p>}
      </div>
    </>
  );
}
