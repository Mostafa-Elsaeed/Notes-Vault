"use client";

import { useMemo, useState } from "react";
import type { Action } from "@/lib/agent/actions";
import type { Outcome } from "@/lib/chat";
import { useVaultSnapshot } from "./hooks";
import { ProposedAction } from "./ProposedAction";
import { useAgent } from "./useAgent";
import { useWorkspace } from "./WorkspaceContext";

/**
 * What an AI proposes to do. Nothing happens before the user accepts it.
 * @param reasons Why each is proposed, when that is known.
 * @param outcomes What became of them, once the user has decided.
 * @param claim See useAgent.
 */
export function ProposedActions({ actions, reasons, outcomes, claim, onDone, onDeclined }: { actions: Action[]; reasons?: (string | null)[]; outcomes?: Outcome[]; claim?: (index: number) => Promise<unknown>; onDone: (outcomes: Outcome[]) => void; onDeclined: () => void }) {
  const ws = useWorkspace();
  const agent = useAgent();
  const snapshot = useVaultSnapshot(ws.vault);
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  // While it is done, and after it, they stay as they were proposed.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the snapshot stands for the notes of the vault
  const plans = useMemo(() => actions.map(agent.plan), [actions, busy || outcomes ? null : snapshot]);

  const isWanted = (i: number) => !left.has(i) && !plans[i].problem;
  const wanted = actions.filter((_, i) => isWanted(i)).length;
  const run = async () => {
    setBusy(true);
    try {
      onDone(await agent.run(actions, isWanted, claim));
    } catch (error) {
      ws.notice((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (i: number) =>
    setLeft((was) => {
      const next = new Set(was);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  return (
    <div className="chat-actions" role="group" aria-label="Proposed by the AI">
      {actions.map((action, i) => {
        const outcome = outcomes?.[i];
        const plan = outcome ? { ...plans[i], problem: outcome.problem } : plans[i];
        return (
          <ProposedAction key={i} kind={action.do} plan={plan} reason={reasons?.[i]} isOff={outcome ? outcome.state === "left" : !isWanted(i)}>
            {!outcome ? (
              actions.length > 1 && !plan.problem && <input type="checkbox" className="task-list-item-checkbox" aria-label={`${plan.label}: ${plan.title}`} checked={!left.has(i)} disabled={busy} onChange={() => toggle(i)} />
            ) : outcome.path && ws.vault.exists(outcome.path) ? (
              <button type="button" className="chat-open" onClick={() => ws.openFile(outcome.path!)}>
                Open
              </button>
            ) : (
              <span className="chat-hint">{{ done: "Done", left: "Left out", failed: "Failed" }[outcome.state]}</span>
            )}
          </ProposedAction>
        );
      })}
      {!outcomes && (
        <div className="chat-actions-row">
          <button type="button" className="mod-cta" disabled={busy || !wanted} onClick={() => void run()}>
            {busy ? "Working…" : actions.length === 1 ? "Accept" : `Accept ${wanted}`}
          </button>
          <button type="button" disabled={busy} onClick={onDeclined}>
            No, thanks
          </button>
        </div>
      )}
    </div>
  );
}
