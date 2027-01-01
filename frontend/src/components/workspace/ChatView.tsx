"use client";

import { ArrowUp, Copy, RotateCcw, Square, SquarePen } from "@/components/ui/appIcons";
import { useEffect, useMemo, useRef } from "react";
import { Select } from "@/components/ui/Select";
import { readAnswer } from "@/lib/agent/actions";
import { unavailableText, useAiStatus } from "@/lib/ai";
import { type ChatScope, type ChatTurn, clearChat, retry, stopChat, updateChat, useChat } from "@/lib/chat";
import { useCodeColors } from "@/lib/code/useCodeColors";
import { renderAnswer } from "@/lib/markdown";
import { copyText } from "@/lib/shares";
import { stem } from "@/lib/vault/paths";
import { ChatActions } from "./ChatActions";
import { useVaultSnapshot } from "./hooks";
import { useAgent } from "./useAgent";
import { useWorkspace } from "./WorkspaceContext";

/** The chat panel. It can be in either sidebar: see lib/tools.ts. */
export function ChatView() {
  const ws = useWorkspace();
  const { vault } = ws;
  const status = useAiStatus();
  const agent = useAgent();
  const chat = useChat(vault.id);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const following = useRef(true);
  const { openPath } = agent;

  // Follows the answer, unless the user has scrolled up to read.
  useEffect(() => {
    if (following.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [chat.turns]);

  // The box grows with the question.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 180)}px`;
  }, [chat.draft, status]);

  if (!status) return <div className="pane-empty">Loading…</div>;
  if (!status.available) {
    return (
      <div className="pane-empty">
        {unavailableText(status.mode)}
        {status.mode === "personal" && <button onClick={() => ws.openSettings("ai")}>Set up AI</button>}
      </div>
    );
  }

  const noNote = chat.scope === "note" && !openPath;
  const canSend = chat.draft.trim() !== "" && !chat.running && !noNote && vault.loaded;
  const send = async () => {
    if (!canSend) return;
    following.current = true;
    await agent.ask(chat.draft.trim());
  };

  const onLink = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    const link = target.closest<HTMLElement>("a.internal-link");
    const tag = target.closest<HTMLElement>("a.tag");
    if (!link && !tag) return;
    event.preventDefault();
    if (link) void ws.openLink(link.dataset.href ?? "", "", event.ctrlKey || event.metaKey);
    else ws.showSearch(`tag:${tag!.dataset.tag}`);
  };

  return (
    <div className="chat-view">
      <div
        className="chat-messages"
        ref={list}
        onClick={onLink}
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {chat.turns.length === 0 && (
          <div className="pane-empty">
            {agent.isOn
              ? "Ask something about your notes, or say what to do, such as “Plan my trip to Rome in May”. You accept each note, task or change before it is made. The open note, notes that fit your question, a few recent ones, and the names of your tasks, habits, lists and folders are sent to your AI provider with it."
              : "Ask something about your notes. The open note, notes that fit your question and a few recent ones are sent to your AI provider with it."}
          </div>
        )}
        {chat.turns.map((turn, i) => (
          <Turn
            key={i}
            turn={turn}
            index={i}
            running={chat.running && i === chat.turns.length - 1}
            onRetry={!chat.running && i === chat.turns.length - 1 ? () => retry(vault, openPath, agent.knows()) : undefined}
          />
        ))}
      </div>
      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          ref={input}
          rows={1}
          dir="auto"
          aria-label="Question"
          placeholder={agent.isOn ? "Ask, or say what to do…" : "Ask about your notes…"}
          maxLength={20_000}
          value={chat.draft}
          onChange={(e) => updateChat(vault.id, { draft: e.target.value })}
          onKeyDown={(e) => {
            // While an input method is composing, Enter picks a word.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void send();
          }}
        />
        <div className="chat-composer-row">
          <Select
            aria-label="Which notes to use"
            value={chat.scope}
            options={[
              { value: "vault", label: "Whole vault" },
              { value: "note", label: "Open note only" },
            ]}
            onChange={(scope: ChatScope) => updateChat(vault.id, { scope })}
          />
          {chat.turns.length > 0 && (
            <button type="button" className="clickable-icon" aria-label="New chat" title="New chat" onClick={() => clearChat(vault.id)}>
              <SquarePen size={16} />
            </button>
          )}
          {chat.running ? (
            <button type="button" className="chat-send" aria-label="Stop" title="Stop" onClick={() => stopChat(vault.id)}>
              <Square size={14} />
            </button>
          ) : (
            <button type="submit" className="chat-send mod-cta" aria-label="Send" title="Send (Enter)" disabled={!canSend}>
              <ArrowUp size={16} />
            </button>
          )}
        </div>
        {noNote && <div className="chat-hint">Open a note first.</div>}
      </form>
    </div>
  );
}

function Turn({ turn, index, running, onRetry }: { turn: ChatTurn; index: number; running: boolean; onRetry?: () => void }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault); // a link may point to a note that was created since
  const said = useMemo(() => readAnswer(turn.answer, running), [turn.answer, running]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => renderAnswer(said.text, vault), [said.text, vault, snapshot]);
  const answer = useRef<HTMLDivElement>(null);
  useCodeColors(answer, running ? "" : html, true);
  return (
    <>
      <div className="chat-question" dir="auto">
        {turn.question}
      </div>
      <div className="chat-answer">
        {said.text && <div ref={answer} className="markdown-rendered" dir="auto" dangerouslySetInnerHTML={{ __html: html }} />}
        {running && !turn.answer && <div className="chat-hint">Thinking…</div>}
        {said.isOpen && <div className="chat-hint">Preparing what to do…</div>}
        {!running && !turn.partial && <ChatActions said={said} outcomes={turn.outcomes} index={index} />}
        {turn.error && <p className="setting-error">{turn.error}</p>}
        {!running && turn.partial && !turn.error && <div className="chat-hint">Stopped.</div>}
        {!running && (
          <div className="chat-answer-actions">
            {turn.sources.length > 0 && (
              <details>
                <summary>{turn.sources.length === 1 ? "1 note sent" : `${turn.sources.length} notes sent`}</summary>
                {turn.sources.map((path) => (
                  <button key={path} type="button" className="chat-source" title={path} onClick={() => ws.openFile(path)}>
                    {stem(path)}
                  </button>
                ))}
              </details>
            )}
            {turn.answer && (
              <button
                type="button"
                className="clickable-icon"
                aria-label="Copy answer"
                title="Copy answer"
                onClick={() =>
                  copyText(said.text).then(
                    () => ws.notice("Answer copied."),
                    (e) => ws.notice(e.message),
                  )
                }
              >
                <Copy size={14} />
              </button>
            )}
            {onRetry && (
              <button type="button" className="clickable-icon" aria-label="Ask again" title="Ask again" onClick={onRetry}>
                <RotateCcw size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
