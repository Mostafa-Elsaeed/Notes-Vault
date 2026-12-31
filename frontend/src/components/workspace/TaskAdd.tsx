"use client";

// The field for a new task or habit. A symbol brings suggestions, and what was understood is coloured in the text. On the pages,
// the buttons below write the symbols, and a line shows all of it as one expression.

import { CornerDownLeft, Info, Plus } from "@/components/ui/appIcons";
import { type ClipboardEvent, type FocusEvent, useId, useRef, useState } from "react";
import { Popup } from "@/components/ui/Popup";
import { showTime } from "@/lib/clock";
import { dayLabel } from "@/lib/days";
import { useOwnPart } from "@/lib/features";
import { copyText } from "@/lib/shares";
import { type Preset, PRIORITIES } from "@/lib/tasks/board";
import { expressionOf } from "@/lib/tasks/expression";
import { tagsOf } from "@/lib/tasks/format";
import { habitLabel } from "@/lib/tasks/habits";
import { INBOX, listName } from "@/lib/tasks/lists";
import { isInText, readPlain } from "@/lib/tasks/plain";
import { type Quick, taskLines } from "@/lib/tasks/quick";
import { lookOfStatus } from "@/lib/tasks/statuses";
import { notUnderstood, sentenceOf } from "@/lib/tasks/sentence";
import { remindLabel } from "@/lib/tasks/suggest";
import type { Mark } from "@/lib/tasks/typedText";
import { AddPicker } from "./AddPicker";
import { type PillKind, SYMBOL_OF, TASK_PILLS } from "./addPills";
import { Coloured } from "./Coloured";
import { Chip, ICONS, TaskChips } from "./TaskChips";
import { useAddText } from "./useAddText";
import { type AddKind, useQuickAdd } from "./useQuickAdd";
import { useWorkspace } from "./WorkspaceContext";

interface TaskAddProps {
  as?: AddKind;
  /** What it gets when nothing else is written. */
  preset?: Preset;
  /** What is in the field at first. */
  start?: string;
  autoFocus?: boolean;
  onAdded?: () => void;
  /** For a small field that is only there while it is used: it was left empty, or with Escape. */
  onLeave?: () => void;
}

export function TaskAdd({ as, preset = {}, start = "", autoFocus, onAdded, onLeave }: TaskAddProps) {
  const ws = useWorkspace();
  const { lists, names, tags, statuses, read, resolve, problemOf, save } = useQuickAdd(as, preset);
  const name = as?.name ?? "task";
  const hasSymbols = useOwnPart(as?.ofHabits ? "habitSymbols" : "taskSymbols");
  const pills = as?.pills ?? TASK_PILLS;
  const id = useId();
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const [at, setAt] = useState<HTMLElement | null>(null);
  /** The button whose choices are shown. */
  const [open, setOpen] = useState<PillKind | null>(null);
  /** One after the other. The field is free for the next task at once. */
  const saving = useRef<Promise<void>>(Promise.resolve());
  const form = useRef<HTMLFormElement>(null);
  const line = useAddText({ field, start, hasSymbols, read, names, tags, statuses });
  const { text, quick, typed, found } = line;
  const items = found.map(({ kind, title, note }) => ({ title, hint: note, icon: ICONS[kind] }));

  const { list, task } = resolve(quick);
  const status = task.status && task.status !== "todo" ? lookOfStatus(task.status, statuses) : null;
  const written = (kind: Mark["kind"]) => quick.marks.some((m) => m.kind === kind);
  /** The first day of a habit goes without saying. */
  const isDaySaid = !as || written("day");
  /** The list that is worth saying: a written one, or the one of the page. */
  const listHere = written("list") || preset.list || (as && listName(list) !== INBOX) ? list : null;
  const isNewList = !lists.includes(list);
  const tagsHere = tagsOf(quick.title || !preset.tag ? task.body : `#${preset.tag}`);

  const add = (all: Quick[]) => {
    const tasks = all.filter((q) => q.title).map(resolve);
    if (!tasks.length) return;
    const problem = problemOf(tasks);
    if (problem) return ws.notice(problem);
    const bringBack = line.clear();
    setOpen(null);
    saving.current = saving.current.then(async () => {
      try {
        await save(tasks);
        onAdded?.();
      } catch (error) {
        // To try again.
        bringBack();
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
    if (form.current && !isInside() && !field?.value && !quick.marks.length) onLeave();
  };
  /** Several lines are several tasks. */
  const paste = async (e: ClipboardEvent) => {
    const lines = taskLines(e.clipboardData.getData("text/plain"));
    if (lines.length < 2) return;
    e.preventDefault();
    const some = lines.slice(0, 5).map((l) => `"${l}"`).join(", ");
    if (await ws.askConfirm(`Add ${lines.length} ${name}s`, `Make a ${name} of each line: ${some}${lines.length > 5 ? ", …" : ""}?`, "Add")) add(lines.map((l) => (hasSymbols ? read(l) : readPlain(l, "", read))));
  };

  /** What a button says instead of its name. */
  const values: Record<PillKind, string | null> = {
    day: task.due && isDaySaid ? dayLabel(task.due) : null,
    time: task.time && showTime(task.time),
    remind: task.remind === null ? null : remindLabel(task.remind, !!task.time),
    repeat: task.repeat && habitLabel(task.repeat),
    priority: PRIORITIES.find((p) => task.priority && p.value === task.priority)?.label ?? null,
    list: listHere && `${listName(listHere)}${isNewList ? " (new)" : ""}`,
    tag: tagsHere.join(", ") || null,
  };
  const isTyping = !!typed && (found.length > 0 || !typed.query.includes(" "));
  // A small field only says it for what is more than words.
  const sentence = quick.title.trim() || quick.marks.length ? (
    (!onLeave || quick.marks.length > 0) && (
      <Sentence
        text={sentenceOf({ ...task, title: task.body, list: listHere, isNewList, status: status?.label, isHabit: !!as })}
        unread={!hasSymbols ? [] : notUnderstood(text, quick.marks, isTyping ? typed!.from : null)}
      />
    )
  ) : null;
  /** Whether its symbol does something in the text. */
  const canType = (kind: PillKind) => hasSymbols || isInText(kind);
  const titleOf = (kind: PillKind, name: string) => (canType(kind) ? `${name}: type ${SYMBOL_OF[kind]}` : name);
  const toggle = (kind: PillKind) => setOpen((now) => (now === kind ? null : kind));
  const chosen = pills.find((p) => p.kind === open);
  const put = (kind: PillKind) => (insert: string) => {
    line.put(kind, insert);
    if (kind !== "tag") setOpen(null);
  };

  return (
    <form
      ref={form}
      className={`task-add${onLeave ? " is-small" : ""}`}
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
        {!onLeave && (
          <span className="task-add-icon" aria-hidden="true">
            <Plus size={14} strokeWidth={2.6} />
          </span>
        )}
        <div className="task-add-field">
          <Coloured text={text} marks={line.marks} at={typed?.from ?? null} setAt={setAt} field={field} />
          <input
            ref={setField}
            autoFocus={autoFocus}
            dir="auto"
            aria-label={`New ${name}`}
            placeholder={onLeave ? `Add a ${name}` : (as?.question ?? "What needs to be done?")}
            enterKeyHint="done"
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={items.length > 0}
            aria-controls={items.length > 0 ? id : undefined}
            value={text}
            onChange={(e) => line.type(e.target.value, e.target.selectionStart ?? e.target.value.length)}
            onSelect={(e) => line.setCursor(e.currentTarget.selectionStart ?? 0)}
            onPaste={(e) => void paste(e)}
            onBlur={line.stopTyping}
          />
        </div>
        <button type="submit" className="mod-cta" disabled={!quick.title} aria-label={`Add ${name}`} title={`Add ${name} (Enter)`} onMouseDown={(e) => e.preventDefault()}>
          <CornerDownLeft size={onLeave ? 16 : 18} />
        </button>
      </div>
      {items.length > 0 && at && field && <Popup key={typed!.symbol} id={id} kind="suggest" at={field} near={at} first items={items} onPick={line.pick} onClose={line.stopTyping} />}
      {onLeave && sentence}
      {onLeave ? (
        <div className="task-add-marks">
          {status && <Chip className="is-set">{status.label}</Chip>}
          <TaskChips {...task} list={listHere} isNewList={isNewList} tags={tagsHere} written={written} onRemove={line.remove} />
          {pills.filter((p) => p.kind === "tag" || !written(p.kind)).map(({ kind, name }) => (
            // The field keeps the focus, and with it the keyboard on the screen.
            <button key={kind} type="button" className="task-add-symbol" title={titleOf(kind, name)} onMouseDown={(e) => e.preventDefault()} onClick={() => (canType(kind) ? line.putSymbol(kind) : toggle(kind))}>
              {ICONS[kind]} <span>{name}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          {hasSymbols && <ExpressionLine quick={text.trim() ? { ...quick, due: isDaySaid ? quick.due : null, repeat: task.repeat } : null} />}
          {sentence}
          <div className="task-add-pills">
            {pills.map(({ kind, name }) => (
              <button
                key={kind}
                type="button"
                className={`add-pill is-${kind}${kind === "priority" && task.priority ? ` is-${task.priority}` : ""}${values[kind] ? " is-set" : ""}`}
                aria-expanded={open === kind}
                aria-label={values[kind] ? `${name}: ${values[kind]}` : name}
                title={titleOf(kind, name)}
                onClick={() => toggle(kind)}
              >
                {canType(kind) ? <kbd aria-hidden="true">{SYMBOL_OF[kind]}</kbd> : ICONS[kind]}
                <span dir="auto">{values[kind] ?? name}</span>
              </button>
            ))}
            {status && <Chip className="is-set">{status.label}</Chip>}
          </div>
        </>
      )}
      {chosen && (
        <AddPicker key={chosen.kind} pill={chosen} quick={quick} repeat={task.repeat} names={names} tags={tags} onPut={put(chosen.kind)} onClear={written(chosen.kind) ? () => (line.remove(chosen.kind), setOpen(null)) : null} onClose={() => setOpen(null)} />
      )}
    </form>
  );
}

/** What it will be, in plain words. @param unread Symbols that say nothing, and stay in the name. */
function Sentence({ text, unread }: { text: string; unread: string[] }) {
  return (
    <div className="task-add-sentence" role="status">
      <Info size={15} aria-hidden="true" />
      <p dir="auto">
        {text}
        {unread.length > 0 && <em> Not understood, so it stays in the name: {unread.join(", ")}</em>}
      </p>
    </div>
  );
}

/** All that was understood, in symbols. @param quick Null while nothing is written. */
function ExpressionLine({ quick }: { quick: Quick | null }) {
  const ws = useWorkspace();
  const pieces = quick ? expressionOf(quick) : [];
  const copy = () => copyText(pieces.map((p) => p.text).join(" ")).then(() => ws.notice("Copied."), (error: Error) => ws.notice(error.message));
  return (
    <div className="task-add-expression">
      <b>Expr</b>
      <code dir="auto">
        {pieces.length ? pieces.map(({ kind, text }, i) => <span key={i} className={kind && `is-${kind}`}>{text}</span>) : "Click pills below to build your Quanta expression…"}
      </code>
      <button type="button" disabled={!pieces.length} onClick={() => void copy()}>
        Copy
      </button>
    </div>
  );
}
