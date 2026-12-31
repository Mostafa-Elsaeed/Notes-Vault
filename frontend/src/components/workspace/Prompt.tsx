"use client";

import { Calculator, CalendarDays, CirclePlus, CornerDownLeft, FilePlus, FileText, Flame, Keyboard, Search, Sparkles, Terminal, Undo2 } from "@/components/ui/appIcons";
import { useState } from "react";
import { useFeatures, isOn } from "@/lib/features";
import { type Doing, fuzzyScore, hasSymbol, isFinished, layoutToSave, matchesWords, readPrompt, sumOf, wordsOf } from "@/lib/prompt";
import { keyOf, knownOf } from "@/lib/promptOwn";
import { useSettings } from "@/lib/settings";
import { answerTo } from "@/lib/answers";
import { copyText } from "@/lib/shares";
import { tagsOf } from "@/lib/tasks/format";
import { INBOX, listName } from "@/lib/tasks/lists";
import { type Quick } from "@/lib/tasks/quick";
import { suggest, symbolAt } from "@/lib/tasks/suggest";
import { ensurePeriodNote } from "@/lib/templates";
import { editNote } from "@/lib/vault/edit";
import { isHidden, stem, validateName } from "@/lib/vault/paths";
import { append } from "@/lib/voice/notes";
import { PromptBox, type PromptProps, type Step, type Suggestion } from "./PromptBox";
import { nameOf, usePromptFiles } from "./promptFiles";
import { usePromptCommands } from "./promptCommands";
import { usePromptLayouts } from "./promptLayouts";
import { usePromptOwn } from "./promptOwn";
import { usePromptTasks } from "./promptTasks";
import { ICONS, TaskChips } from "./TaskChips";
import { useAgent } from "./useAgent";
import { type AddKind, habitKind, useQuickAdd } from "./useQuickAdd";
import { useKeyHint } from "./useShortcuts";
import { useUndo } from "./useUndo";
import { type Command, useWorkspace } from "./WorkspaceContext";

/** How many files the command prompt offers, below the commands. */
const FILES = 6;
/** How many of what was chosen for the same text are at the top. */
const LEARNED = 3;
/** How many of what was used last are in the empty prompt, and how many it has at least. */
const LAST = 7;
const AT_LEAST = 5;
/** To begin with, as long as little was used. */
const FIRST_COMMANDS = ["tasks:add", "file-explorer:new-file", "calendar:today", "switcher:open", "app:open-settings"];

/** One thing is in the list only once, where it is first. */
const once = (items: Suggestion[]) => items.filter((s, i) => items.findIndex((other) => other.id === s.id) === i);

export function Prompt({ kind, onClose }: PromptProps & { kind: "switcher" | "commands" }) {
  return kind === "switcher" ? <Switcher onClose={onClose} /> : <Commands onClose={onClose} />;
}

/** Quick switcher (Alt+O). */
function Switcher({ onClose }: PromptProps) {
  const ws = useWorkspace();
  const { showHidden } = useSettings();
  const [query, setQuery] = useState("");
  const files = usePromptFiles();
  const own = usePromptOwn((key) => {
    const known = knownOf(key);
    const isHere = known?.kind === "page" || (known?.kind === "file" && known.vault === ws.vault.id);
    return isHere ? files.row(known.id) : null;
  });
  const { called, learned } = own.first(query);
  // Here they are only opened, as the rest of the list.
  const first = [...called, ...learned.slice(0, LEARNED)].map((s) => ({ ...s, icon: undefined, group: undefined, step: undefined }));
  const items: Suggestion[] = once([...first, ...files.find(query)]);
  const name = query.trim();
  if (name && !ws.vault.getFiles(showHidden).some((f) => stem(f.path).toLowerCase() === name.toLowerCase())) {
    items.push({ id: "__create", title: name, note: "Enter to create", run: (newLeaf) => void ws.openLink(name, "", newLeaf) });
  }
  return <PromptBox query={query} onQuery={setQuery} placeholder="Find or create a note..." items={items} verb="open" ctrl="to open in new tab" onChosen={(s) => own.use(s.own, query)} onClose={onClose} />;
}

const HABIT: AddKind = habitKind();

/** What to add or do with the text, below what is there already. */
function useMaking() {
  const ws = useWorkspace();
  const { vault, saves } = ws;
  const features = useFeatures();
  const tasks = useQuickAdd();
  const habits = useQuickAdd(HABIT);
  const agent = useAgent();
  const chat = ws.commands.find((c) => c.id === "ai:chat" && c.available?.());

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
      ...(chat && {
        ask: {
          id: "do ask",
          title: text,
          icon: <Sparkles size={18} />,
          group: agent.isOn ? "Ask the AI, or let it do this" : "Ask the AI",
          run: () => {
            chat.run();
            void agent.ask(text);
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
  const { showHidden } = useSettings();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  /** What is after a symbol is completed while it is typed, and not again once it has been. */
  const [typing, setTyping] = useState(false);
  /** What was chosen, with the text that was there before. */
  const [steps, setSteps] = useState<{ step: Step; before: string }[]>([]);
  const { tasks, habits, making } = useMaking();
  const files = usePromptFiles();
  const there = usePromptTasks();
  const layouts = usePromptLayouts();
  const stepFor = usePromptCommands(files);
  const undo = useUndo();
  const step = steps.at(-1)?.step;

  const available = ws.commands.filter((c) => !c.available || c.available());
  const isTile = (c: Command) => c.id.startsWith("tiles:");
  const commandRow = (c: Command): Suggestion => {
    const stays = !!c.repeats || (isTile(c) && !["tiles:new", "tiles:help"].includes(c.id));
    const run = () => c.run();
    const step: Step = {
      title: c.name,
      placeholder: "Choose what to do",
      items: () => ({
        named: [
          { id: "do", title: "Do it", icon: <CornerDownLeft size={16} />, run },
          ...(stays ? [{ id: "stay", title: "Do it and stay here", icon: <CornerDownLeft size={16} />, press: "Mod+Enter", isChange: true, run }] : []),
          ...(isOn("shortcuts", features) ? [{ id: "keys", title: "Choose the keys for it", icon: <Keyboard size={16} />, run: () => ws.openSettings("shortcuts") }] : []),
        ],
      }),
    };
    return { id: c.id, own: keyOf({ kind: "command", id: c.id }), title: c.name, icon: <Terminal size={16} />, keys: label(c.id), group: "Commands", stays, run, step, into: stepFor(c.id) };
  };
  const own = usePromptOwn((key) => {
    const known = knownOf(key);
    if (!known || ("vault" in known && known.vault !== ws.vault.id)) return null;
    if (known.kind === "command") {
      const command = available.find((c) => c.id === known.id);
      return command ? commandRow(command) : null;
    }
    if (known.kind === "layout") return layouts.row(known.id);
    return known.kind === "tasks" || known.kind === "habits" ? there.place(known.kind === "habits", known.id) : files.row(known.id);
  });
  const ownCommand = (c: Command) => own.withOwn(commandRow(c));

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
    const commands = available
      .flatMap((c) => {
        const score = fuzzyScore(query, c.name);
        const fits = matchesWords(query, `${c.name} ${wordsOf(c.id)}`);
        const item = ownCommand(c);
        // What is used often is a little nearer.
        const near = (score ?? 0) - Math.min(40, 10 * own.weight(item.own!));
        return score === null && !fits ? [] : [{ score: near, fits: fits || (score ?? 0) < 0, isNear: isTile(c) && !!ws.layout.tiles, item }];
      })
      // With several tiles, "swap right" is about them, and not about the sidebars.
      .sort((a, b) => Number(b.fits) - Number(a.fits) || (query.trim() ? Number(b.isNear) - Number(a.isNear) : 0) || a.score - b.score);
    const open: Suggestion[] = files.active ? [{ id: "this", title: nameOf(files.active), note: "Move, rename, delete…", icon: <FileText size={16} />, group: "This file", preview: files.active, step: files.stepOf(files.active) }].map((s) => own.withOwn({ ...s, own: files.row(files.active!)?.own })) : [];
    if (!query.trim()) {
      if (!own.isOn) return [...open, ...commands.map((c) => c.item)];
      const favourites = own.favourites().map((s) => ({ ...s, group: "Favourites" }));
      const last = own.last().filter((s) => s.id !== files.active && (showHidden || !isHidden(s.id)) && !favourites.some((f) => f.id === s.id));
      const more = FIRST_COMMANDS.flatMap((id) => available.find((c) => c.id === id) ?? []).map((c) => ({ ...ownCommand(c), group: "To begin with" }));
      const known = once([...favourites, ...last.slice(0, LAST).map((s) => ({ ...s, group: "Used last" })), ...more]);
      const shown = known.slice(0, Math.max(AT_LEAST, favourites.length + Math.min(LAST, last.length)));
      const all: Step = { title: "All commands", placeholder: "Which command?", items: () => ({ named: available.map(ownCommand) }) };
      return [
        ...shown.slice(0, favourites.length),
        ...open,
        ...shown.slice(favourites.length),
        { id: "all commands", title: "All commands", note: `${available.length} of them`, icon: <Terminal size={16} />, group: "Everything", step: all },
      ];
    }
    if (tiles) return [...(tiles.row ? [tiles.row] : []), ...completions];

    const good = commands.filter((c) => c.fits).map((c) => c.item);
    if (doing === "done") return [...there.toTick(rest), ...good];
    if (doing === "delete") return [...there.toDelete(rest), ...files.toDelete(rest).filter((f) => !there.paths.has(f.id)), ...good];
    if (files.active && doing === "rename") return [...files.renamed(files.active, rest), ...good];
    if (files.active && doing === "move") return [...good, ...files.folders(files.active, rest)];

    const made = making(rest, doing);
    const chosen = doing && made[doing] ? [made[doing]] : [];
    const more = (["task", "habit", "note", "today", "search", "ask"] as const).flatMap((d) => (made[d] && d !== doing ? [made[d]] : []));
    const isAdd = (s: Suggestion) => s.id === "do task" || s.id === "do habit";
    // A symbol, or the start of one, is never in a command.
    if (symbols || typed) return [...(chosen.length ? chosen : more.filter(isAdd)), ...completions, ...(typed ? [] : more.filter((a) => !isAdd(a)))];

    const others = commands.filter((c) => !c.fits).map((c) => c.item);
    const sum = sumOf(query);
    const answer = sum === null ? answerTo(query) : { text: sum, note: "" };
    const result: Suggestion[] = !answer ? [] : [{ id: "do sum", title: answer.text, note: [answer.note, "Enter copies it"].filter(Boolean).join(". "), icon: <Calculator size={18} />, group: "Result", run: () => copyText(answer.text).then(() => ws.notice(`Copied ${answer.text}.`)) }];
    const last = undo.last();
    const back: Suggestion[] = last && matchesWords(query, "undo take back") ? [{ id: "undo", title: "Undo", note: last.label, icon: <Undo2 size={18} />, group: "Result", run: last.run }] : [];
    const toSave = layoutToSave(query);
    const arranged = layouts.rows().filter((l) => matchesWords(query, `${l.title} layout`)).map(own.withOwn);
    const found = doing ? [] : there.find(text);
    const named = files
      .find(query)
      .filter((f) => f.score < 0 && !(found.length && there.paths.has(f.id)))
      .slice(0, FILES)
      .map((f): Suggestion => own.withOwn({ ...f, icon: <FileText size={16} />, group: "Open", step: files.stepOf(f.id) }));
    // A list or a routine has a file, too. Its page is what is meant.
    const { called, learned } = doing ? { called: [], learned: [] } : own.first(query);
    const before = learned.filter((s) => !there.paths.has(s.id)).slice(0, LEARNED);
    return once([
      ...called.map((s) => ({ ...s, group: "Short name" })),
      ...result,
      ...back,
      ...(toSave ? layouts.saving(toSave) : []),
      ...files.shape(query),
      ...files.room(query),
      ...before.map((s) => ({ ...s, group: "Chosen before" })),
      ...arranged,
      ...good,
      ...layouts.command().filter((s) => matchesWords(query, s.title)),
      ...chosen,
      ...(doing ? [] : there.places(text).map(own.withOwn)),
      ...named,
      ...found,
      ...(doing ? [] : more),
      ...others,
    ]);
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
      onOlder={() => {
        const at = own.typed.indexOf(query);
        const older = query && at < 0 ? undefined : own.typed[at + 1];
        if (older === undefined || step) return false;
        write(older);
        return true;
      }}
      actionsOf={(s) => s.step?.items("", adding.read("")).named ?? []}
      onChosen={(s) => {
        own.remember(steps[0]?.before ?? query);
        if (s.own) return own.use(s.own, query);
        const at = steps.findLast((one) => one.step.own);
        own.use(at?.step.own, at?.before ?? "");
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
