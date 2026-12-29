"use client";

// Reminders of tasks: keeps the server's list up to date, opens the task from a notification, and the settings for this device.

import { Bell, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { appReminders, tellAppReminders } from "@/lib/androidApp";
import { api } from "@/lib/api";
import { useFeature } from "@/lib/features";
import { useFocus } from "@/lib/focus/store";
import { focusReminders } from "@/lib/focus/timer";
import { addressOf, takeWanted } from "@/lib/opened";
import { type PushState, sendTest, startPush, turnOff, turnOn, usePushState } from "@/lib/push";
import { remindersOf } from "@/lib/tasks/reminders";
import { allTasks, type TaskItem } from "@/lib/tasks/vault";
import { useTasksFolder, useVaultSnapshot } from "./hooks";
import { useTemplateFolder } from "./TemplateDialogs";
import { Setting, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const WAIT_MS = 1500;
/** What comes back every few minutes is only in the list for a while: see reminders.ts. */
const AGAIN_MS = 10 * 60 * 1000;

/** Works for the open vault. The server keeps the lists of the others as they were. */
export function ReminderKeeper() {
  const ws = useWorkspace();
  const { vault, email } = ws;
  const snapshot = useVaultSnapshot(vault);
  const templates = useTemplateFolder(vault);
  const folder = useTasksFolder(vault);
  const focusOn = useFeature("focus");
  const { timer: focus } = useFocus();
  const sent = useRef<string | null>(null);
  const latest = useRef(ws);
  useEffect(() => {
    latest.current = ws;
  });

  useEffect(() => {
    if (!vault.loaded) return;
    const send = () => {
      const items = remindersOf(allTasks(vault, templates), new Date(), focusOn ? focusReminders(focus, vault.id) : []);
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
  }, [vault, templates, folder, snapshot, focus, focusOn]);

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
  const { email } = useWorkspace();
  const state = usePushState();
  const { busy, run } = useRun();
  if (!state) return null;
  const why = WHY[state];
  return (
    <>
      <h2>Reminders</h2>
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
      <h3>When they come</h3>
      <p className="setting-item-description">
        A task with a time reminds you at that time. Write <kbd>^10m</kbd>, <kbd>^1h30m</kbd> or <kbd>^1mo2d</kbd> in a new task for a reminder before it. A task with only a day reminds you when you ask for it, at 9 in the morning. Tasks in locked folders do not remind you:
        the server cannot read them.
      </p>
    </>
  );
}

const LATER = "notesvault.reminders.later";

/** On the page with tasks, as long as one of them would remind and this device does not show it. */
export function ReminderHint({ items }: { items: TaskItem[] }) {
  const { email } = useWorkspace();
  const state = usePushState();
  const { busy, run } = useRun();
  const [isHidden, setHidden] = useState(() => !!localStorage.getItem(LATER));
  if (state !== "off" || isHidden || !remindersOf(items).length) return null;
  return (
    <div className="reminder-hint" role="note">
      <Bell size={16} />
      <span>Get a notification at the time of your tasks?</span>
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
