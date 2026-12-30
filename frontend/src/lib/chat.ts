"use client";

import { useSyncExternalStore } from "react";
import { readAnswer as withActions } from "@/lib/agent/actions";
import { cleanAnswer, notesRoom, readAnswer } from "@/lib/ai";
import { type AgentKnows, api } from "@/lib/api";
import { isoDay } from "@/lib/days";
import { NoteSearch } from "@/lib/noteSearch";
import type { VaultStore } from "@/lib/vault/VaultStore";

// The chat about the open vault. It lives outside the panel, so an answer keeps coming while the panel is closed or
// moved, and in the browser tab only: nothing is stored on the server.

export interface ChatTurn {
  question: string;
  answer: string;
  /** The notes that were sent along. */
  sources: string[];
  error?: string;
  /** Stopped by the user or cut off by an error. */
  partial?: boolean;
  /** What became of each thing the AI proposed; missing until the user has decided. */
  outcomes?: Outcome[];
}

export interface Outcome {
  state: "done" | "left" | "failed";
  /** Why it failed. */
  problem?: string;
  /** The note that came of it. */
  path?: string;
}

export type ChatScope = "vault" | "note";

export interface Chat {
  turns: ChatTurn[];
  running: boolean;
  draft: string;
  scope: ChatScope;
}

const EMPTY: Chat = { turns: [], running: false, draft: "", scope: "vault" };
const HISTORY_LIMIT = 40_000;
const STORAGE_PREFIX = "notesvault.chat.";

const chats = new Map<string, Chat>();
const searches = new Map<string, NoteSearch>();
const running = new Map<string, AbortController>();
const listeners = new Set<() => void>();

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function getChat(vaultId: string): Chat {
  let chat = chats.get(vaultId);
  if (!chat) {
    chat = EMPTY;
    try {
      const turns = JSON.parse(sessionStorage.getItem(STORAGE_PREFIX + vaultId) ?? "[]") as ChatTurn[];
      if (Array.isArray(turns)) chat = { ...EMPTY, turns };
    } catch {
      /* start with an empty chat */
    }
    chats.set(vaultId, chat);
  }
  return chat;
}

export const useChat = (vaultId: string) =>
  useSyncExternalStore(
    subscribe,
    () => getChat(vaultId),
    () => EMPTY,
  );

export function updateChat(vaultId: string, change: Partial<Chat>) {
  chats.set(vaultId, { ...getChat(vaultId), ...change });
  for (const fn of listeners) fn();
}

function store(vaultId: string) {
  try {
    sessionStorage.setItem(STORAGE_PREFIX + vaultId, JSON.stringify(getChat(vaultId).turns));
  } catch {
    /* full or not allowed: the chat still works until the page is closed */
  }
}

export const stopChat = (vaultId: string) => running.get(vaultId)?.abort();

export function clearChat(vaultId: string) {
  stopChat(vaultId);
  running.delete(vaultId);
  updateChat(vaultId, { turns: [], running: false });
  store(vaultId);
}

/** On signing out: the next person at this computer must not find the chats. */
export function forgetChats() {
  for (const id of [...chats.keys()]) clearChat(id);
  for (const name of Object.keys(sessionStorage)) if (name.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(name);
}

/** Earlier turns that were answered, newest kept when there are too many. */
export function history(turns: ChatTurn[], limit = HISTORY_LIMIT) {
  const kept: { role: "user" | "assistant"; content: string }[] = [];
  let room = limit;
  for (const turn of [...turns].reverse()) {
    if (!turn.answer) continue;
    const answer = turn.answer + saidAfter(turn);
    room -= turn.question.length + answer.length;
    if (room < 0) break;
    kept.unshift({ role: "user", content: turn.question }, { role: "assistant", content: answer });
  }
  return kept;
}

/** What the AI has to know about its proposals: whether the user wanted them. */
function saidAfter({ answer, outcomes }: ChatTurn) {
  const { actions } = withActions(answer);
  if (!actions.length) return "";
  if (!outcomes) return "\n\n[The user has not accepted these actions.]";
  const said = { done: "done", left: "not wanted by the user", failed: "failed" };
  return `\n\n[${outcomes.map((o, i) => `Action ${i + 1}: ${said[o.state]}${o.problem ? ` (${o.problem})` : ""}`).join(". ")}.]`;
}

/** After the user has decided about what the AI proposed. */
export function setOutcomes(vaultId: string, index: number, outcomes: Outcome[]) {
  updateChat(vaultId, { turns: getChat(vaultId).turns.map((t, i) => (i === index ? { ...t, outcomes } : t)) });
  store(vaultId);
}

/** @param agent What the AI may know to propose something; null when it only answers. */
export async function ask(vault: VaultStore, question: string, openPath: string | null, agent: AgentKnows | null) {
  const { id } = vault;
  const before = getChat(id);
  if (before.running) return;

  // Locked folders are private: not even while they are open does anything in them go to an AI.
  const files = vault.getMarkdownFiles().filter((f) => !vault.lockOf(f.path));
  const open = openPath ? (files.find((f) => f.path === openPath) ?? null) : null;
  const inScope = before.scope === "note" ? files.filter((f) => f === open) : files;
  const search = searches.get(id) ?? new NoteSearch();
  searches.set(id, search);
  const notes = search.pick(
    question,
    before.turns.map((t) => t.question),
    inScope.map((f) => ({ path: f.path, text: vault.cachedRead(f.path) ?? "", mtime: f.mtime })),
    open?.path ?? null,
    notesRoom(),
  );

  const controller = new AbortController();
  running.set(id, controller);
  let turn: ChatTurn = { question, answer: "", sources: notes.map((n) => n.path) };
  // A cleared chat, or a new question after it, must not be written to by the old answer.
  const show = (change: Partial<ChatTurn>, isRunning: boolean) => {
    if (running.get(id) !== controller) return;
    turn = { ...turn, ...change };
    updateChat(id, { turns: [...before.turns, turn], running: isRunning });
  };
  show({}, true);
  try {
    const response = await api.ai.chat(
      {
        messages: [...history(before.turns), { role: "user", content: question }],
        notes,
        openNote: open?.path ?? null,
        today: isoDay(new Date()),
        agent,
      },
      controller.signal,
    );
    const answer = cleanAnswer(await readAnswer(response, (text) => show({ answer: cleanAnswer(text, "") }, true)), "");
    show(answer ? { answer } : { error: "The AI gave no answer. Try again." }, false);
  } catch (e) {
    show({ partial: true, ...(controller.signal.aborted ? {} : { error: (e as Error).message }) }, false);
  }
  if (running.get(id) !== controller) return;
  running.delete(id);
  store(id);
}

/** Asks the last question again. */
export function retry(vault: VaultStore, openPath: string | null, agent: AgentKnows | null) {
  const { turns, running: busy } = getChat(vault.id);
  if (busy || turns.length === 0) return;
  updateChat(vault.id, { turns: turns.slice(0, -1) });
  void ask(vault, turns.at(-1)!.question, openPath, agent);
}
