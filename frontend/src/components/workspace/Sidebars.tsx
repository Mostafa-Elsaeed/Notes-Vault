"use client";

import { ChevronDown, ChevronRight, LayoutList, Link2, ListPlus, ListTree, MessageSquare, MoreVertical, PenLine, Plus, Search as SearchIcon, Waypoints } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useAiStatus } from "@/lib/ai";
import { api, type SearchHit } from "@/lib/api";
import { useFeature } from "@/lib/features";
import { readNow, useReading } from "@/lib/handwriting/reader";
import { useSupertags } from "@/lib/supertags/store";
import { parseLinktext } from "@/lib/vault/metadata";
import { key, parentOf, stem } from "@/lib/vault/paths";
import { ChatView, useChatPlace } from "./ChatView";
import { useVaultSnapshot } from "./hooks";
import { PluginIcon, PluginLeafView, usePluginLeaves } from "./plugins";
import { type RightTab, useWorkspace } from "./WorkspaceContext";

// ---------- Search (left sidebar) ----------

export function SearchView({ query, setQuery }: { query: string; setQuery: (q: string) => void }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const { news } = useReading();
  const tagQuery = /^tag:(#?\S+)$/.exec(query.trim());

  useEffect(() => {
    if (tagQuery || !query.trim()) return;
    const handle = setTimeout(() => {
      api.files.search(vault.id, query).then(setHits, (e) => ws.notice(e.message));
    }, 250);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, vault.id, snapshot, news]);
  const searching = !!query.trim() && !tagQuery;
  useEffect(() => {
    if (searching) readNow();
  }, [searching, query]);

  const tagHits = useMemo(() => {
    if (!tagQuery) return null;
    const wanted = key(tagQuery[1].startsWith("#") ? tagQuery[1] : `#${tagQuery[1]}`);
    return vault
      .getMarkdownFiles()
      .filter((f) => !vault.lockOf(f.path))
      .filter((f) =>
        vault.getFileCache(f.path)?.tags.some((t) => key(t.tag) === wanted || key(t.tag).startsWith(wanted + "/")),
      )
      .map((f): SearchHit => ({ path: f.path, snippet: null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagQuery?.[1], vault, snapshot]);

  const results = query.trim() ? (tagHits ?? hits ?? []) : [];

  return (
    <div className="search-view">
      <div className="search-input-container">
        <SearchIcon size={14} className="search-input-icon" />
        <input
          type="search"
          placeholder="Search…"
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
        />
      </div>
      {query.trim() && <div className="search-result-count">{results.length} results</div>}
      {searching && <HandwritingState />}
      <div className="search-results">
        {results.map((hit) => (
          <div key={hit.path} className="search-result" onClick={(e) => ws.openFile(hit.path, { newLeaf: e.ctrlKey || e.metaKey, to: hit.page ? { place: { page: hit.page } } : undefined })}>
            <div className="search-result-file-title">{stem(hit.path)}</div>
            {hit.handwriting && (
              <div className="search-result-handwriting">
                <PenLine size={12} /> Handwriting{hit.page ? `, page ${hit.page}` : ""}
              </div>
            )}
            {parentOf(hit.path) && <div className="search-result-folder">{parentOf(hit.path)}</div>}
            {hit.snippet && <div className="search-result-file-match">{highlight(hit.snippet, query)}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Says when handwriting may be missing from the results, and why. */
function HandwritingState() {
  const ws = useWorkspace();
  const status = useAiStatus();
  const on = useFeature("handwritingSearch");
  const { running, files, waiting, problem } = useReading();
  if (!status || !files || !on) return null;
  if (!status.readHandwriting || !status.available) {
    if (status.mode === "off") return null;
    return (
      <div className="search-handwriting-state">
        Handwriting is not searched.{" "}
        <button onClick={() => ws.openSettings("ai")}>
          Turn it on
        </button>
      </div>
    );
  }
  if (!waiting) return null;
  const count = waiting === 1 ? "1 file" : `${waiting} files`;
  return (
    <div className="search-handwriting-state">
      {running ? `Reading handwriting: ${count} left…` : problem ? `The handwriting in ${count} could not be read yet. ${problem}` : `The handwriting in ${count} is not read yet.`}
    </div>
  );
}

function highlight(text: string, query: string) {
  const i = text.toLowerCase().indexOf(query.trim().toLowerCase());
  if (i < 0 || !query.trim()) return text;
  const end = i + query.trim().length;
  return (
    <>
      {text.slice(0, i)}
      <span className="search-result-file-matched-text">{text.slice(i, end)}</span>
      {text.slice(end)}
    </>
  );
}

// ---------- Tags (left sidebar) ----------

export function TagsView() {
  const ws = useWorkspace();
  useVaultSnapshot(ws.vault);
  const supertags = useSupertags(ws.vault);
  const on = useFeature("supertags");
  const isSuper = (tag: string) => supertags.some((s) => key(s.tag) === key(tag));
  const counts = ws.vault.getTags().map(([tag, count]): [string, number] => [tag.slice(1), count]);
  const unused = supertags.filter((s) => !counts.some(([tag]) => key(tag) === key(s.tag))).map((s): [string, number] => [s.tag, 0]);
  const tags = [...counts, ...unused].sort((a, b) => a[0].localeCompare(b[0]));

  const menu = (e: React.MouseEvent, tag: string) => {
    e.preventDefault();
    e.stopPropagation();
    ws.showMenu(e, [
      ...(on ? [{ title: "Open as a view", icon: <LayoutList size={16} />, onClick: () => ws.openTag(tag) }] : []),
      { title: "Search for the tag", icon: <SearchIcon size={16} />, onClick: () => ws.showSearch(`tag:#${tag}`) },
      ...(on ? [{ title: isSuper(tag) ? "Change fields…" : "Add fields (supertag)…", icon: <ListPlus size={16} />, onClick: () => ws.editSupertag(tag) }] : []),
    ]);
  };

  return (
    <div className="tag-pane">
      {on && (
        <button className="tag-pane-new" onClick={() => ws.editSupertag(null)}>
          <Plus size={16} /> New supertag
        </button>
      )}
      {tags.length === 0 && <div className="pane-empty">No tags found. Add #tags to your notes.</div>}
      {tags.map(([tag, count]) => (
        <div
          key={tag}
          className="tree-item-self tag-pane-tag"
          title={isSuper(tag) ? "Open the view of these notes" : undefined}
          onClick={() => (isSuper(tag) ? ws.openTag(tag) : ws.showSearch(`tag:#${tag}`))}
          onContextMenu={(e) => menu(e, tag)}
        >
          {isSuper(tag) && <LayoutList size={14} className="tag-pane-super" />}
          <span className="tree-item-inner">#{tag}</span>
          <span className="tree-item-flair">{count}</span>
          <button className="clickable-icon" aria-label={`Menu of #${tag}`} onClick={(e) => menu(e, tag)}>
            <MoreVertical size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

// ---------- Right sidebar ----------

export function RightSidebar() {
  const ws = useWorkspace();
  const pluginLeaves = usePluginLeaves();
  const chatHere = useChatPlace() === "right";
  // A view that is gone (a plugin's after a reload, or a chat that was moved) falls back to backlinks.
  const wanted = ws.layout.rightTab;
  const gone = wanted === "chat" ? !chatHere : wanted.startsWith("plugin:") && !pluginLeaves.some((l) => `plugin:${l.id}` === wanted);
  const tab = gone ? "backlinks" : wanted;
  const setTab = (rightTab: RightTab) => ws.setLayout((l) => ({ ...l, rightTab }));
  const tabs: { id: RightTab; label: string; icon: React.ReactNode }[] = [
    { id: "backlinks", label: "Backlinks", icon: <Link2 size={16} /> },
    { id: "outgoing", label: "Outgoing links", icon: <Waypoints size={16} /> },
    { id: "outline", label: "Outline", icon: <ListTree size={16} /> },
    ...(chatHere ? [{ id: "chat" as const, label: "AI chat", icon: <MessageSquare size={16} /> }] : []),
  ];

  return (
    <>
      <div className="workspace-tab-header-container">
        {tabs.map((t) => (
          <div
            key={t.id}
            className={`workspace-tab-header clickable-icon${tab === t.id ? " is-active" : ""}`}
            aria-label={t.label}
            title={t.label}
            onClick={() => setTab(t.id)}
          >
            {t.icon}
          </div>
        ))}
        {pluginLeaves.map((leaf) => (
          <div
            key={leaf.id}
            className={`workspace-tab-header clickable-icon${tab === `plugin:${leaf.id}` ? " is-active" : ""}`}
            aria-label={leaf.getDisplayText()}
            title={leaf.getDisplayText()}
            onClick={() => setTab(`plugin:${leaf.id}`)}
          >
            <PluginIcon name={leaf.getIcon()} />
          </div>
        ))}
      </div>
      <div className="workspace-leaf-content sidebar-content">
        {tab === "backlinks" && <BacklinksView />}
        {tab === "outgoing" && <OutgoingView />}
        {tab === "outline" && <OutlineView />}
        {tab === "chat" && <ChatView />}
        {tab.startsWith("plugin:") && <PluginLeafView leafId={tab.slice("plugin:".length)} />}
      </div>
    </>
  );
}

function useActiveMarkdown() {
  const ws = useWorkspace();
  useVaultSnapshot(ws.vault);
  const path = ws.activeLeaf.path;
  return path && ws.vault.getEntry(path) ? path : null;
}

function Collapsible({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="backlink-pane-section">
      <div className="tree-item-self is-clickable section-title" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span className="tree-item-inner">{title}</span>
        <span className="tree-item-flair">{count}</span>
      </div>
      {open && <div className="search-results">{children}</div>}
    </div>
  );
}

function BacklinksView() {
  const ws = useWorkspace();
  const path = useActiveMarkdown();
  if (!path) return <div className="pane-empty">No file is open.</div>;

  const linked = ws.vault.getBacklinks(path);
  const name = stem(path);
  const unlinked = ws.vault
    .getMarkdownFiles()
    .filter((f) => key(f.path) !== key(path) && !linked.some((l) => key(l.source) === key(f.path)))
    .filter((f) => ws.vault.cachedRead(f.path)?.toLowerCase().includes(name.toLowerCase()));

  return (
    <>
      <div className="pane-subtitle">Backlinks for {name}</div>
      <Collapsible title="Linked mentions" count={linked.length}>
        {linked.length === 0 && <div className="pane-empty">No backlinks found.</div>}
        {linked.map((l) => (
          <div key={l.source} className="search-result" onClick={(e) => ws.openFile(l.source, { newLeaf: e.ctrlKey || e.metaKey })}>
            <div className="search-result-file-title">{stem(l.source)}</div>
            <div className="search-result-file-match">{lineMentioning(ws.vault.cachedRead(l.source), path, ws.vault)}</div>
          </div>
        ))}
      </Collapsible>
      <Collapsible title="Unlinked mentions" count={unlinked.length}>
        {unlinked.map((f) => (
          <div key={f.path} className="search-result" onClick={() => ws.openFile(f.path)}>
            <div className="search-result-file-title">{stem(f.path)}</div>
          </div>
        ))}
      </Collapsible>
    </>
  );
}

function lineMentioning(content: string | undefined, target: string, vault: ReturnType<typeof useWorkspace>["vault"]) {
  if (!content) return null;
  for (const line of content.split("\n")) {
    for (const m of line.matchAll(/\[\[([^\]\n]+?)\]\]/g)) {
      const dest = vault.getFirstLinkpathDest(parseLinktext(m[1]).path, target);
      if (dest && key(dest.path) === key(target)) return line.trim().replace(/(\[\[[^\]|#]*)#(?:page|quote)=[^\]|]*/g, "$1").slice(0, 200);
    }
  }
  return null;
}

function OutgoingView() {
  const ws = useWorkspace();
  const path = useActiveMarkdown();
  if (!path) return <div className="pane-empty">No file is open.</div>;

  const resolved = Object.keys(ws.vault.resolvedLinks[path] ?? {});
  const unresolved = Object.keys(ws.vault.unresolvedLinks[path] ?? {});
  return (
    <>
      <div className="pane-subtitle">Outgoing links from {stem(path)}</div>
      <Collapsible title="Links" count={resolved.length}>
        {resolved.map((target) => (
          <div key={target} className="search-result" onClick={() => ws.openFile(target)}>
            <div className="search-result-file-title">{stem(target)}</div>
          </div>
        ))}
      </Collapsible>
      <Collapsible title="Unresolved links" count={unresolved.length}>
        {unresolved.map((target) => (
          <div key={target} className="search-result is-unresolved" onClick={() => ws.openLink(target, path)}>
            <div className="search-result-file-title">{target}</div>
          </div>
        ))}
      </Collapsible>
    </>
  );
}

function OutlineView() {
  const ws = useWorkspace();
  const path = useActiveMarkdown();
  if (!path) return <div className="pane-empty">No file is open.</div>;
  const headings = ws.vault.getFileCache(path)?.headings ?? [];
  if (headings.length === 0) return <div className="pane-empty">No headings in this note.</div>;
  const minLevel = Math.min(...headings.map((h) => h.level));

  const jump = (line: number, text: string) => {
    // Reading view: scroll to the heading element; editing view: move the cursor to the line.
    const leaf = document.querySelector(".workspace-leaf.mod-active");
    const heading = [...(leaf?.querySelectorAll<HTMLElement>("[data-heading]") ?? [])].find((h) => h.dataset.heading === text);
    if (heading) return heading.scrollIntoView({ behavior: "smooth", block: "start" });
    window.dispatchEvent(new CustomEvent("notesvault:goto-line", { detail: { line } }));
  };

  return (
    <div className="outline">
      {headings.map((h, i) => (
        <div
          key={i}
          className="tree-item-self is-clickable outline-heading"
          style={{ paddingInlineStart: 12 + (h.level - minLevel) * 16 }}
          onClick={() => jump(h.position.line, h.heading)}
        >
          <span className="tree-item-inner">{h.heading}</span>
        </div>
      ))}
    </div>
  );
}
