"use client";

// What the command prompt can do with files, and how it lays them out in tiles.

import { Columns2, Copy, FilePlus, FileText, FolderInput, Folder, Pencil, TOOL_ICONS, Trash2 } from "@/components/ui/appIcons";
import { isBoard } from "@/lib/board/file";
import { isOn, useFeatures } from "@/lib/features";
import { fuzzyScore, matchesWords, roomIn, shaped, shapeIn, type TileName, tilesIn } from "@/lib/prompt";
import { keyOf } from "@/lib/promptOwn";
import { useSettings } from "@/lib/settings";
import { addTile, arrange, type Direction, layOut, type Leaf, newLeaf, putAtSide, shown, sizeTo, type Tiles } from "@/lib/tiles";
import { basename, isMarkdown, isSameOrInside, join, parentOf, stem, validateName } from "@/lib/vault/paths";
import { viewFeature, viewsNow, viewTitle } from "@/lib/viewTab";
import type { Step, Suggestion } from "./PromptBox";
import { askToDelete, UNDO_AFTER } from "./promptTasks";
import { useUndo } from "./useUndo";
import { type Layout, useWorkspace } from "./WorkspaceContext";

/** How many notes are above the pages in the quick switcher, before something is typed. */
const RECENT = 5;
/** Without a number, more tiles than this are not made of the tabs that are open. */
const TABS = 4;

export const nameOf = (path: string) => (isMarkdown(path) || isBoard(path) ? stem(path) : basename(path));

/** What a file or a page looks like in a list. */
export function FileIcon({ path }: { path: string }) {
  const tool = isBoard(path) ? "board" : viewFeature(path);
  const Icon = tool ? TOOL_ICONS[tool] : FileText;
  return <Icon size={16} />;
}

/** The tiles as they will be, small. */
export function Picture({ tiles }: { tiles: Tiles }) {
  return (
    <svg width={22} height={16} viewBox="0 0 22 16" aria-hidden="true">
      {[...arrange(tiles).tiles.values()].map((r, i) => (
        <rect key={i} x={r.x * 22 + 0.75} y={r.y * 16 + 0.75} width={r.w * 22 - 1.5} height={r.h * 16 - 1.5} rx={1.5} fill="none" stroke="currentColor" />
      ))}
    </svg>
  );
}

export function usePromptFiles() {
  const ws = useWorkspace();
  const { vault, layout } = ws;
  const { showHidden } = useSettings();
  const features = useFeatures();
  const undo = useUndo();
  const active = vault.getEntry(ws.activeLeaf.path ?? "")?.kind === "file" ? ws.activeLeaf.path : null;

  const ownKey = (path: string) => keyOf(viewTitle(path) ? { kind: "page", id: path } : { kind: "file", vault: vault.id, id: path });
  /** Files and pages whose names fit, the best first; the last ones that were changed before something is typed. @param fits Only these files, and no pages */
  const find = (query: string, fits?: (path: string) => boolean): (Suggestion & { score: number })[] => {
    const files = vault
      .getFiles(showHidden)
      .flatMap((f) => {
        const score = fits && !fits(f.path) ? null : fuzzyScore(query, f.path);
        return score === null ? [] : [{ f, score }];
      })
      .sort((a, b) => a.score - b.score || b.f.mtime - a.f.mtime)
      .slice(0, 50)
      .map(({ f, score }) => ({ id: f.path, own: ownKey(f.path), preview: f.path, icon: <FileIcon path={f.path} />, title: nameOf(f.path), note: parentOf(f.path), score, run: (inNewLeaf: boolean) => ws.openFile(f.path, { newLeaf: inNewLeaf }) }));
    if (fits) return files;
    const views = viewsNow(features).flatMap(({ path, title }) => {
      const score = fuzzyScore(query, title);
      return score === null ? [] : [{ id: path, own: ownKey(path), icon: <FileIcon path={path} />, title, note: "Page", score, run: (inNewLeaf: boolean) => ws.openFile(path, { newLeaf: inNewLeaf }) }];
    });
    // The last notes come first; what was typed decides otherwise.
    return query.trim() ? [...views.filter((v) => v.score < 0), ...files] : [...files.slice(0, RECENT), ...views, ...files.slice(RECENT)];
  };

  const folders = (path: string, text: string): Suggestion[] =>
    ["", ...vault.getVisibleEntries(showHidden).flatMap((e) => (e.kind === "folder" && !vault.isClosed(e.path) ? [e.path] : []))]
      .filter((f) => f !== parentOf(path) && !isSameOrInside(f, path) && (!text.trim() || matchesWords(text, f || "Top of the vault")))
      .sort((a, b) => a.localeCompare(b))
      .map((f) => ({ id: `folder ${f}`, title: f || "Top of the vault", icon: <Folder size={16} />, group: `Move ${nameOf(path)} to`, stays: true, run: () => undo.move(path, join(f, basename(path)), `"${nameOf(path)}" is in ${f || "the top of the vault"} now.`, () => ws.moveInto([path], f)) }));

  const renamed = (path: string, text: string): Suggestion[] => {
    const name = text.trim();
    if (!name || name === nameOf(path)) return [];
    const run = async () => {
      const problem = validateName(name);
      if (problem) return ws.notice(problem), false;
      const extension = nameOf(path) === basename(path) ? "" : basename(path).slice(stem(path).length);
      const to = join(parentOf(path), name + extension);
      return undo.move(path, to, `"${nameOf(path)}" is called "${name}" now.`, () => ws.renameTo(path, to));
    };
    return [{ id: "new name", title: name, icon: <Pencil size={16} />, group: `Rename ${nameOf(path)} to`, isAdding: true, run }];
  };
  const deleteStep = (path: string) => askToDelete(nameOf(path), UNDO_AFTER, () => undo.remove(path, `"${nameOf(path)}" was deleted.`));

  const renameStep = (path: string): Step => ({ title: `Rename ${nameOf(path)}`, placeholder: "Its new name", items: (text) => ({ named: [], last: renamed(path, text) }) });
  const moveStep = (path: string): Step => ({ title: `Move ${nameOf(path)}`, placeholder: "To which folder?", items: () => ({ named: folders(path, "") }) });

  /** Beside or below what is open. */
  const openIn = (path: string, dir: Direction) => {
    const leaf = newLeaf(path);
    ws.setLayout((l) => ({ ...addTile(l, l.activeId, leaf, dir), activeId: leaf.id }));
  };

  const stepOf = (path: string): Step => {
    const isPage = viewTitle(path) !== null;
    const named: Suggestion[] = [
      ...(path === ws.activeLeaf.path ? [] : [{ id: "open", title: "Open", icon: <FileText size={16} />, run: () => ws.openFile(path) }]),
      { id: "tab", title: "Open in a new tab", icon: <FilePlus size={16} />, press: "Mod+Enter", run: () => ws.openFile(path, { newLeaf: true }) },
      ...(isOn("tiling", features)
        ? [
            { id: "right", title: "Open in a tile on the right", icon: <Columns2 size={16} />, press: "Mod+Shift+Enter", run: () => openIn(path, "row") },
            { id: "below", title: "Open in a tile below", icon: <Columns2 size={16} className="is-turned" />, run: () => openIn(path, "column") },
          ]
        : []),
      ...(isPage
        ? []
        : [
            { id: "rename", title: "Rename…", icon: <Pencil size={16} />, press: "F2", step: renameStep(path) },
            { id: "move", title: "Move to a folder…", icon: <FolderInput size={16} />, press: "Mod+Shift+M", step: moveStep(path) },
            { id: "copy", title: "Make a copy", icon: <Copy size={16} />, stays: true, run: () => ws.copyEntry(path) },
            { id: "delete", title: "Delete", icon: <Trash2 size={16} />, press: "Mod+D", step: deleteStep(path) },
          ]),
    ];
    return { title: viewTitle(path) ?? nameOf(path), placeholder: isPage ? "Choose what to do" : "Choose what to do, or write a new name", items: (text) => ({ named, last: isPage ? [] : renamed(path, text) }) };
  };

  /** A file or a page that is there; null otherwise. */
  const row = (path: string): Suggestion | null => {
    const title = viewsNow(features).find((v) => v.path === path)?.title;
    if (!title && vault.getEntry(path)?.kind !== "file") return null;
    return { id: path, own: ownKey(path), preview: path, title: title ?? nameOf(path), note: title ? "Page" : parentOf(path), icon: <FileIcon path={path} />, group: "Open", step: stepOf(path), run: (inNewLeaf) => ws.openFile(path, { newLeaf: inNewLeaf }) };
  };

  // ---------- tiles ----------

  const leafOf = (path: string, used: Leaf[]): Leaf => layout.leaves.find((l) => l.path === path && !used.includes(l)) ?? newLeaf(path);
  const tiles = (id: string, title: string, columns: Leaf[][]): Suggestion => ({
    id,
    title,
    icon: <Picture tiles={layOut({ ...layout, leaves: [] }, columns).tiles ?? "one"} />,
    group: "Arrange the tiles",
    stays: true,
    run: () => ws.setLayout((l) => layOut(l, columns)),
  });
  /** The file or page that is meant by a name. */
  const called = (name: string) => find(name).filter((f) => f.score < 0).sort((a, b) => Number(b.title.toLowerCase() === name.toLowerCase()) - Number(a.title.toLowerCase() === name.toLowerCase()))[0];

  /** "Ant | Rome, Tasks". `at` is the name that is being typed, with what fits it. */
  const named = (query: string, cursor: number) => {
    const columns = isOn("tiling", features) ? tilesIn(query) : null;
    if (!columns) return null;
    const used: Leaf[] = [];
    const found = columns.map((c) =>
      c.flatMap(({ name }) => {
        const file = name && called(name);
        if (!file) return [];
        const leaf = leafOf(file.id, used);
        used.push(leaf);
        return [leaf];
      }),
    );
    const at: TileName | undefined = columns.flat().find((t) => cursor >= t.from && cursor <= t.to);
    const isExact = !!at && called(at.name)?.title.toLowerCase() === at.name.toLowerCase();
    const completions: Suggestion[] = !at || isExact ? [] : find(at.name).slice(0, 8).map((f) => ({ id: `complete ${f.id}`, title: f.title, note: f.note, icon: f.icon, group: "Complete", complete: f.title, run: () => {} }));
    const title = found.filter((c) => c.length).map((c) => c.map((l) => viewTitle(l.path) ?? nameOf(l.path!)).join(" above ")).join(" | ");
    return { row: used.length > 1 ? tiles("tiles named", title, found) : null, at, completions, isOpenEnd: !!at && !isExact };
  };

  /** "3 columns" or "grid", with the tabs that are open: those on the screen first. */
  const shape = (query: string): Suggestion[] => {
    const wanted = isOn("tiling", features) ? shapeIn(query) : null;
    if (!wanted) return [];
    const now = shown(layout);
    const tabs = [...layout.leaves].sort((a, b) => Number(now.includes(b.id)) - Number(now.includes(a.id)));
    const count = wanted.count ?? Math.max(2, now.length, Math.min(TABS, tabs.length));
    const all = Array.from({ length: count }, (_, i) => tabs[i] ?? newLeaf());
    return [tiles("tiles shape", all.map((l) => viewTitle(l.path) ?? (l.path ? nameOf(l.path) : "New tab")).join(" | "), shaped(all, wanted.shape))];
  };

  /** "Left half" or "60%", for the active tile. */
  const room = (query: string): Suggestion[] => {
    const wanted = isOn("tiling", features) ? roomIn(query) : null;
    if (!wanted) return [];
    const to = (l: Layout): Layout => ("side" in wanted ? putAtSide(l, l.activeId, wanted.side, wanted.share, newLeaf) : sizeTo(l, l.activeId, wanted.dir, wanted.share));
    const next = to(layout);
    if (next === layout) return [];
    const title = viewTitle(ws.activeLeaf.path) ?? (ws.activeLeaf.path ? nameOf(ws.activeLeaf.path) : "New tab");
    return [{ id: "tile room", title, note: query.trim(), icon: <Picture tiles={next.tiles ?? next.activeId} />, group: "Arrange the tiles", stays: true, run: () => ws.setLayout(to) }];
  };

  return { active, find, row, room, renameStep, moveStep, deleteStep, stepOf, folders, renamed, named, shape, toDelete: (text: string): Suggestion[] => (text.trim() ? find(text).filter((f) => f.score < 0 && !viewTitle(f.id)).slice(0, 5).map((f) => ({ id: f.id, title: f.title, note: f.note, icon: f.icon, group: "Delete", step: deleteStep(f.id) })) : []) };
}
