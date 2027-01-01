"use client";

// Reminders of tasks: keeps the server's list up to date, opens the task from a notification, and the settings for this device.

import { Bell, X } from "@/components/ui/appIcons";
import { useEffect, useMemo, useRef, useState } from "react";
import { TimeField } from "@/components/ui/TimePicker";
import { appReminders, tellAppReminders } from "@/lib/androidApp";
import { api } from "@/lib/api";
import { isAllowed, useFeature } from "@/lib/features";
import { useFocus } from "@/lib/focus/store";
import { focusReminders } from "@/lib/focus/timer";
import { addressOf, takeWanted } from "@/lib/opened";
import { type PushState, sendTest, startPush, turnOff, turnOn, usePushState } from "@/lib/push";
import { timeOnDays } from "@/lib/prayers/habits";
import { earlyPrayers } from "@/lib/prayers/reminders";
import { changeChoices, readChoices, type ReminderChoices, type Sleep } from "@/lib/tasks/reminderChoices";
import { remindersOf } from "@/lib/tasks/reminders";
import { TASK_SETTINGS } from "@/lib/tasks/settings";
import type { TaskItem } from "@/lib/tasks/vault";
import { readSettings } from "@/lib/vault/edit";
import { useVaultSettings } from "./hooks";
import { OwnFeature, OwnSetting } from "./OwnFeature";
import { Setting, Toggle } from "./ui";
import { useTaskItems } from "./useTaskItems";
import { useWorkspace } from "./WorkspaceContext";

const WAIT_MS = 1500;
/** What comes back every few minutes is only in the list for a while: see reminders.ts. */
const AGAIN_MS = 10 * 60 * 1000;

function useChoices(): ReminderChoices {
  const { vault } = useWorkspace();
  const text = useVaultSettings(vault, TASK_SETTINGS);
  return useMemo(() => readChoices(text), [text]);
}

/** Works for the open vault. The server keeps the lists of the others as they were. */
export function ReminderKeeper() {
  const ws = useWorkspace();
  const { vault, email } = ws;
  const { all } = useTaskItems();
  const focusOn = useFeature("focus");
  const prayersOn = useFeature("prayers");
  const { timer: focus } = useFocus();
  const choices = useChoices();
  const sent = useRef<string | null>(null);
  const latest = useRef(ws);
  useEffect(() => {
    latest.current = ws;
  });

  useEffect(() => {
    if (!vault.loaded) return;
    const send = async () => {
      // At the start, what the vault has chosen may not be there yet.
      const chosen = readChoices(await readSettings(vault, TASK_SETTINGS));
      const now = new Date();
      const more = [...(focusOn ? focusReminders(focus, vault.id) : []), ...(prayersOn ? earlyPrayers(vault, all, now, chosen) : [])];
      const items = remindersOf(all, now, chosen, more, timeOnDays(vault));
      const text = JSON.stringify(items);
      if (text === sent.current) return;
      sent.current = text;
      api.reminders.set(vault.id, items).then(
        () => typeof appReminders() === "string" && appReminders() !== "old" && tellAppReminders("changed"),
        // Tried again with the next change.
        () => (sent.current = null),
      );
    };
    const timer = setTimeout(send, WAIT_MS);
    const again = setInterval(send, AGAIN_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(again);
    };
  }, [vault, all, focus, focusOn, prayersOn, choices]);

  useEffect(() => startPush(email), [email]);

  const isLoaded = vault.loaded;
  useEffect(() => {
    if (!isLoaded) return;
    const open = (path: string) => (vault.exists(path) ? latest.current.openFile(path) : latest.current.notice(`"${path}" is not there any more.`));
    const wanted = takeWanted();
    if (wanted) open(wanted);
    const show = async (vaultId?: string | null, path?: string | null) => {
      if (!vaultId || !path) return;
      if (vaultId === vault.id) return open(path);
      await latest.current.saves.flush();
      location.assign(addressOf(vaultId, path));
    };
    const fromWorker = ({ data }: MessageEvent) => data?.quanta === "open" && void show(data.vaultId, data.path);
    // The Android app gives the address, and loads it itself when nobody answers.
    const fromApp = (e: Event) => {
      e.preventDefault();
      const address = new URLSearchParams((e as CustomEvent<string>).detail);
      void show(address.get("vault"), address.get("note"));
    };
    navigator.serviceWorker?.addEventListener("message", fromWorker);
    window.addEventListener("quanta:open", fromApp);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", fromWorker);
      window.removeEventListener("quanta:open", fromApp);
    };
  }, [vault, isLoaded]);
  return null;
}

/** Runs what can fail, and says why it did. */
function useRun() {
  const ws = useWorkspace();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown> | void) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

const WHY: Partial<Record<PushState, string>> = {
  blocked: "This browser blocks notifications from Quanta. Allow them in its settings for this site, then reload the page.",
  insecure: "Browsers only show reminders of sites with an address that starts with https://.",
  install: "On an iPhone or iPad, add Quanta to the home screen first (Share, then Add to Home Screen), and open it from there.",
  oldApp: "This version of the app has no reminders yet. Install the new one.",
  none: "This browser cannot show reminders.",
};

export function ReminderSettings() {
  const { email, vault } = useWorkspace();
  const state = usePushState();
  const { busy, run } = useRun();
  const choices = useChoices();
  const tasksOn = useFeature("tasks");
  const habitsOn = useFeature("habits");
  const choose = (patch: Partial<ReminderChoices>) => void run(() => changeChoices(vault, patch));
  if (!state) return null;
  const why = WHY[state];
  return (
    <>
      {!isAllowed("reminders") && <h2>Reminders</h2>}
      {isAllowed("reminders") && (
        <OwnFeature id="reminders" title="Reminders" description="Notifications of tasks, habits and the focus timer. When off, none of your devices gets one.">
      <Setting name="Reminders on this device" description={why ?? "A notification at the time of a task, also when Quanta is closed. Each device has its own switch."}>
        {!why && <Toggle label="Reminders on this device" value={state === "on"} onChange={(on) => !busy && void run(() => (on ? turnOn(email) : turnOff()))} />}
      </Setting>
      {state === "on" && (
        <Setting name="Try it" description="Shows a notification on this device now.">
          <button disabled={busy} onClick={() => void run(sendTest)}>
            Send a test
          </button>
        </Setting>
      )}
      <h3>What reminds you</h3>
      <p className="setting-item-description">For this vault, on all your devices. It changes nothing for other people on this server.</p>
      {tasksOn && (
        <Setting name="Tasks" description="Notifications of tasks with a time or a reminder.">
          <Toggle label="Reminders of tasks" value={choices.tasks} onChange={(tasks) => choose({ tasks })} />
        </Setting>
      )}
      {habitsOn && (
        <Setting name="Habits" description="Notifications of habits. When off, you can still tick them.">
          <Toggle label="Reminders of habits" value={choices.habits} onChange={(habits) => choose({ habits })} />
        </Setting>
      )}
      {habitsOn && choices.habits && (
        <Setting name="Quiet while you sleep" description="Habits do not remind you in this time. What would have come waits until you are up. A habit with a time that you have chosen, such as a prayer at 5:00, still comes at that time.">
          <SleepTimes sleep={choices.sleep} onChange={(sleep) => choose({ sleep })} />
        </Setting>
      )}
      <h3>When they come</h3>
      <p className="setting-item-description">
        A task with a time reminds you at that time. Write <kbd>^10m</kbd>, <kbd>^1h30m</kbd> or <kbd>^1mo2d</kbd> in a new task for a reminder before it, or <kbd>^every:15m</kbd> for one every 15 minutes until it is done, until 22:00 each day. A task with only a day reminds you when you ask for it, at 9 in the morning. Tasks in locked folders do not remind you:
        the server cannot read them.
      </p>
        </OwnFeature>
      )}
      {isAllowed("missed") && (tasksOn || habitsOn) && (
        <>
          <h3>What was missed</h3>
          <OwnSetting id="missed" name="Bell for what was missed" description="A bell at the side with a number: tasks whose time has passed, habits that were not done, and reminders that came." />
        </>
      )}
    </>
  );
}

function SleepTimes({ sleep, onChange }: { sleep: Sleep; onChange: (sleep: Sleep) => void }) {
  const field = (of: "from" | "to", label: string) => <TimeField aria-label={label} value={sleep[of]} onChange={(time) => time && onChange({ ...sleep, [of]: time })} />;
  return (
    <div className="sleep-times">
      {sleep.on && (
        <>
          {field("from", "Asleep from")}
          <span>to</span>
          {field("to", "Asleep until")}
        </>
      )}
      <Toggle label="Quiet while you sleep" value={sleep.on} onChange={(on) => onChange({ ...sleep, on })} />
    </div>
  );
}

const LATER = "notesvault.reminders.later";

/** On the pages with tasks and habits, as long as one of them would remind and this device does not show it. */
export function ReminderHint({ items, what = "tasks" }: { items: TaskItem[]; what?: string }) {
  const { email } = useWorkspace();
  const state = usePushState();
  const { busy, run } = useRun();
  const choices = useChoices();
  const [isHidden, setHidden] = useState(() => !!localStorage.getItem(LATER));
  if (state !== "off" || isHidden || !remindersOf(items, new Date(), choices).length) return null;
  return (
    <div className="reminder-hint" role="note">
      <Bell size={16} />
      <span>Get a notification at the time of your {what}?</span>
      <button className="mod-cta" disabled={busy} onClick={() => void run(() => turnOn(email))}>
        Turn on
      </button>
      <button
        className="clickable-icon"
        aria-label="Not now"
        title="Not now"
        onClick={() => {
          localStorage.setItem(LATER, "yes");
          setHidden(true);
        }}
      >
        <X size={16} />
      </button>
    </div>
  );
}
