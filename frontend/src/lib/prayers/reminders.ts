// A notification some minutes before each prayer, besides the one at its time.

import type { ReminderItem } from "@/lib/api";
import { lengthParts, sayLength } from "@/lib/tasks/length";
import type { ReminderChoices } from "@/lib/tasks/reminderChoices";
import { remindersOf } from "@/lib/tasks/reminders";
import type { TaskItem } from "@/lib/tasks/vault";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { prayerOf, prayersOf, timeOnDays } from "./habits";

/** A prayer with a reminder of its own has only that one. */
export function earlyPrayers(vault: Pick<VaultStore, "getFileCache" | "cachedRead">, items: TaskItem[], now: Date, choices: ReminderChoices): ReminderItem[] {
  const early = prayersOf(vault)?.early;
  if (!early) return [];
  const remind = `${early}m`;
  const ahead = items
    .filter((item) => item.task.remind === null && prayerOf(vault, item))
    // Without this it would read as if it was time to pray.
    .map((item) => ({ ...item, title: `${item.title} in ${sayLength(lengthParts(remind))}`, task: { ...item.task, remind } }));
  return remindersOf(ahead, now, { ...choices, tasks: false }, [], timeOnDays(vault)).map((item) => ({ ...item, feature: "prayers" }));
}
