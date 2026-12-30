"use client";

import { Calculator, CalendarDays, CirclePlus, FilePlus, FileText, Flame, Search, Terminal } from "@/components/ui/appIcons";
import { useState } from "react";
import { useFeatures, isOn } from "@/lib/features";
import { type Doing, fuzzyScore, hasSymbol, isFinished, matchesWords, readPrompt, sumOf, wordsOf } from "@/lib/prompt";
import { useSettings } from "@/lib/settings";
import { copyText } from "@/lib/shares";
import { tagsOf } from "@/lib/tasks/format";
import { INBOX, listName } from "@/lib/tasks/lists";
import { type Quick } from "@/lib/tasks/quick";
import { suggest, symbolAt } from "@/lib/tasks/suggest";
import { ensurePeriodNote } from "@/lib/templates";
import { editNote } from "@/lib/vault/edit";
import { stem, validateName } from "@/lib/vault/paths";
import { append } from "@/lib/voice/notes";
import { PromptBox, type PromptProps, type Step, type Suggestion } from "./PromptBox";
import { nameOf, usePromptFiles } from "./promptFiles";
import { usePromptTasks } from "./promptTasks";
import { ICONS, TaskChips } from "./TaskAdd";
import { type AddKind, habitKind, useQuickAdd } from "./useQuickAdd";
import { useKeyHint } from "./useShortcuts";
import { useWorkspace } from "./WorkspaceContext";

/** How many files the command prompt offers, below the commands. */
const FILES = 6;

export function Prompt({ kind, onClose }: PromptProps & { kind: "switcher" | "commands" }) {
  return kind === "switcher" ? <Switcher onClose={onClose} /> : <Commands onClose={onClose} />;
}

/** Quick switcher (Alt+O). */
function Switcher({ onClose }: PromptProps) {
  const ws = useWorkspace();
  const { showHidden } = useSettings();
  const [query, setQuery] = useState("");
  const items: Suggestion[] = usePromptFiles().find(query);
  const name = query.trim();
  if (name && !ws.vault.getFiles(showHidden).some((f) => stem(f.path).toLowerCase() === name.toLowerCase())) {
    items.push({ id: "__create", title: name, note: "Enter to create", run: (newLeaf) => void ws.openLink(name, "", newLeaf) });
  }
  return <PromptBox query={query} onQuery={setQuery} placeholder="Find or create a note..." items={items} verb="open" ctrl="to open in new tab" onClose={onClose} />;
}

const HABIT: AddKind = habitKind();

/** What to add or do with the text, below what is there already. */
function useMaking() {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const features = useFeatures();
  const tasks = useQuickAdd();
  const habits = useQuickAdd(HABIT);

  const add = (as: AddKind | undefined, q: Quick): Suggestion => {
    const by = as ? habits : tasks;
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

  const making = (rest: string, doing: Doing | null): Partial<Record<Doing, Suggestion>> => {
    const text = rest.trim();
    if (!text) return {};
    const quick = tasks.read(rest);
    const isHabit = doing === "habit" && isOn("habits", features);
    return {
      ...(isOn("tasks", features) && quick.title && !isHabit && { task: add(undefined, quick) }),
      ...(isOn("habits", features) && (isHabit || (doing === null && quick.repeat)) && { habit: add(HABIT, habits.read(rest)) }),
      note: {
        id: "do note",
        title: text,
        icon: <FilePlus size={18} />,
        group: "Create a note",
        run: async (newLeaf) => {
          const problem = text.split("/").map(validateName).find(Boolean);
          if (problem) return ws.notice(problem);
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
    };
  };
  return { tasks, habits, making };
}

/** Command palette (Alt+P). It also understands what is written, such as a task, and does it without another window. */
function Commands({ onClose }: PromptProps) {
  const ws = useWorkspace();
  const features = useFeatures();
  const { label } = useKeyHint();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  /** What is after a symbol is completed while it is typed, and not again once it has been. */
  const [typing, setTyping] = useState(false);
  /** What was chosen, with the text that was there before. */
  const [steps, setSteps] = useState<{ step: Step; before: string }[]>([]);
  const { tasks, habits, making } = useMaking();
  const files = usePromptFiles();
  const there = usePromptTasks();
  const step = steps.at(-1)?.step;

  const { doing, rest, from } = step ? { doing: null, rest: query, from: 0 } : readPrompt(query);
  const isHabit = step ? step.writes === "habit" : doing === "habit" && isOn("habits", features);
  const isTask = step ? step.writes === "task" : !isHabit && (doing === null || doing === "task") && isOn("tasks", features);
  const isWriting = isHabit || isTask;
  const adding = isHabit ? habits : tasks;
  const quick = adding.read(rest);
  const symbols = isWriting && hasSymbol(rest, quick.marks);

  const tiles = step ? null : files.named(query, cursor);
  const typed = !tiles && typing && isWriting && cursor >= from ? symbolAt(rest, cursor - from) : null;
  const completions: Suggestion[] = tiles
    ? typing
      ? tiles.completions
      : []
    : !typed
      ? []
      : suggest(typed, { quick, lists: adding.names, tags: adding.tags, statuses: adding.statuses })
          .filter((s) => s.insert !== rest.slice(typed.from, cursor - from))
          .map((s) => ({ id: `complete ${s.insert}`, title: s.title, note: s.note, icon: ICONS[s.kind], group: "Complete", complete: s.insert, run: () => {} }));

  const atRoot = (): Suggestion[] => {
    const text = rest.trim();
    const commands = ws.commands
      .filter((c) => !c.available || c.available())
      .flatMap((c) => {
        const score = fuzzyScore(query, c.name);
        const fits = matchesWords(query, `${c.name} ${wordsOf(c.id)}`);
        const isTile = c.id.startsWith("tiles:");
        const stays = !!c.repeats || (isTile && !["tiles:new", "tiles:help"].includes(c.id));
        const item: Suggestion = { id: c.id, title: c.name, icon: <Terminal size={16} />, keys: label(c.id), group: "Commands", stays, run: () => c.run() };
        return score === null && !fits ? [] : [{ score: score ?? 0, fits: fits || (score ?? 0) < 0, isNear: isTile && !!ws.layout.tiles, item }];
      })
      // With several tiles, "swap right" is about them, and not about the sidebars.
      .sort((a, b) => Number(b.fits) - Number(a.fits) || (query.trim() ? Number(b.isNear) - Number(a.isNear) : 0) || a.score - b.score);
    const open: Suggestion[] = files.active ? [{ id: "this", title: nameOf(files.active), note: "Move, rename, delete…", icon: <FileText size={16} />, group: "This file", step: files.stepOf(files.active) }] : [];
    if (!query.trim()) return [...open, ...commands.map((c) => c.item)];
    if (tiles) return [...(tiles.row ? [tiles.row] : []), ...completions];

    const good = commands.filter((c) => c.fits).map((c) => c.item);
    if (doing === "done") return [...there.toTick(rest), ...good];
    if (doing === "delete") return [...there.toDelete(rest), ...files.toDelete(rest).filter((f) => !there.paths.has(f.id)), ...good];
    if (files.active && doing === "rename") return [...files.renamed(files.active, rest), ...good];
    if (files.active && doing === "move") return [...good, ...files.folders(files.active, rest)];

    const made = making(rest, doing);
    const chosen = doing && made[doing] ? [made[doing]] : [];
    const more = (["task", "habit", "note", "today", "search"] as const).flatMap((d) => (made[d] && d !== doing ? [made[d]] : []));
    const isAdd = (s: Suggestion) => s.id === "do task" || s.id === "do habit";
    // A symbol, or the start of one, is never in a command.
    if (symbols || typed) return [...(chosen.length ? chosen : more.filter(isAdd)), ...completions, ...(typed ? [] : more.filter((a) => !isAdd(a)))];

    const others = commands.filter((c) => !c.fits).map((c) => c.item);
    const sum = sumOf(query);
    const result: Suggestion[] = sum === null ? [] : [{ id: "do sum", title: sum, note: "Enter copies it", icon: <Calculator size={18} />, group: "Result", run: () => copyText(sum).then(() => ws.notice(`Copied ${sum}.`)) }];
    const found = doing ? [] : there.find(text);
    const named = files
      .find(query)
      .filter((f) => f.score < 0 && !(found.length && there.paths.has(f.id)))
      .slice(0, FILES)
      .map((f): Suggestion => ({ ...f, icon: <FileText size={16} />, group: "Open", step: files.stepOf(f.id) }));
    // A list or a routine has a file, too. Its page is what is meant.
    return [...result, ...files.shape(query), ...good, ...chosen, ...(doing ? [] : there.places(text)), ...named, ...found, ...(doing ? [] : more), ...others];
  };
  const inStep = (at: Step): Suggestion[] => {
    const { first = [], named, last = [] } = at.items(query, quick);
    const fitting = named.filter((s) => !query.trim() || matchesWords(query, s.title));
    return typed ? [...first, ...completions] : [...first, ...fitting, ...last];
  };
  const items = step ? inStep(step) : atRoot();

  const isOpenEnd = completions.length > 0 && (tiles ? tiles.isOpenEnd : !!typed && !isFinished(typed, quick.marks, adding.names));
  const start = isOpenEnd ? items.indexOf(completions[0]) : 0;
  const completed = tiles?.at?.from ?? from + (typed?.from ?? 0);

  const write = (value: string, to = value.length, isTyping = false) => {
    setQuery(value);
    setCursor(to);
    setTyping(isTyping);
  };
  return (
    <PromptBox
      query={query}
      onQuery={(value, to) => write(value, to, true)}
      onCursor={setCursor}
      placeholder={step?.placeholder ?? "A command, a task, a note, tiles or a sum…"}
      items={items}
      start={start}
      marks={symbols || step?.writes || doing === "task" || isHabit ? quick.marks.map((m) => ({ ...m, from: m.from + from, to: m.to + from })) : []}
      onComplete={(insert) => {
        const before = `${query.slice(0, completed)}${tiles && completed > 0 && !/\s$/.test(query.slice(0, completed)) ? " " : ""}${insert} `;
        write(before + query.slice(cursor).trimStart(), before.length);
        return before.length;
      }}
      verb={items[start]?.isAdding ? "add" : "use"}
      within={step?.title}
      onStep={(next) => {
        setSteps([...steps, { step: next, before: query }]);
        write("");
      }}
      onBack={() => {
        if (!steps.length) return;
        write(steps.at(-1)!.before);
        setSteps(steps.slice(0, -1));
      }}
      onDone={(s) => {
        // What was chosen can be gone or have another name now.
        if (steps.length) write(steps[0].before);
        else if (s.isAdding) write("");
        setSteps([]);
      }}
      ctrl={items.some((i) => i.isAdding) ? "to add and write another" : items.some((i) => i.stays) ? "to stay here" : undefined}
      onClose={onClose}
    />
  );
}
