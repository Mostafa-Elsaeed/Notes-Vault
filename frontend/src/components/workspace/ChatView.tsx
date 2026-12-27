"use client";

import { ArrowUp, Copy, RotateCcw, Square, SquarePen } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { unavailableText, useAiStatus } from "@/lib/ai";
import { ask, type ChatScope, type ChatTurn, clearChat, retry, stopChat, updateChat, useChat } from "@/lib/chat";
import { useCodeColors } from "@/lib/code/useCodeColors";
import { renderAnswer } from "@/lib/markdown";
import { type ChatPlace, useSettings } from "@/lib/settings";
import { copyText } from "@/lib/shares";
import { isMarkdown, stem } from "@/lib/vault/paths";
import { useVaultSnapshot } from "./hooks";
import { useFeature } from "@/lib/features";
import { useWorkspace } from "./WorkspaceContext";

/** Which sidebar has the chat; none when the admin turned AI off. */
export function useChatPlace(): ChatPlace {
  const { chatPlace } = useSettings();
  const on = useFeature("chat");
  return useAiStatus()?.mode === "off" || !on ? "hidden" : chatPlace;
}

/** The chat panel. Its place is set in Settings → AI. */
export function ChatView() {
  const ws = useWorkspace();
  const { vault } = ws;
  const status = useAiStatus();
  const chat = useChat(vault.id);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const following = useRef(true);
  const openPath = ws.activeLeaf.path && isMarkdown(ws.activeLeaf.path) ? (vault.getEntry(ws.activeLeaf.path)?.path ?? null) : null;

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
    const question = chat.draft.trim();
    following.current = true;
    updateChat(vault.id, { draft: "" });
    // What was typed a moment ago is part of the notes too.
    await ws.saves.flush().catch(() => {});
    await ask(vault, question, openPath);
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
            Ask something about your notes. The open note, notes that fit your question and a few recent ones are sent to your AI provider with it.
          </div>
        )}
        {chat.turns.map((turn, i) => (
          <Turn
            key={i}
            turn={turn}
            running={chat.running && i === chat.turns.length - 1}
            onRetry={!chat.running && i === chat.turns.length - 1 ? () => retry(vault, openPath) : undefined}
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
          placeholder="Ask about your notes…"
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
          <select
            className="dropdown"
            aria-label="Which notes to use"
            value={chat.scope}
            onChange={(e) => updateChat(vault.id, { scope: e.target.value as ChatScope })}
          >
            <option value="vault">Whole vault</option>
            <option value="note">Open note only</option>
          </select>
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

function Turn({ turn, running, onRetry }: { turn: ChatTurn; running: boolean; onRetry?: () => void }) {
  const ws = useWorkspace();
  const { vault } = ws;
  const snapshot = useVaultSnapshot(vault); // a link may point to a note that was created since
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => renderAnswer(turn.answer, vault), [turn.answer, vault, snapshot]);
  const answer = useRef<HTMLDivElement>(null);
  useCodeColors(answer, running ? "" : html, true);
  return (
    <>
      <div className="chat-question" dir="auto">
        {turn.question}
      </div>
      <div className="chat-answer">
        {turn.answer && <div ref={answer} className="markdown-rendered" dir="auto" dangerouslySetInnerHTML={{ __html: html }} />}
        {running && !turn.answer && <div className="chat-hint">Thinking…</div>}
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
                  copyText(turn.answer).then(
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
