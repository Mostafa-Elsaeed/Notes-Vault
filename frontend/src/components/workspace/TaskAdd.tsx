"use client";

// The field for a new task. A symbol brings suggestions, and what was understood is coloured in the text and shown below it.

import { Bell, CalendarDays, CirclePlus, Clock, CircleDot, CornerDownLeft, Flag, List, Repeat, Tag, X } from "@/components/ui/appIcons";
import { type ClipboardEvent, type FocusEvent, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Popup } from "@/components/ui/Popup";
import { dayLabel } from "@/lib/days";
import { type Preset, PRIORITIES } from "@/lib/tasks/board";
import { type ExpressionKind, type Expressions, takeExpression, withExpressions } from "@/lib/tasks/expressions";
import { tagsOf } from "@/lib/tasks/format";
import { type Mark, parseQuick, type Quick, taskLines } from "@/lib/tasks/quick";
import { repeatLabel } from "@/lib/tasks/repeat";
import { remindLabel, suggest, type Suggestion, type Symbol, symbolAt } from "@/lib/tasks/suggest";
import { habitList, INBOX, isHabitList, listCalled, listName } from "@/lib/tasks/lists";
import { isOwnStatus } from "@/lib/tasks/lines";
import { lookOfStatus } from "@/lib/tasks/statuses";
import { addAsNote, listNames, type NewTask } from "@/lib/tasks/vault";
import { key, validateName } from "@/lib/vault/paths";
import { useTaskFolders, useVaultSnapshot } from "./hooks";
import { useStatuses } from "./useStatuses";
import { useWorkspace } from "./WorkspaceContext";

/** The lists of the tasks, or those of the habits. */
export function useLists(ofHabits = false) {
  const { vault } = useWorkspace();
  const snapshot = useVaultSnapshot(vault);
  const folders = useTaskFolders(vault);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the files of the vault
  return useMemo(() => listNames(vault, ofHabits), [vault, snapshot, folders, ofHabits]);
}

const ICONS: Record<Suggestion["kind"], ReactNode> = {
  day: <CalendarDays size={16} />,
  time: <Clock size={16} />,
  remind: <Bell size={16} />,
  repeat: <Repeat size={16} />,
  priority: <Flag size={16} />,
  status: <CircleDot size={16} />,
  list: <List size={16} />,
  tag: <Tag size={16} />,
};
/** For a finger, and to learn the symbols. */
const BUTTONS: { symbol: Symbol; name: string; kind: Mark["kind"]; only?: "day" | "time"; more?: string }[] = [
  { symbol: "@", name: "Day", kind: "day", only: "day" },
  { symbol: "@", name: "Time", kind: "time", only: "time" },
  { symbol: "^", name: "Reminder", kind: "remind" },
  { symbol: "@", name: "Repeat", kind: "repeat", more: "every " },
  { symbol: "!", name: "Priority", kind: "priority" },
  { symbol: "~", name: "List", kind: "list" },
  { symbol: "#", name: "Tag", kind: "tag" },
];

export const withTag = (title: string, tag?: string) => (!title || !tag || tagsOf(title).some((t) => key(t) === key(tag)) ? title : `${title} #${tag}`);

/** Something else than a task that is written the same way. */
export interface AddKind {
  /** What it is called: "habit". */
  name: string;
  example: string;
  /** The buttons that make sense for it, by their names, with what they are called there. */
  buttons: Record<string, string>;
  /** Written in a list of the habits, and not of the tasks. */
  ofHabits: boolean;
  read: (quick: Quick, lists: string[]) => { list: string; task: NewTask };
}

interface TaskAddProps {
  as?: AddKind;
  /** What it gets when nothing else is written. */
  preset?: Preset;
  autoFocus?: boolean;
  onAdded?: () => void;
  /** For a small field that is only there while it is used: it was left empty, or with Escape. */
  onLeave?: () => void;
}

export function TaskAdd({ as, preset = {}, autoFocus, onAdded, onLeave }: TaskAddProps) {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault);
  const lists = useLists(as?.ofHabits);
  // To be in no routine is not a routine to choose.
  const names = useMemo(() => lists.filter((l) => l !== habitList(INBOX)).map(listName), [lists]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const tags = useMemo(() => vault.getTags().map(([tag]) => tag.replace(/^#/, "")), [vault, snapshot]);
  const name = as?.name ?? "task";
  const id = useId();
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const [at, setAt] = useState<HTMLElement | null>(null);
  const [input, setInput] = useState("");
  /** Expressions that are shown in words below the text, and not in it. */
  const [taken, setTaken] = useState<Expressions>({});
  const [cursor, setCursor] = useState(0);
  /** The suggestions are only there while something is typed, and not when the field is entered again. */
  const [typing, setTyping] = useState(false);
  const [skipDate, setSkipDate] = useState(false);
  /** One after the other. The field is free for the next task at once. */
  const saving = useRef<Promise<void>>(Promise.resolve());
  const form = useRef<HTMLFormElement>(null);
  /** The button for a day or a time was used for the "@" at this place. */
  const [asked, setAsked] = useState<{ from: number; only?: "day" | "time" } | null>(null);
  /** Where the cursor has to be once the field has its new text. */
  const next = useRef<number | null>(null);

  const statuses = useStatuses();
  const own = useMemo(() => statuses.map((s) => s.value).filter(isOwnStatus), [statuses]);
  const quick = useMemo(() => parseQuick(withExpressions(input, taken), new Date(), { skipDate, lists: names, statuses: own }), [input, taken, skipDate, names, own]);
  const typed = useMemo(() => (typing ? symbolAt(input, cursor) : null), [typing, input, cursor]);
  const found = useMemo(() => (typed ? suggest(typed, { quick, lists: names, tags, statuses, only: asked?.from === typed.from ? asked.only : undefined }) : []), [typed, quick, names, tags, statuses, asked]);
  const items = useMemo(() => found.map(({ kind, title, note }) => ({ title, hint: note, icon: ICONS[kind] })), [found]);
  const close = useCallback(() => setTyping(false), []);

  /** What a task will be: written, or else from the place it is added at. */
  const resolve = (q: Quick) => as?.read(q, lists) ?? ({
    list: q.list ? listCalled(q.list, lists) : (preset.list ?? INBOX),
    task: { body: withTag(q.title, preset.tag), due: q.due ?? preset.day ?? null, time: q.time, remind: q.remind, repeat: q.repeat, priority: q.priority ?? preset.priority ?? null, finished: null, status: q.status ?? preset.status },
  });
  const { list, task } = resolve(quick);
  const status = task.status && task.status !== "todo" ? lookOfStatus(task.status, statuses) : null;

  useLayoutEffect(() => {
    if (next.current === null) return;
    field?.focus();
    field?.setSelectionRange(next.current, next.current);
    next.current = null;
  });
  const write = (text: string, to: number, isTyping: boolean) => {
    const found = takeExpression(text, to);
    if (found) setTaken((t) => ({ ...t, [found.kind]: found.written }));
    next.current = found?.cursor ?? to;
    setInput(found?.text ?? text);
    setCursor(next.current);
    setTyping(isTyping);
  };
  const drop = (...kinds: Mark["kind"][]) => setTaken((t) => Object.fromEntries(Object.entries(t).filter(([kind]) => !kinds.includes(kind as ExpressionKind))));
  /** It is written in the text again, to be changed. */
  const giveBack = (kind: ExpressionKind) => {
    const text = [input.trimEnd(), taken[kind]].filter(Boolean).join(" ");
    drop(kind);
    write(text, text.length, true);
  };
  const pick = (i: number) => {
    if (!typed) return;
    const before = input.slice(0, typed.from) + found[i].insert;
    write(`${before} ${input.slice(cursor).trimStart()}`, before.length + 1, false);
  };
  const putSymbol = (symbol: Symbol, only?: "day" | "time", more = "") => {
    const before = input.slice(0, cursor);
    const start = before + (before && !/\s$/.test(before) ? " " : "") + symbol + more;
    const after = input.slice(cursor);
    setAsked({ from: start.length - more.length - 1, only });
    write(start + (after && !/^\s/.test(after) ? " " : "") + after, start.length, true);
  };
  /** Takes the words of these kinds out of the text. */
  const remove = (...kinds: Mark["kind"][]) => {
    const marks = quick.marks.filter((m) => kinds.includes(m.kind));
    // A word that only looks like a day belongs to the text.
    if (kinds.includes("day") && !marks.some((m) => input[m.from] === "@")) return setSkipDate(true);
    drop(...kinds);
    const text = marks.filter((m) => m.from < input.length).reduceRight((t, m) => t.slice(0, m.from) + t.slice(m.to), input).replace(/\s+/g, " ");
    write(text, text.length, false);
  };

  const add = (all: Quick[]) => {
    const tasks = all.filter((q) => q.title).map(resolve);
    if (!tasks.length) return;
    const problem = tasks.flatMap((t) => listName(t.list).split("/")).map(validateName).find(Boolean);
    if (problem) return ws.notice(problem);
    const text = input;
    const were = taken;
    setInput("");
    setTaken({});
    setCursor(0);
    setSkipDate(false);
    saving.current = saving.current.then(async () => {
      try {
        for (const t of tasks) await addAsNote(ws, t.list, t.task);
        ws.notice(tasks.length > 1 ? `Added ${tasks.length} ${name}s.` : `Added to ${tasks[0].list === habitList(INBOX) ? "your habits" : listName(tasks[0].list)}${tasks[0].task.due && !as ? ` (${dayLabel(tasks[0].task.due)})` : ""}.`);
        onAdded?.();
      } catch (error) {
        // To try again, unless the next one is being written already.
        setInput((now) => now || text);
        setTaken((now) => (Object.keys(now).length ? now : were));
        ws.notice((error as Error).message);
      }
    });
  };
  /** A text that is not added yet keeps the field open, also one that comes back because it could not be saved. */
  const leave = async (e: FocusEvent) => {
    const isInside = () => !!form.current?.contains(document.activeElement);
    // When another window is used, the field keeps its focus.
    if (!onLeave || form.current?.contains(e.relatedTarget) || isInside()) return;
    await saving.current;
    // React has to show that text first.
    await new Promise((done) => setTimeout(done));
    if (form.current && !isInside() && !field?.value && !Object.keys(taken).length) onLeave();
  };
  /** Several lines are several tasks. */
  const paste = async (e: ClipboardEvent) => {
    const lines = taskLines(e.clipboardData.getData("text/plain"));
    if (lines.length < 2) return;
    e.preventDefault();
    const some = lines.slice(0, 5).map((l) => `"${l}"`).join(", ");
    if (await ws.askConfirm(`Add ${lines.length} ${name}s`, `Make a ${name} of each line: ${some}${lines.length > 5 ? ", …" : ""}?`, "Add")) add(lines.map((l) => parseQuick(l, new Date(), { lists: names, statuses: own })));
  };

  const written = (kind: Mark["kind"]) => quick.marks.some((m) => m.kind === kind);
  return (
    <form
      ref={form}
      className="task-add"
      onBlur={(e) => void leave(e)}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !onLeave) return;
        e.stopPropagation();
        onLeave();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        add([quick]);
      }}
    >
      <div className="task-add-row">
        {!onLeave && <CirclePlus className="task-add-icon" size={20} aria-hidden="true" />}
        <div className="task-add-field">
          <Coloured text={input} marks={quick.marks.filter((m) => m.from < input.length)} at={typed?.from ?? null} setAt={setAt} field={field} />
          <input
            ref={setField}
            autoFocus={autoFocus}
            dir="auto"
            aria-label={`New ${name}`}
            placeholder={onLeave ? `Add a ${name}` : `Add a ${name}, such as ${as?.example ?? "Call Omar @today 6pm"}`}
            enterKeyHint="done"
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={items.length > 0}
            aria-controls={items.length > 0 ? id : undefined}
            value={input}
            onChange={(e) => {
              const to = e.target.selectionStart ?? e.target.value.length;
              // Only when something is written: taking out what is there must not hide more.
              if (e.target.value.length > input.length && takeExpression(e.target.value, to)) return write(e.target.value, to, true);
              setInput(e.target.value);
              setCursor(to);
              setTyping(true);
              if (!e.target.value) setSkipDate(false);
            }}
            onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
            onPaste={(e) => void paste(e)}
            onBlur={close}
          />
        </div>
        <button type="submit" className="mod-cta" disabled={!quick.title} aria-label={`Add ${name}`} title={`Add ${name} (Enter)`} onMouseDown={(e) => e.preventDefault()}>
          <CornerDownLeft size={onLeave ? 16 : 18} />
        </button>
      </div>
      {items.length > 0 && at && field && <Popup key={typed!.symbol} id={id} kind="suggest" at={field} near={at} first items={items} onPick={pick} onClose={close} />}
      <div className="task-add-marks">
        {status && <Chip className="is-set">{status.label}</Chip>}
        <TaskChips
          {...task}
          // The first day of a habit goes without saying.
          due={as && task.remind === null ? null : task.due}
          list={written("list") || preset.list || (as && listName(list) !== INBOX) ? list : null}
          isNewList={!lists.includes(list)}
          tags={tagsOf(quick.title || !preset.tag ? task.body : `#${preset.tag}`)}
          written={written}
          onRemove={remove}
          taken={taken}
          onEdit={giveBack}
        />
        {BUTTONS.filter((b) => !as || b.name in as.buttons).filter((b) => b.kind === "tag" || !written(b.kind)).map(({ symbol, name, kind, only, more }) => (
          // The field keeps the focus, and with it the keyboard on the screen.
          <button key={name} type="button" className="task-add-symbol" title={`${name}: type ${symbol}${more ?? ""}`} onMouseDown={(e) => e.preventDefault()} onClick={() => putSymbol(symbol, only, more)}>
            {onLeave ? ICONS[kind] : <kbd aria-hidden="true">{symbol}</kbd>} <span>{as?.buttons[name] ?? name}</span>
          </button>
        ))}
      </div>
    </form>
  );
}

interface TaskChipsProps extends Pick<Quick, "due" | "time" | "remind" | "repeat" | "priority" | "list"> {
  isNewList?: boolean;
  tags: string[];
  /** What was written itself, and can be taken out. */
  written?: (kind: Mark["kind"]) => boolean;
  onRemove?: (...kinds: Mark["kind"][]) => void;
  /** What is only shown in words can be written again. */
  taken?: Expressions;
  onEdit?: (kind: ExpressionKind) => void;
}

/** What was understood of a task. */
export function TaskChips({ due, time, remind, repeat, priority, list, isNewList, tags, written, onRemove, taken, onEdit }: TaskChipsProps) {
  const inWords = (kind: ExpressionKind, words: string) =>
    taken?.[kind] ? (
      <button type="button" className="task-chip-edit" title={`Change ${taken[kind]}`} onClick={() => onEdit?.(kind)}>
        {words}
      </button>
    ) : (
      words
    );
  const cross = (label: string, title: string, ...kinds: Mark["kind"][]) => onRemove && written?.(kinds[0]) && <Cross label={label} title={title} onClick={() => onRemove(...kinds)} />;
  return (
    <>
      {due && (
        <Chip icon={<CalendarDays size={14} />} className="is-set">
          {dayLabel(due)}
          {cross("This is not a date", "Remove the date", "day", "time")}
        </Chip>
      )}
      {time && (
        <Chip icon={<Clock size={14} />} className="is-set">
          {time}
          {cross("Remove the time", "Remove the time", "time")}
        </Chip>
      )}
      {(due || taken?.remind) && remind !== null && (
        <Chip icon={<Bell size={14} />} className="is-set">
          {inWords("remind", remindLabel(remind, !!time))}
          {cross("Remove the reminder", "Remove the reminder", "remind")}
        </Chip>
      )}
      {repeat && (
        <Chip icon={<Repeat size={14} />} className="is-set">
          {inWords("repeat", repeatLabel(repeat))}
          {cross("Do not repeat", "Do not repeat", "repeat")}
        </Chip>
      )}
      {priority && (
        <Chip icon={<Flag size={14} />} className={`is-set is-${priority}`}>
          {PRIORITIES.find((p) => p.value === priority)!.label}
          {cross("Remove the priority", "Remove the priority", "priority")}
        </Chip>
      )}
      {list && (
        <Chip icon={<List size={14} />} className="is-set">
          {listName(list)}
          {isNewList && (isHabitList(list) ? " (new routine)" : " (new list)")}
          {cross("Remove the list", "Remove the list", "list")}
        </Chip>
      )}
      {tags.map((tag, i) => (
        <Chip key={i} icon={<Tag size={14} />} className="is-set">
          {tag}
        </Chip>
      ))}
    </>
  );
}

function Cross({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button type="button" className="clickable-icon" aria-label={label} title={title} onClick={onClick}>
      <X size={12} />
    </button>
  );
}

interface ColouredProps {
  text: string;
  marks: Mark[];
  /** Where the suggestions belong. */
  at: number | null;
  setAt: (el: HTMLElement | null) => void;
  field: HTMLInputElement | null;
}

/** The colours behind the text of the field, which cannot have any itself. */
function Coloured({ text, marks, at, setAt, field }: ColouredProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const follow = () => box.current && field && (box.current.scrollLeft = field.scrollLeft);
    follow();
    field?.addEventListener("scroll", follow);
    return () => field?.removeEventListener("scroll", follow);
  }, [field, text]);
  const parts: ReactNode[] = [];
  let from = 0;
  const upTo = (to: number) => {
    if (at !== null && at >= from && at < to) {
      parts.push(text.slice(from, at), <span key="at" ref={setAt} />);
      from = at;
    }
    parts.push(text.slice(from, to));
    from = to;
  };
  for (const m of marks) {
    upTo(m.from);
    // The symbol that is typed can be understood already, such as a "!".
    if (at === m.from) parts.push(<span key="at" ref={setAt} />);
    parts.push(
      <mark key={m.from} className={`is-${m.kind}`}>
        {text.slice(m.from, m.to)}
      </mark>,
    );
    from = m.to;
  }
  upTo(text.length);
  return (
    <div ref={box} className="task-add-colours" dir="auto" aria-hidden="true">
      {parts}
    </div>
  );
}

export function Chip({ icon, className = "", children }: { icon?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <span className={`task-chip ${className}`}>
      {icon}
      {children}
    </span>
  );
}
