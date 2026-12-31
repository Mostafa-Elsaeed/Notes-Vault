import { type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import { isOn } from "@/lib/features";
import { editorViews } from "@/lib/plugins/editors";
import { PluginHost } from "@/lib/plugins/PluginHost";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { viewTitle } from "@/lib/viewTab";
import { activeOf } from "./actionCore";
import type { Section } from "./settingsSections";
import { withPanel } from "./useVaultLayout";
import type { Layout, Workspace } from "./WorkspaceContext";

const noSubscribe = () => () => {};
const zero = () => 0;

interface Options extends Pick<Workspace, "setLayout"> {
  vault: VaultStore;
  layoutNow: () => Layout;
  wsRef: RefObject<Workspace | null>;
  setSettingsOpen: (section: false | Section) => void;
}

/** Loads the vault, then the community plugins it has turned on. */
export function usePluginHost({ vault, layoutNow, wsRef, setLayout, setSettingsOpen }: Options) {
  const [plugins, setPlugins] = useState<PluginHost | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Another one when plugins added or removed commands. */
  const pluginVersion = useSyncExternalStore(plugins?.subscribe ?? noSubscribe, plugins?.getSnapshot ?? zero, zero);

  useEffect(() => {
    let cancelled = false;
    let host: PluginHost | null = null;
    const current = () => activeOf(layoutNow());
    vault.load().then(
      () => {
        if (cancelled) return;
        host = new PluginHost({
          vault,
          activePath: () => (viewTitle(current()?.path) === null ? (current()?.path ?? null) : null),
          activeLeafId: () => layoutNow().activeId,
          activeMode: () => current()?.mode ?? "source",
          activeEditorView: () => (current()?.mode === "source" ? (editorViews.get(layoutNow().activeId) ?? null) : null),
          openFile: (path, newLeaf) => wsRef.current?.openFile(path, { newLeaf }),
          openLink: (linktext, sourcePath, newLeaf) => wsRef.current?.openLink(linktext, sourcePath, newLeaf) ?? Promise.resolve(),
          setMode: (mode) => wsRef.current?.setMode(layoutNow().activeId, mode),
          openSettings: (tabId) => setSettingsOpen(tabId ? `plugin:${tabId}` : "plugins"),
          closeSettings: () => setSettingsOpen(false),
          appCommands: () => (wsRef.current?.commands ?? []).filter((c) => !c.fromPlugin),
          revealSidebar: (leafId) => {
            const type = leafId && host?.app.workspace.sidebarLeaves.find((x) => x.id === leafId)?.getViewState().type;
            setLayout((l) => (leafId ? withPanel(l, `plugin:${leafId}`, `view:${type}`) : { ...l, rightOpen: true }));
          },
        });
        setPlugins(host);
        if (isOn("plugins")) host.start().catch((e) => console.error("Community plugins failed to start", e));
      },
      (e) => setLoadError(e.message),
    );
    return () => {
      cancelled = true;
      host?.dispose();
      vault.dispose();
    };
  }, [vault, layoutNow, wsRef, setLayout, setSettingsOpen]);

  return { plugins, pluginVersion, loadError };
}
