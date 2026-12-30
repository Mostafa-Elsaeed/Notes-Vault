"use client";

// A new habit with everything to choose from, for whoever does not want to write it: its name, its days, its time and its area.

import { Check } from "@/components/ui/appIcons";
import { type FormEvent, useState } from "react";
import { Select } from "@/components/ui/Select";
import { firstWeekday } from "@/lib/days";
import { ROUTINES, routineOf } from "@/lib/tasks/habitPlaces";
import { habitLabel, lastWeeks, newHabit, repeatOn } from "@/lib/tasks/habits";
import { habitList, INBOX, listCalled, listName } from "@/lib/tasks/lists";
import { parseQuick } from "@/lib/tasks/quick";
import { isByClock } from "@/lib/tasks/repeat";
import { AGAIN, remindLabel } from "@/lib/tasks/suggest";
import { addAsNote } from "@/lib/tasks/vault";
import { RepeatSelect } from "./RepeatSelect";
import { withTag } from "./TaskAdd";
import { useWorkspace } from "./WorkspaceContext";

const ONCE = "once";
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
export const longDay = (day: Date) => day.toLocaleDateString(undefined, { weekday: "long" });
/** As a tag: "Health and fitness" is #Health-and-fitness. */
const asTag = (area: string) => area.trim().replace(/^#/, "").replace(/[^\p{L}\p{N}_/-]+/gu, "-").replace(/^-+|-+$/g, "");

export interface HabitStart {
  text?: string;
  time?: string;
  area?: string;
  list?: string;
}
interface HabitFormProps {
  /** From the place where it is made. */
  start: HabitStart;
  areas: string[];
  lists: string[];
  onClose: () => void;
}

export function HabitForm({ start, areas, lists, onClose }: HabitFormProps) {
  const ws = useWorkspace();
  const [text, setText] = useState(start.text ?? "");
  const [weekdays, setWeekdays] = useState(EVERY_DAY);
  /** Null for the days of the week. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [time, setTime] = useState(start.time ?? "");
  const [picked, setPicked] = useState(start.area ?? "");
  const [otherArea, setOtherArea] = useState("");
  const area = otherArea.trim() || picked;
  const [pickedList, setPickedList] = useState(start.list ?? habitList(INBOX));
  const [reminder, setReminder] = useState(ONCE);
  const [busy, setBusy] = useState(false);
  // Any week, from the first day of one.
  const week = lastWeeks(1, firstWeekday(navigator.language));
  /** What is written counts more than what is chosen. */
  const said = parseQuick(text);
  const repeat = said.repeat ?? chosen ?? repeatOn(weekdays);
  const list = said.list ? listCalled(said.list, lists, true) : pickedList;
  const byClock = !!repeat && isByClock(repeat);
  const planned = newHabit(text, repeat, time || null);
  const habit = planned && { ...planned, remind: planned.remind ?? (reminder === ONCE ? null : reminder) };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!habit || busy) return;
    setBusy(true);
    try {
      await addAsNote(ws, list, { ...habit, body: withTag(habit.body, asTag(area)) });
      onClose();
    } catch (error) {
      ws.notice((error as Error).message);
      setBusy(false);
    }
  };
  const choice = (name: string, isChosen: boolean, onClick: () => void) => (
    <button key={name} type="button" className="habit-choice" aria-pressed={isChosen} onClick={onClick}>
      {name}
    </button>
  );
  return (
    <form className="habit-form" aria-label="New habit" onSubmit={(e) => void save(e)} onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), onClose())}>
      <input type="text" dir="auto" autoFocus aria-label="Name" placeholder="What do you want to do? Such as Read 20 pages" enterKeyHint="done" value={text} onChange={(e) => setText(e.target.value)} />
      {!said.repeat && (
        <div className="habit-field" role="group" aria-label="How often">
          <span>How often</span>
          <RepeatSelect value={chosen} none="On days of the week" onChange={setChosen} />
          {!chosen && (
            <div className="habit-weekdays" role="group" aria-label="On these days">
              {week.map((date) => {
                const d = date.getDay();
                return (
                  <button key={d} type="button" aria-pressed={weekdays.includes(d)} aria-label={longDay(date)} title={longDay(date)} onClick={() => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d]))}>
                    {date.toLocaleDateString(undefined, { weekday: "narrow" })}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {!said.time && (
        <div className="habit-field" role="group" aria-label="When">
          <span>{byClock ? "Starting at" : "When"}</span>
          {!byClock && (
            <>
              {choice("Any time", !time, () => setTime(""))}
              {ROUTINES.map((r) => choice(r.name, routineOf(time || null, null) === r.id, () => setTime(r.time)))}
            </>
          )}
          <input type="time" aria-label="Time" title="It reminds you at this time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
      )}
      {said.remind === null && (
        <div className="habit-field" role="group" aria-label="Reminder">
          <span>Reminder</span>
          <Select
            aria-label="Reminder"
            value={reminder}
            options={[{ value: ONCE, label: time || said.time ? "At its time" : "None" }, ...AGAIN.map((length) => ({ value: `every ${length}`, label: remindLabel(`every ${length}`, true) }))]}
            onChange={setReminder}
          />
        </div>
      )}
      <div className="habit-field" role="group" aria-label="Area">
        <span>Area</span>
        {areas.map((a) => choice(a, a === area, () => (setPicked(a === area ? "" : a), setOtherArea(""))))}
        <input type="text" dir="auto" aria-label="Another area" placeholder={areas.length ? "Another one" : "Such as Health"} value={otherArea} onChange={(e) => setOtherArea(e.target.value)} />
      </div>
      {lists.length > 1 && !said.list && (
        <div className="habit-field" role="group" aria-label="List">
          <span>List</span>
          {lists.map((l) => choice(listName(l), l === list, () => setPickedList(l)))}
        </div>
      )}
      <footer>
        <span aria-live="polite">{habit ? `${habitLabel(habit.repeat)}${habit.time ? `, ${habit.time}` : ""}` : repeat ? "" : "Choose a day."}</span>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="mod-cta" disabled={!habit || busy}>
          <Check size={16} /> Save habit
        </button>
      </footer>
    </form>
  );
}
