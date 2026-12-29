"use client";

// The focus timer: a small panel over the page, so that it stays there whatever is open.

import { BellOff, BellRing, Check, Coffee, Pause, Play, RotateCcw, SkipForward, Timer as TimerIcon, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@/components/ui/Select";
import { allowChime, chime } from "@/lib/focus/chime";
import { askForFocus, changeFocus, closeFocusQuestion, focusNow, followFocus, inTurn, readLengths, saveLengths, tick, useClock, useFocus, useFocusQuestion } from "@/lib/focus/store";
import { clockOf, type FocusTask, leftOf, longer, pause, resume, startTimer, stop, type Timer } from "@/lib/focus/timer";
import { findTask, focusTaskOf, writeWork } from "@/lib/focus/work";
import { backAgain } from "@/lib/tasks/finish";
import { writeSpent } from "@/lib/tasks/spent";
import { allTasks, byDay, idOf, isWhole, type TaskItem } from "@/lib/tasks/vault";
import { stem } from "@/lib/vault/paths";
import { useTasksFolder, useVaultSnapshot } from "./hooks";
import { openTask } from "./TaskDialogs";
import { useTemplateFolder } from "./TemplateDialogs";
import { useWorkspace, type Workspace } from "./WorkspaceContext";

const LENGTHS = [15, 25, 45, 60];
const RESTS = [0, 5, 10, 15];
const LONGEST = 600;
const MORE = 5;
const MOST_CHOICES = 100;
const TRY_AGAIN_MS = 30_000;

const setTimer = (change: (timer: Timer, now: number) => Timer | null) => changeFocus((f) => (f.timer ? { ...f, timer: change(f.timer, Date.now()) } : f));
/** What was worked counts, also when another task is next. */
const end = (isDone = false) => changeFocus((f) => stop(f, Date.now(), isDone));
function begin(vaultId: string, task: FocusTask, minutes: number, rest: number) {
  allowChime();
  end();
  changeFocus((f) => ({ ...f, timer: startTimer(vaultId, task, minutes, rest, Date.now()) }));
}
const again = ({ vaultId, task, minutes, rest }: Timer) => begin(vaultId, task, minutes, rest);
function toggle(timer: Timer) {
  allowChime();
  setTimer(timer.left === null ? pause : resume);
}

/** For the keyboard. With the note of a task open, it is about that one. */
export function startOrPause(ws: Workspace) {
  const { timer } = focusNow();
  if (timer?.phase === "focus") return toggle(timer);
  if (timer?.phase === "break") return again(timer);
  askForFocus(allTasks(ws.vault).find((i) => isWhole(i) && i.path === ws.activeLeaf.path && !i.done) ?? null);
}

export function FocusTimer() {
  const { vaults } = useWorkspace();
  const { timer } = useFocus();
  const question = useFocusQuestion();
  useEffect(followFocus, []);
  const isRunning = !!timer && timer.phase !== "over" && timer.left === null;
  useEffect(() => {
    if (!isRunning) return;
    const look = () => void tick().then((hasEnded) => hasEnded && readLengths().sound && chime());
    look();
    const every = setInterval(look, 1000);
    // A page in the background is slower, or stands still.
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", look);
    };
  }, [isRunning]);
  return (
    <>
      <WorkKeeper />
      {question ? <FocusQuestion key={question.item ? idOf(question.item.path, question.item.index) : ""} item={question.item} /> : timer && vaults.some((v) => v.id === timer.vaultId) && <FocusPanel timer={timer} />}
    </>
  );
}

/** Brings the time that was worked into the notes, and follows the task when its note gets another name. */
function WorkKeeper() {
  const ws = useWorkspace();
  const { vault } = ws;
  const { worked } = useFocus();
  useVaultSnapshot(vault);
  useTasksFolder(vault);
  const templates = useTemplateFolder(vault);
  const latest = useRef({ ws, templates });
  useEffect(() => {
    latest.current = { ws, templates };
  });
  const isBusy = useRef(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const ref = vault.on("rename", (entry: { path: string } | undefined, from: string) => {
      const to = entry?.path;
      if (!to) return;
      const follow = <T extends { vaultId: string; task: FocusTask }>(of: T): T =>
        of.vaultId === vault.id && of.task.path === from ? { ...of, task: { ...of.task, path: to, title: isWhole(of.task) ? stem(to) : of.task.title } } : of;
      const { timer, worked: waiting } = focusNow();
      if ([timer, ...waiting].some((w) => w?.task.path === from)) changeFocus((f) => ({ timer: f.timer && follow(f.timer), worked: f.worked.map(follow) }));
    });
    return () => vault.offref(ref);
  }, [vault]);

  const isWaiting = vault.loaded && worked.some((w) => w.vaultId === vault.id);
  useEffect(() => {
    if (!isWaiting || isBusy.current) return;
    isBusy.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { notice } = latest.current.ws;
    const write = async () => {
      for (;;) {
        const { ws: where, templates: hidden } = latest.current;
        const next = changeFocus((f) => f).after.worked.find((w) => w.vaultId === vault.id);
        if (!next) return;
        const item = findTask(allTasks(vault, hidden), next.task);
        if (item) await writeWork(where, item, next);
        // Only now: what could not be written waits for the next try.
        const id = JSON.stringify(next);
        changeFocus((f) => {
          const at = f.worked.findIndex((w) => JSON.stringify(w) === id);
          return { ...f, worked: f.worked.filter((_, i) => i !== at) };
        });
        const time = next.minutes ? `${writeSpent(next.minutes)} of work` : "";
        if (!item) notice(`"${next.task.title}" is not there any more.${time && ` ${time} could not be added.`}`);
        else notice([time && `${time} added to "${item.title}".`, next.isDone && !item.done && (backAgain(item, "done") ?? "Done.")].filter(Boolean).join(" "));
      }
    };
    inTurn(write)
      .catch((error: Error) => {
        notice(`The time could not be added yet: ${error.message}`);
        timer = setTimeout(() => setTries((n) => n + 1), TRY_AGAIN_MS);
      })
      .finally(() => (isBusy.current = false));
    return () => clearTimeout(timer);
  }, [isWaiting, vault, tries]);
  return null;
}

const PHASES = { focus: "Focus", break: "Break", over: "Time is up" };

function FocusPanel({ timer }: { timer: Timer }) {
  const ws = useWorkspace();
  const now = useClock();
  const { task, phase, rest, minutes } = timer;
  const isPaused = timer.left !== null;
  const left = leftOf(timer, now);
  const whole = (phase === "break" ? rest : minutes) * 60_000;
  const isHere = timer.vaultId === ws.vault.id;
  return (
    <section className={`focus-panel is-${phase === "over" ? "ended" : phase}${isPaused ? " is-paused" : ""}`} aria-label="Focus timer">
      <div className="focus-ring" style={{ "--part": phase === "over" ? 1 : 1 - left / whole } as React.CSSProperties}>
        {phase === "over" ? <Check size={20} /> : phase === "break" ? <Coffee size={18} /> : <TimerIcon size={18} />}
      </div>
      <div className="focus-text">
        {phase !== "over" && (
          <b role="timer" aria-label="Time left">
            {clockOf(left)}
          </b>
        )}
        <span role="status">{isPaused ? "Paused" : phase === "over" && rest ? "The break is over" : PHASES[phase]}</span>
        <button className="focus-task" dir="auto" title={isHere ? `Open ${task.path}` : "In another vault"} disabled={!isHere} onClick={() => openTask(ws, task)}>
          {task.title}
        </button>
      </div>
      {phase === "focus" ? (
        <>
          <button className="clickable-icon" aria-label={isPaused ? "Go on" : "Pause"} title={isPaused ? "Go on" : "Pause"} onClick={() => toggle(timer)}>
            {isPaused ? <Play size={18} /> : <Pause size={18} />}
          </button>
          <button className="clickable-icon focus-more" aria-label={`${MORE} minutes more`} title={`${MORE} minutes more`} onClick={() => setTimer((t) => longer(t, MORE))}>
            +{MORE}
          </button>
        </>
      ) : (
        <button className="clickable-icon" aria-label={phase === "break" ? "End the break and go on" : "Again"} title={phase === "break" ? "End the break and go on" : `${minutes} minutes again`} onClick={() => again(timer)}>
          {phase === "break" ? <SkipForward size={18} /> : <RotateCcw size={18} />}
        </button>
      )}
      <button className="clickable-icon" aria-label="The task is done" title="The task is done" onClick={() => end(true)}>
        <Check size={18} />
      </button>
      <button className="clickable-icon" aria-label="Stop" title={phase === "focus" ? "Stop. The time until now is added to the task." : "Close"} onClick={() => end()}>
        <X size={18} />
      </button>
    </section>
  );
}

function FocusQuestion({ item }: { item: TaskItem | null }) {
  const { vault } = useWorkspace();
  const snapshot = useVaultSnapshot(vault);
  const templates = useTemplateFolder(vault);
  const folder = useTasksFolder(vault);
  const [{ minutes, rest, sound }, setLengths] = useState(readLengths);
  const open = useMemo(
    () =>
      allTasks(vault, templates)
        .filter((i) => !i.done)
        .sort(byDay)
        .slice(0, MOST_CHOICES),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
    [vault, templates, folder, snapshot],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const task = item ?? open.find((i) => idOf(i.path, i.index) === chosen) ?? open[0];
  const isRight = Number.isInteger(minutes) && minutes >= 1 && minutes <= LONGEST;
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (!task || !isRight) return;
    saveLengths({ minutes, rest, sound });
    begin(vault.id, focusTaskOf(task), minutes, rest);
    closeFocusQuestion();
  };
  const choice = (name: string, values: number[], value: number, set: (n: number) => void, label = (n: number) => String(n)) => (
    <div className="focus-choice" role="group" aria-label={name}>
      <span>{name}</span>
      {values.map((n) => (
        <button key={n} type="button" aria-pressed={n === value} onClick={() => set(n)}>
          {label(n)}
        </button>
      ))}
    </div>
  );
  return (
    <form className="focus-panel is-question" aria-label="Focus timer" onSubmit={start} onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && closeFocusQuestion()}>
      <header>
        <TimerIcon size={18} />
        <h2>Focus</h2>
        <button type="button" className="clickable-icon" aria-pressed={sound} aria-label="Sound at the end" title={sound ? "Sound at the end" : "No sound"} onClick={() => setLengths((l) => ({ ...l, sound: !l.sound }))}>
          {sound ? <BellRing size={18} /> : <BellOff size={18} />}
        </button>
        <button type="button" className="clickable-icon" aria-label="Close" title="Close (Escape)" onClick={closeFocusQuestion}>
          <X size={18} />
        </button>
      </header>
      {!task ? (
        <p>There is no open task yet. Add one first.</p>
      ) : (
        <>
          {item ? (
            <p dir="auto">{item.title}</p>
          ) : (
            <Select aria-label="Task" value={idOf(task.path, task.index)} options={open.map((i) => ({ value: idOf(i.path, i.index), label: i.title, note: i.list ?? stem(i.path) }))} onChange={setChosen} />
          )}
          {choice("Minutes", LENGTHS, minutes, (n) => setLengths((l) => ({ ...l, minutes: n })))}
          <label className="focus-choice">
            <span>Or</span>
            <input type="number" aria-label="Minutes to work" inputMode="numeric" min={1} max={LONGEST} value={minutes || ""} onChange={(e) => setLengths((l) => ({ ...l, minutes: Number(e.target.value) }))} />
          </label>
          {choice("Break", RESTS, rest, (n) => setLengths((l) => ({ ...l, rest: n })), (n) => (n ? String(n) : "None"))}
          <button type="submit" className="mod-cta" autoFocus disabled={!isRight}>
            <Play size={16} /> Start
          </button>
        </>
      )}
    </form>
  );
}
