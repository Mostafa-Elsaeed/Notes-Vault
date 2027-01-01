"use client";

// Does what an AI proposed, once the user has accepted it. For the chat, and for AI apps that are connected.

import type { Action } from "@/lib/agent/actions";
import { agentKnows } from "@/lib/agent/knows";
import { type Plan, planOf, type There } from "@/lib/agent/plan";
import { ask, getChat, type Outcome, updateChat } from "@/lib/chat";
import { isAllowed, isOn, useFeatures } from "@/lib/features";
import { taskItems } from "@/lib/tasks/items";
import { isOwnStatus } from "@/lib/tasks/lines";
import { statusesOf } from "@/lib/tasks/statuses";
import { listNames } from "@/lib/tasks/vault";
import { isMarkdown } from "@/lib/vault/paths";
import { useTemplateFolder } from "./TemplateDialogs";
import { useUndo } from "./useUndo";
import { useWorkspace } from "./WorkspaceContext";

export function useAgent() {
  const ws = useWorkspace();
  const { vault } = ws;
  const features = useFeatures();
  const templates = useTemplateFolder(vault);
  const undo = useUndo();

  /** Read anew each time: one thing that was done can change what the next one finds. */
  const there = (): There => {
    const [tasksOn, habitsOn] = [isOn("tasks", features), isOn("habits", features)];
    const { tasks, habits } = taskItems(vault, templates, tasksOn, habitsOn);
    return {
      vault,
      tasks: tasksOn ? tasks : [],
      habits,
      lists: tasksOn ? listNames(vault) : null,
      routines: habitsOn ? listNames(vault, true) : null,
      statuses: statusesOf(vault).map((s) => s.value).filter(isOwnStatus),
      hasDailyNotes: isAllowed("calendar"),
      now: new Date(),
    };
  };

  const { path } = ws.activeLeaf;
  const openPath = path && isMarkdown(path) ? (vault.getEntry(path)?.path ?? null) : null;
  /** When only the open note is asked about, nothing else is told. */
  const knows = () => (isOn("agent", features) ? agentKnows(there(), getChat(vault.id).scope === "vault") : null);

  return {
    isOn: isOn("agent", features),
    openPath,
    knows,
    /** Asks in the chat. False when it cannot now; the question waits in the box then. */
    ask: async (question: string) => {
      const { running, scope } = getChat(vault.id);
      const canAsk = !running && vault.loaded && (scope === "vault" || !!openPath);
      updateChat(vault.id, { draft: canAsk ? "" : question });
      if (!canAsk) return false;
      // What was typed a moment ago is part of the notes too.
      await ws.saves.flush().catch(() => {});
      await ask(vault, question, openPath, knows());
      return true;
    },
    plan: (action: Action): Plan => planOf(action, there()),
    /**
     * Does those that are wanted, one after the other, and offers to undo all of them at once.
     * @param claim Called right before one is done. When it fails, that one is not done.
     */
    run: async (actions: Action[], isWanted: (index: number) => boolean, claim?: (index: number) => Promise<unknown>): Promise<Outcome[]> => {
      const outcomes: Outcome[] = [];
      const work = async () => {
        for (const [i, action] of actions.entries()) {
          if (!isWanted(i)) {
            outcomes.push({ state: "left" });
            continue;
          }
          const { run, problem } = planOf(action, there());
          try {
            if (!run) throw new Error(problem);
            await claim?.(i);
            outcomes.push({ state: "done", path: (await run(ws)) ?? undefined });
          } catch (error) {
            outcomes.push({ state: "failed", problem: (error as Error).message });
          }
        }
      };
      const wanted = actions.filter((_, i) => isWanted(i)).length;
      // No single note stands for all of them: each keeps what was written since.
      await undo.change("", wanted === 1 ? "Done." : `Did ${wanted} things.`, work);
      return outcomes;
    },
  };
}
