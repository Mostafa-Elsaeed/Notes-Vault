"use client";

import { Calculator, CalendarDays, CirclePlus, CornerDownLeft, FilePlus, FileText, Flame, Search, Terminal } from "@/components/ui/appIcons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { isBoard } from "@/lib/board/file";
import { useFeatures, isOn } from "@/lib/features";
import { type Doing, hasSymbol, isFinished, matchesWords, readPrompt, sumOf } from "@/lib/prompt";
import { useSettings } from "@/lib/settings";
import { copyText } from "@/lib/shares";
import { tagsOf } from "@/lib/tasks/format";
import { INBOX, listName } from "@/lib/tasks/lists";
import { type Quick } from "@/lib/tasks/quick";
import { suggest, symbolAt } from "@/lib/tasks/suggest";
import { ensurePeriodNote } from "@/lib/templates";
import { editNote } from "@/lib/vault/edit";
import { basename, isMarkdown, parentOf, stem, validateName } from "@/lib/vault/paths";
import { viewsNow } from "@/lib/viewTab";
import { append } from "@/lib/voice/notes";
import { Coloured, ICONS, TaskChips } from "./TaskAdd";
import { type AddKind, habitKind, useQuickAdd } from "./useQuickAdd";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace } from "./WorkspaceContext";

/** Fuzzy match like Obsidian's prompts: every query character must appear in order. Lower score is better. */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  const t = text.toLowerCase();
  if (!q) return 0;
  let score = 0;
  let last = -1;
  for (const ch of q) {
    const i = t.indexOf(ch, last + 1);
    if (i < 0) return null;
    score += i - last - 1;
    last = i;
  }
  return score + (t.startsWith(q) ? -100 : t.includes(q) ? -50 : 0);
}

/** How many notes are above the pages in the quick switcher, before something is typed. */
const RECENT = 5;
/** How many files the command prompt offers, below the commands. */
const FILES = 6;

interface Suggestion {
  id: string;
  title: ReactNode;
  note?: ReactNode;
  icon?: ReactNode;
  /** The keys of a command. */
  keys?: string;
  /** Shown above the first one of a group. */
  group?: string;
  /** With Ctrl. For what is added, it means that another one follows. False: it could not be done, and the text stays. */
  run: (withCtrl: boolean) => void | Promise<void | boolean>;
  /** Only completes what is typed. */
  complete?: string;
  isAdding?: boolean;
}

interface PromptProps {
  onClose: () => void;
}
export function Prompt({ kind, onClose }: PromptProps & { kind: "switcher" | "commands" }) {
  return kind === "switcher" ? <Switcher onClose={onClose} /> : <Commands onClose={onClose} />;
}

/** Files and pages whose names fit, the best first; the last ones that were changed before something is typed. */
function useFiles(query: string): (Suggestion & { score: number })[] {
  const ws = useWorkspace();
  const { showHidden } = useSettings();
  const files = ws.vault
    .getFiles(showHidden)
    .flatMap((f) => {
      const score = fuzzyScore(query, f.path);
      return score === null ? [] : [{ f, score }];
    })
    .sort((a, b) => a.score - b.score || b.f.mtime - a.f.mtime)
    .slice(0, 50)
    .map(({ f, score }) => ({
      id: f.path,
      title: isMarkdown(f.path) || isBoard(f.path) ? stem(f.path) : basename(f.path),
      note: parentOf(f.path),
      score,
      run: (newLeaf: boolean) => ws.openFile(f.path, { newLeaf }),
    }));
  const views = viewsNow().flatMap(({ path, title }) => {
    const score = fuzzyScore(query, title);
    return score === null ? [] : [{ id: path, title, note: "Page", score, run: (newLeaf: boolean) => ws.openFile(path, { newLeaf }) }];
  });
  // The last notes come first; what was typed decides otherwise.
  return query.trim() ? [...views.filter((v) => v.score < 0), ...files] : [...files.slice(0, RECENT), ...views, ...files.slice(RECENT)];
}

/** Quick switcher (Alt+O). */
function Switcher({ onClose }: PromptProps) {
  const ws = useWorkspace();
  const { showHidden } = useSettings();
  const [query, setQuery] = useState("");
  const items: Suggestion[] = useFiles(query);
  const name = query.trim();
  if (name && !ws.vault.getFiles(showHidden).some((f) => stem(f.path).toLowerCase() === name.toLowerCase())) {
    items.push({ id: "__create", title: name, note: "Enter to create", run: (newLeaf) => void ws.openLink(name, "", newLeaf) });
  }
  return <PromptBox query={query} onQuery={setQuery} placeholder="Find or create a note..." items={items} verb="open" ctrl="to open in new tab" onClose={onClose} />;
}

const HABIT: AddKind = habitKind();

/** Command palette (Alt+P). It also understands what is written, such as a task, and does it without another window. */
function Commands({ onClose }: PromptProps) {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const features = useFeatures();
  const { label } = useKeyHint();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  /** What is after a symbol is completed while it is typed, and not again once it has been. */
  const [typing, setTyping] = useState(false);
  const tasks = useQuickAdd();
  const habits = useQuickAdd(HABIT);
  const files = useFiles(query);

  const { doing, rest, from } = readPrompt(query);
  const text = rest.trim();
  const isHabit = doing === "habit" && isOn("habits", features);
  const isTask = !isHabit && (doing === null || doing === "task") && isOn("tasks", features);
  const adding = isHabit ? habits : tasks;
  const quick = adding.read(rest);
  const symbols = (isHabit || isTask) && hasSymbol(rest, quick.marks);

  const typed = typing && (isHabit || isTask) && cursor >= from ? symbolAt(rest, cursor - from) : null;
  const completions: Suggestion[] = !typed
    ? []
    : suggest(typed, { quick, lists: adding.names, tags: adding.tags, statuses: adding.statuses })
        .filter((s) => s.insert !== rest.slice(typed.from, cursor - from))
        .map((s) => ({ id: `complete ${s.insert}`, title: s.title, note: s.note, icon: ICONS[s.kind], group: "Complete", complete: s.insert, run: () => {} }));

  const add = (as: AddKind | undefined, by: typeof tasks, q: Quick): Suggestion => {
    const one = by.resolve(q);
    const isList = as ? !!q.list : !!q.list || one.list !== INBOX;
    return {
      id: as ? "do habit" : "do task",
      title: q.title,
      note: (
        <span className="prompt-chips">
          <TaskChips {...one.task} due={as && one.task.remind === null ? null : one.task.due} list={isList ? one.list : null} isNewList={!by.lists.includes(one.list)} tags={tagsOf(one.task.body)} />
        </span>
      ),
      icon: as ? <Flame size={18} /> : <CirclePlus size={18} />,
      group: as ? "Add a habit" : `Add a task to ${listName(one.list)}`,
      isAdding: true,
      run: async () => {
        const problem = by.problemOf([one]);
        if (problem) return ws.notice(problem), false;
        await by.save([one]);
      },
    };
  };
  const actions: Partial<Record<Doing, Suggestion>> = {
    ...(isOn("tasks", features) && quick.title && !isHabit && { task: add(undefined, tasks, quick) }),
    ...(isOn("habits", features) && text && (isHabit || (doing === null && quick.repeat)) && { habit: add(HABIT, habits, habits.read(rest)) }),
    ...(text && {
      note: {
        id: "do note",
        title: text,
        icon: <FilePlus size={18} />,
        group: "Create a note",
        run: async (newLeaf) => {
          const problem = text.split("/").map(validateName).find(Boolean);
          if (problem) return ws.notice(problem), false;
          await ws.openLink(text, "", newLeaf);
        },
      },
      ...(isOn("calendar", features) && {
        today: {
          id: "do today",
          title: text,
          icon: <CalendarDays size={18} />,
          group: "Write in today's note",
          isAdding: true,
          run: async () => {
            await saves.flush();
            const note = await ensurePeriodNote(vault, "day", new Date());
            await editNote(vault, saves, note, (now) => append(now, text));
            ws.notice("Written in today's note.");
          },
        },
      }),
      search: { id: "do search", title: text, icon: <Search size={18} />, group: "Search in all files", run: () => ws.showSearch(text) },
    }),
  };

  const commands = ws.commands
    .filter((c) => !c.available || c.available())
    .flatMap((c) => {
      const score = fuzzyScore(query, c.name);
      const fits = matchesWords(query, c.name);
      return score === null && !fits ? [] : [{ score: score ?? 0, fits: fits || (score ?? 0) < 0, item: { id: c.id, title: c.name, icon: <Terminal size={16} />, keys: label(c.id), group: "Commands", run: () => c.run() } satisfies Suggestion }];
    })
    .sort((a, b) => Number(b.fits) - Number(a.fits) || a.score - b.score);
  const good = commands.filter((c) => c.fits).map((c) => c.item);
  const others = commands.filter((c) => !c.fits).map((c) => c.item);
  const open = files.filter((f) => f.score < 0).slice(0, FILES).map((f) => ({ ...f, icon: <FileText size={16} />, group: "Open" }));

  const sum = sumOf(query);
  const result: Suggestion[] = sum === null ? [] : [{ id: "do sum", title: sum, note: "Enter copies it", icon: <Calculator size={18} />, group: "Result", run: () => copyText(sum).then(() => ws.notice(`Copied ${sum}.`)) }];
  const chosen = doing && actions[doing] ? [actions[doing]] : [];
  const more = (["task", "habit", "note", "today", "search"] as const).flatMap((d) => (actions[d] && d !== doing ? [actions[d]] : []));

  let items: Suggestion[];
  if (!query.trim()) items = commands.map((c) => c.item);
  // A symbol, or the start of one, is never in a command.
  else if (symbols || typed) items = [...(chosen.length ? chosen : more.filter((a) => a.id === "do task" || a.id === "do habit")), ...completions, ...(typed ? [] : more.filter((a) => a.id !== "do task" && a.id !== "do habit"))];
  else items = [...result, ...good, ...chosen, ...open, ...(doing ? [] : more), ...others];

  const isOpenEnd = typed && completions.length > 0 && !isFinished(typed, quick.marks, adding.names);
  const start = isOpenEnd ? items.indexOf(completions[0]) : 0;

  const write = (value: string, to: number, isTyping: boolean) => {
    setQuery(value);
    setCursor(to);
    setTyping(isTyping);
  };
  return (
    <PromptBox
      query={query}
      onQuery={(value, to) => write(value, to, true)}
      onCursor={setCursor}
      placeholder="A command, a task, a note or a sum…"
      items={items}
      start={start}
      marks={symbols || doing === "task" || isHabit ? quick.marks.map((m) => ({ ...m, from: m.from + from, to: m.to + from })) : []}
      onComplete={(insert) => {
        const before = `${query.slice(0, from + typed!.from)}${insert} `;
        write(before + query.slice(cursor).trimStart(), before.length, false);
        return before.length;
      }}
      verb={items[start]?.isAdding ? "add" : "use"}
      ctrl={items.some((i) => i.isAdding) ? "to add and write another" : undefined}
      onClose={onClose}
    />
  );
}

interface PromptBoxProps extends PromptProps {
  query: string;
  onQuery: (text: string, cursor: number) => void;
  onCursor?: (cursor: number) => void;
  placeholder: string;
  items: Suggestion[];
  /** The one that Enter takes at first. */
  start?: number;
  marks?: Quick["marks"];
  /** Puts it into the text, and says where the cursor is then. */
  onComplete?: (insert: string) => number;
  verb: string;
  ctrl?: string;
}

function PromptBox({ query, onQuery, onCursor, placeholder, items, start = 0, marks, onComplete, verb, ctrl, onClose }: PromptBoxProps) {
  const ws = useWorkspace();
  /** Chosen with the arrows or the mouse; what is typed next begins at the start again. */
  const [moved, setMoved] = useState<number | null>(null);
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const selected = Math.min(moved ?? start, items.length - 1);

  useEffect(() => {
    // With the heading above it.
    const el = list.current?.querySelector(".is-selected");
    if (selected === 0) list.current?.scrollTo({ top: 0 });
    else el?.scrollIntoView({ block: "nearest" });
  }, [selected, query]);

  const choose = async (s: Suggestion | undefined, withCtrl: boolean) => {
    if (!s || busy.current) return;
    if (s.complete !== undefined) {
      const to = onComplete!(s.complete);
      setMoved(null);
      // Once React has written the new text into it.
      return void requestAnimationFrame(() => (field?.focus(), field?.setSelectionRange(to, to)));
    }
    if (!s.isAdding) {
      onClose();
      try {
        await s.run(withCtrl);
      } catch (error) {
        ws.notice((error as Error).message);
      }
      return;
    }
    // It stays open until it is saved, so that nothing that was written is lost.
    busy.current = true;
    try {
      if ((await s.run(withCtrl)) === false) return;
      if (!withCtrl) return onClose();
      onQuery("", 0);
      setMoved(null);
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      busy.current = false;
    }
  };
  const completion = items[selected]?.complete !== undefined ? items[selected] : items.find((i) => i.complete !== undefined);

  return (
    <div className="modal-container">
      <div className="modal-bg" onMouseDown={onClose} />
      <div className="prompt">
        <div className="prompt-input-container">
          <div className="task-add-field">
            <Coloured text={query} marks={marks ?? []} at={null} setAt={() => {}} field={field} />
            <input
              ref={setField}
              className="prompt-input"
              autoFocus
              dir="auto"
              autoComplete="off"
              value={query}
              placeholder={placeholder}
              aria-label={placeholder}
              onChange={(e) => {
                onQuery(e.target.value, e.target.selectionStart ?? e.target.value.length);
                setMoved(null);
              }}
              onSelect={(e) => onCursor?.(e.currentTarget.selectionStart ?? 0)}
              onKeyDown={(e) => {
                // A word that is still being put together, such as in Japanese.
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
                  e.preventDefault();
                  setMoved(Math.min(selected + 1, items.length - 1));
                } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
                  e.preventDefault();
                  setMoved(Math.max(selected - 1, 0));
                } else if (e.key === "Tab") {
                  e.preventDefault();
                  if (completion) void choose(completion, false);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  void choose(items[selected], e.ctrlKey || e.metaKey);
                } else if (e.key === "Escape") {
                  onClose();
                }
              }}
            />
          </div>
        </div>
        <div className="prompt-results" ref={list}>
          {items.length === 0 && <div className="suggestion-empty">No matches.</div>}
          {items.map((s, i) => (
            <div key={s.id}>
              {s.group && s.group !== items[i - 1]?.group && <div className="prompt-group">{s.group}</div>}
              <div
                className={`suggestion-item${i === selected ? " is-selected" : ""}`}
                onMouseMove={() => i !== selected && setMoved(i)}
                // The field keeps the focus, and with it the keyboard on the screen.
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => void choose(s, e.ctrlKey || e.metaKey)}
              >
                {s.icon && <span className="suggestion-icon">{s.icon}</span>}
                <div className="suggestion-content">
                  <div className="suggestion-title" dir="auto">
                    {s.title}
                  </div>
                  {s.note && <div className="suggestion-note">{s.note}</div>}
                </div>
                {s.keys && <kbd className="suggestion-hotkey">{s.keys}</kbd>}
              </div>
            </div>
          ))}
        </div>
        <div className="prompt-instructions">
          <span>
            <kbd>↑↓</kbd> to navigate
          </span>
          <span>
            <kbd>
              <CornerDownLeft size={10} />
            </kbd>{" "}
            to {items[selected]?.complete !== undefined ? "complete" : verb}
          </span>
          {completion && (
            <span>
              <kbd>tab</kbd> to complete
            </span>
          )}
          {ctrl && (
            <span>
              <kbd>ctrl ↵</kbd> {ctrl}
            </span>
          )}
          <span>
            <kbd>esc</kbd> to dismiss
          </span>
        </div>
      </div>
    </div>
  );
}
