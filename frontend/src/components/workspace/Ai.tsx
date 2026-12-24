"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, type AiAction, type AiConnection, type AiConnectionInput, type AiProvider } from "@/lib/api";
import {
  applyActionItems,
  applyRewrite,
  applySummary,
  applyTags,
  bodyRange,
  cleanAnswer,
  parseTags,
  type Range,
  refreshAiStatus,
  runAi,
  useAiStatus,
} from "@/lib/ai";
import { diffLines } from "@/lib/diff";
import { parseMetadata } from "@/lib/vault/metadata";
import { stem } from "@/lib/vault/paths";
import { useLoad } from "./AdminSettings";
import { Modal, Setting, Toggle } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export const AI_PROVIDERS: Record<AiProvider, { name: string; model: string; keyHint: string }> = {
  anthropic: { name: "Anthropic (Claude)", model: "claude-opus-5-6", keyHint: "Create one at platform.claude.com." },
  openai: { name: "OpenAI", model: "", keyHint: "Create one at platform.openai.com." },
  gemini: { name: "Google Gemini", model: "", keyHint: "Create one at aistudio.google.com." },
  custom: { name: "Local or other server", model: "", keyHint: "Leave empty if the server needs none." },
};

const REWRITES = [
  { label: "Fix spelling and grammar", instruction: "Fix spelling, grammar and punctuation. Change nothing else." },
  { label: "Make clearer", instruction: "Make it clearer and easier to read." },
  { label: "Make shorter", instruction: "Make it noticeably shorter without losing important information." },
];

// ---------- the dialog on a note ----------

/** The note as it was when an action started; the result is only ever applied to exactly this text. */
export interface AiSource {
  note: string;
  selection: Range | null;
}

type Answer = { action: AiAction; source: AiSource; text: string; done: boolean };

/** Runs an action on a note and shows what would change. Nothing is saved until the user accepts it. */
export function AiDialog({
  path,
  readSource,
  onApply,
  onClose,
}: {
  path: string;
  readSource: () => AiSource;
  /** Saves the new text, or fails when the note is no longer the one that was read. */
  onApply: (source: AiSource, content: string) => Promise<void>;
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const status = useAiStatus();
  const [hasSelection] = useState(() => readSource().selection !== null);
  const [useSelection, setUseSelection] = useState(true);
  const [instruction, setInstruction] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    refreshAiStatus().catch(() => {});
    return () => abort.current?.abort();
  }, []);

  const start = async (action: AiAction, how?: string) => {
    const read = readSource();
    const source = { ...read, selection: useSelection ? read.selection : null };
    const { from, to } = source.selection ?? bodyRange(source.note);
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setSkipped([]);
    setAnswer({ action, source, text: "", done: false });
    const update = (text: string, done: boolean) => {
      if (!controller.signal.aborted) setAnswer({ action, source, text, done });
    };
    try {
      const run = {
        action,
        text: source.note.slice(from, to),
        instruction: how,
        knownTags: action === "tags" ? mostUsed(ws.vault.getTags()) : undefined,
      };
      update(await runAi(run, (text) => update(text, false), controller.signal), true);
    } catch (e) {
      if (controller.signal.aborted) return;
      setAnswer(null);
      setError((e as Error).message);
    }
  };

  const back = () => {
    abort.current?.abort();
    setAnswer(null);
    setError(null);
  };

  const text = answer ? cleanAnswer(answer.text, answer.source.note) : "";
  const proposal = useMemo(() => (answer?.done ? propose(answer.action, answer.source, text, skipped) : null), [answer, text, skipped]);
  const changes = useMemo(() => (answer && proposal?.content ? diffLines(answer.source.note, proposal.content) : []), [answer, proposal]);

  const accept = async () => {
    if (!answer || !proposal?.content) return;
    setSaving(true);
    try {
      await onApply(answer.source, proposal.content);
      ws.notice("Changes saved. The text before them is in the version history.");
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };

  const title = `AI: ${stem(path)}`;
  if (!status || !status.available) {
    return (
      <Modal title={title} onClose={onClose} className="mod-ai">
        <p className="modal-message">{!status ? "Loading…" : unavailableText(status.mode)}</p>
        {status?.mode === "personal" && (
          <div className="modal-button-container">
            <button
              className="mod-cta"
              onClick={() => {
                onClose();
                ws.openSettings("ai");
              }}
            >
              Set up AI
            </button>
          </div>
        )}
      </Modal>
    );
  }

  if (!answer) {
    return (
      <Modal title={title} onClose={onClose} className="mod-ai">
        <p className="modal-message">
          Sends the text to {AI_PROVIDERS[status.provider!].name} ({status.model}). You see every change before it is saved.
        </p>
        {error && <p className="setting-error">{error}</p>}
        {hasSelection && (
          <label className="admin-checkbox">
            <input type="checkbox" checked={useSelection} onChange={(e) => setUseSelection(e.target.checked)} /> Only the selected text
          </label>
        )}
        <div className="ai-actions">
          <button onClick={() => start("summarize")}>Summarize</button>
          <button onClick={() => start("actions")}>Find action items</button>
          <button onClick={() => start("tags")}>Suggest tags</button>
          {REWRITES.map((r) => (
            <button key={r.label} onClick={() => start("rewrite", r.instruction)}>
              {r.label}
            </button>
          ))}
        </div>
        <form
          className="ai-instruction"
          onSubmit={(e) => {
            e.preventDefault();
            if (instruction.trim()) void start("rewrite", instruction);
          }}
        >
          <input
            aria-label="Your own instruction"
            placeholder="e.g. translate to Arabic"
            maxLength={2000}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
          />
          <button type="submit" className="mod-cta" disabled={!instruction.trim()}>
            Rewrite
          </button>
        </form>
      </Modal>
    );
  }

  return (
    <Modal title={title} onClose={onClose} className="mod-ai">
      {!proposal && (
        <>
          <p className="modal-message">{text ? "Writing…" : "Thinking…"}</p>
          <div className="ai-preview">{text}</div>
        </>
      )}
      {proposal?.nothing && <p className="modal-message">{proposal.nothing}</p>}
      {proposal?.tags && (
        <div className="ai-tags">
          {proposal.tags.map((tag) => (
            <label key={tag}>
              <input
                type="checkbox"
                checked={!skipped.includes(tag)}
                onChange={(e) => setSkipped((s) => (e.target.checked ? s.filter((t) => t !== tag) : [...s, tag]))}
              />{" "}
              #{tag}
            </label>
          ))}
        </div>
      )}
      {proposal?.content && (
        <div className="ai-preview ai-diff">
          {withoutFarLines(changes).map((line, i) =>
            line ? (
              <div key={i} className={`diff-line is-${line.type}`}>
                <span className="diff-sign">{line.type === "added" ? "+" : line.type === "removed" ? "−" : ""}</span>
                <span>{line.text || " "}</span>
              </div>
            ) : (
              <div key={i} className="ai-gap">
                ⋯
              </div>
            ),
          )}
        </div>
      )}
      {error && <p className="setting-error">{error}</p>}
      <div className="modal-button-container">
        {proposal?.content && (
          <button className="mod-cta" disabled={saving} onClick={accept}>
            Accept
          </button>
        )}
        <button disabled={saving} onClick={back}>
          {!proposal ? "Stop" : proposal.content ? "Reject" : "Back"}
        </button>
      </div>
    </Modal>
  );
}

const mostUsed = (tags: [string, number][]) => [...tags].sort((a, b) => b[1] - a[1]).slice(0, 500).map(([tag]) => tag);

interface Proposal {
  /** The whole note with the changes; missing when there is nothing to change. */
  content?: string;
  nothing?: string;
  tags?: string[];
}

function propose(action: AiAction, { note, selection }: AiSource, text: string, skipped: string[]): Proposal {
  if (!text) return { nothing: "The AI returned an empty answer." };
  const range = selection ?? bodyRange(note);
  let content: string;
  let tags: string[] | undefined;
  switch (action) {
    case "summarize":
      content = applySummary(note, range, selection !== null, text);
      break;
    case "actions":
      if (/^\W*NONE\W*$/i.test(text)) return { nothing: "No action items found." };
      content = applyActionItems(note, text);
      break;
    case "tags": {
      tags = parseTags(text, parseMetadata(note).tags.map((t) => t.tag));
      if (tags.length === 0) return { nothing: "No new tags to suggest." };
      content = applyTags(note, tags.filter((t) => !skipped.includes(t)));
      break;
    }
    default:
      content = applyRewrite(note, range, text);
  }
  return content === note ? { tags, nothing: tags ? undefined : "Nothing to change." } : { tags, content };
}

/** Unchanged lines far from a change are left out (null marks the gap). */
function withoutFarLines<T extends { type: string }>(lines: T[], around = 2): (T | null)[] {
  const near = new Set<number>();
  lines.forEach((line, i) => {
    if (line.type !== "same") for (let j = i - around; j <= i + around; j++) near.add(j);
  });
  return lines.flatMap((line, i) => (near.has(i) ? [line] : i === 0 || near.has(i - 1) ? [null] : []));
}

const unavailableText = (mode: string) =>
  mode === "off"
    ? "AI is turned off on this server."
    : mode === "shared"
      ? "The admin of this server has not set up AI yet."
      : "Add your own AI key to use this.";

// ---------- settings ----------

export function AiSettings() {
  const status = useAiStatus();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    refreshAiStatus().catch((e: Error) => setError(e.message));
  }, []);

  return (
    <>
      <h2>AI</h2>
      {error && <p className="setting-error">{error}</p>}
      {!status && !error && <p className="setting-item-description">Loading…</p>}
      {status && (
        <p className="setting-item-description">
          {status.mode === "personal"
            ? "Summarize, rewrite, find action items and suggest tags from a note's ⋮ menu, with your own AI provider. The text you use it on is sent to that provider."
            : status.mode === "shared" && status.available
              ? `Summarize, rewrite, find action items and suggest tags from a note's ⋮ menu. The admin set this up for everyone with ${AI_PROVIDERS[status.provider!].name} (${status.model}). The text you use it on is sent there.`
              : unavailableText(status.mode)}
        </p>
      )}
      {status?.mode === "personal" && (
        <ConnectionForm key={JSON.stringify(status.own)} current={status.own} allowCustomUrl={status.allowCustomUrl} client={api.ai} onChanged={refreshAiStatus} />
      )}
    </>
  );
}

const MODES = [
  { id: "shared", name: "One key for all users", description: "You enter one key below and everyone's AI requests use it. You pay for all of them." },
  { id: "personal", name: "Every user adds their own key", description: "AI stays unavailable to a user until they add a key in Settings → AI." },
  { id: "off", name: "Off", description: "Nobody can use AI. Stored keys are kept." },
] as const;

export function AdminAiSettings() {
  const ws = useWorkspace();
  const { data, error, reload } = useLoad(api.admin.ai.get);
  const changed = async () => {
    reload();
    await refreshAiStatus();
  };
  const save = async (update: { mode?: string; allowCustomUrl?: boolean }) => {
    if (!data) return;
    try {
      await api.admin.ai.update({ mode: data.mode, allowCustomUrl: data.allowCustomUrl, ...update });
      await changed();
    } catch (e) {
      ws.notice((e as Error).message);
    }
  };

  return (
    <>
      <h2>AI</h2>
      {error && <p className="setting-error">{error}</p>}
      {data && (
        <>
          <Setting name="Who provides the AI key" description={MODES.find((m) => m.id === data.mode)?.description}>
            <select className="dropdown" aria-label="Who provides the AI key" value={data.mode} onChange={(e) => save({ mode: e.target.value })}>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Setting>
          {data.mode === "personal" && (
            <Setting
              name="Allow users' own server addresses"
              description="Lets users connect Ollama, LM Studio or another server by address. This server makes the requests, so they could also reach other machines on its network. Only turn it on if you trust your users."
            >
              <Toggle value={data.allowCustomUrl} onChange={(allowCustomUrl) => save({ allowCustomUrl })} />
            </Setting>
          )}
          {data.mode === "shared" && (
            <ConnectionForm key={JSON.stringify(data.shared)} current={data.shared} allowCustomUrl client={api.admin.ai} onChanged={changed} />
          )}
        </>
      )}
    </>
  );
}

interface ConnectionClient {
  save: (input: AiConnectionInput) => Promise<unknown>;
  remove: () => Promise<unknown>;
  models: (input: AiConnectionInput) => Promise<string[]>;
}

/** Provider, key and model. Used for a user's own connection and for the shared one. */
function ConnectionForm({
  current,
  allowCustomUrl,
  client,
  onChanged,
}: {
  current: AiConnection | null;
  allowCustomUrl: boolean;
  client: ConnectionClient;
  onChanged: () => Promise<void>;
}) {
  const ws = useWorkspace();
  const [provider, setProvider] = useState<AiProvider>(current?.provider ?? "anthropic");
  const [baseUrl, setBaseUrl] = useState(current?.baseUrl ?? "http://localhost:11434/v1");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(current?.model ?? AI_PROVIDERS.anthropic.model);
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const input = { provider, baseUrl: provider === "custom" ? baseUrl : undefined, apiKey: apiKey || undefined, model };
  const keyStored = !!current?.hasKey && current.provider === provider && (provider !== "custom" || current.baseUrl === baseUrl.trim().replace(/\/+$/, ""));

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const loadModels = () =>
    run(async () => {
      const list = await client.models(input);
      setModels(list);
      if (list.length > 0 && !list.includes(model)) setModel(list[0]);
      if (list.length === 0) setError("The provider lists no models. With Ollama, download one first (ollama pull).");
    });

  return (
    <form
      className="gh-panel gh-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await client.save(input);
          ws.notice("AI connection saved.");
          await onChanged();
        });
      }}
    >
      <label className="gh-field">
        <span>Provider</span>
        <select
          className="dropdown"
          value={provider}
          onChange={(e) => {
            const next = e.target.value as AiProvider;
            setProvider(next);
            setModels(null);
            setApiKey("");
            setModel(current?.provider === next ? current.model : AI_PROVIDERS[next].model);
          }}
        >
          {(Object.keys(AI_PROVIDERS) as AiProvider[])
            .filter((p) => p !== "custom" || allowCustomUrl || provider === "custom")
            .map((p) => (
              <option key={p} value={p}>
                {AI_PROVIDERS[p].name}
              </option>
            ))}
        </select>
      </label>
      {provider === "custom" && (
        <label className="gh-field">
          <span>Server address</span>
          <input type="url" required value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          <small>
            Any server with an OpenAI-compatible API. Ollama: http://localhost:11434/v1, LM Studio: http://localhost:1234/v1. The address is used
            from the Notes Vault server; in Docker, use http://host.docker.internal instead of localhost.
          </small>
        </label>
      )}
      <label className="gh-field">
        <span>API key</span>
        <input
          type="password"
          autoComplete="off"
          value={apiKey}
          placeholder={keyStored ? "Saved. Leave empty to keep it" : ""}
          required={provider !== "custom" && !keyStored}
          onChange={(e) => setApiKey(e.target.value)}
        />
        <small>{AI_PROVIDERS[provider].keyHint} Stored encrypted and never shown again.</small>
      </label>
      <div className="gh-field">
        <span>Model</span>
        <div className="ai-instruction">
          {models?.length ? (
            <select className="dropdown" aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          ) : (
            <input aria-label="Model" required value={model} placeholder="Model name" onChange={(e) => setModel(e.target.value)} />
          )}
          <button type="button" disabled={busy} onClick={loadModels}>
            Load models
          </button>
        </div>
        <small>Loading the list also checks the key.</small>
      </div>
      {error && <p className="setting-error">{error}</p>}
      <div className="setting-actions">
        {current && (
          <button
            type="button"
            className="mod-warning"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await client.remove();
                await onChanged();
              })
            }
          >
            Remove
          </button>
        )}
        <button type="submit" className="mod-cta" disabled={busy}>
          Save
        </button>
      </div>
    </form>
  );
}
