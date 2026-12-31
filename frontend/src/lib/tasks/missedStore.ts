// What of the missed tasks and habits was put away. It is kept in the vault, so all devices follow.

import { timeOnDays } from "@/lib/prayers/habits";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { habitDays } from "./habits";
import { type Missed, missedIn, withPutAway } from "./missed";
import { changeTaskSettings, parseTaskSettings } from "./settings";
import type { TaskItem } from "./vault";

const readPutAway = ({ missed }: ReturnType<typeof parseTaskSettings>) => (Array.isArray(missed) ? missed.filter((key) => typeof key === "string") : []);

/** @param settings The text of the vault's settings for tasks. Without it, also what was put away. */
export const missedNow = (vault: VaultStore, items: TaskItem[], settings = "{}"): Missed[] =>
  missedIn(items, {
    daysOf: ({ path, task }) => habitDays(vault.cachedRead(path) ?? "", task.repeat!),
    timeOn: timeOnDays(vault),
    putAway: readPutAway(parseTaskSettings(settings)),
  });

export const putAway = (vault: VaultStore, items: TaskItem[], some: Missed[]) =>
  changeTaskSettings(vault, (was) => ({ ...was, missed: withPutAway(readPutAway(was), some.flatMap((m) => m.keys), missedNow(vault, items)) }));
