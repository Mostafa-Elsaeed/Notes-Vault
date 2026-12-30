"use client";

import type { Answer } from "@/lib/agent/actions";
import { type Outcome, setOutcomes } from "@/lib/chat";
import { ProposedActions } from "./ProposedActions";
import { useAgent } from "./useAgent";
import { useWorkspace } from "./WorkspaceContext";

/** What the AI proposes to do in an answer of the chat. */
export function ChatActions({ said, outcomes, index }: { said: Answer; outcomes?: Outcome[]; index: number }) {
  const { vault } = useWorkspace();
  const { isOn } = useAgent();
  const { actions, broken } = said;
  if (!isOn) return null;
  const decide = (all: Outcome[]) => setOutcomes(vault.id, index, all);
  return (
    <>
      {actions.length > 0 && <ProposedActions actions={actions} outcomes={outcomes} onDone={decide} onDeclined={() => decide(actions.map(() => ({ state: "left" })))} />}
      {broken > 0 && <div className="chat-hint">{broken === 1 ? "One thing" : `${broken} things`} the AI proposed could not be read. Ask again to get it.</div>}
    </>
  );
}
