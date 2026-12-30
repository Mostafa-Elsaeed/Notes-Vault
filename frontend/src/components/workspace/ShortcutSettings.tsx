"use client";

// Settings → Keyboard shortcuts: every command with its keys.

import { Keyboard, Plus, RotateCcw, Search, X } from "@/components/ui/appIcons";
import { useMemo, useRef, useState } from "react";
import { getSettings, updateSettings, useSettings } from "@/lib/settings";
import { assign, comboOf, isBrowserKey, keyLabel, keysOf, ownerOf, refusal, type Shortcuts } from "@/lib/shortcuts";
import { groupCommands } from "./commandGroups";
import { Setting, Toggle } from "./ui";
import { type Command, useWorkspace } from "./WorkspaceContext";

const NONE: Shortcuts = {};

/** Waits for keys. Escape, or going somewhere else, ends it. */
function Recorder({ onKeys, onEnd, label }: { onKeys: (combo: string) => void; onEnd: () => void; label: string }) {
  return (
    <button
      className="shortcut-key is-recording"
      autoFocus
      aria-label={label}
      onBlur={onEnd}
      onKeyDown={(e) => {
        if (e.key === "Tab" && !e.ctrlKey && !e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") return onEnd();
        const combo = comboOf(e.nativeEvent);
        if (combo) onKeys(combo);
      }}
    >
      Press keys…
    </button>
  );
}

export function ShortcutSettings() {
  const { commands, askConfirm } = useWorkspace();
  const { shortcuts, cheatSheet } = useSettings();
  const changed = shortcuts ?? NONE;
  const [query, setQuery] = useState("");
  /** Only what these keys do. */
  const [byKeys, setByKeys] = useState<string | null>(null);
  const [recording, setRecording] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string; combo?: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = commands.filter((c) => {
      const keys = keysOf(c, changed);
      const text = `${c.name} ${keys.map(keyLabel).join(" ")}`.toLowerCase();
      return byKeys ? keys.includes(byKeys) : words.every((w) => text.includes(w));
    });
    return groupCommands(found);
  }, [commands, changed, query, byKeys]);

  const save = (id: string, keys?: string[]) => {
    updateSettings({ shortcuts: assign(commands, getSettings().shortcuts ?? {}, id, keys) });
    setProblem(null);
  };
  const add = (c: Command, combo: string) => save(c.id, [...keysOf(c, changed), combo]);
  /** The button that was used is gone or changed: the keyboard goes on from the same row. */
  const backTo = (id: string) => setTimeout(() => list.current?.querySelector<HTMLElement>(`[data-command="${CSS.escape(id)}"] .shortcut-add`)?.focus());

  const record = (c: Command, combo: string) => {
    setRecording(null);
    backTo(c.id);
    if (keysOf(c, changed).includes(combo)) return;
    const no = refusal(combo);
    if (no) return setProblem({ id: c.id, text: no });
    const owner = ownerOf(commands, changed, c.id, combo);
    if (owner) return setProblem({ id: c.id, combo, text: `${keyLabel(combo)} is used by "${owner.name}".` });
    add(c, combo);
  };

  const resetAll = async () => {
    if (await askConfirm("Reset all shortcuts", "All commands get the keys back that they had at first.", "Reset")) {
      updateSettings({ shortcuts: undefined });
      setProblem(null);
    }
  };

  const row = (c: Command) => {
    const keys = keysOf(c, changed);
    const mine = problem?.id === c.id ? problem : null;
    return (
      <div key={c.id} className="shortcut-row" data-command={c.id}>
        <div className="shortcut-name">
          {c.name}
          {c.whenText && <small>{c.whenText}</small>}
        </div>
        <div className="shortcut-keys">
          {keys.map((k) => (
            <span key={k} className="shortcut-key" title={isBrowserKey(k) ? "Most browsers keep these keys for themselves" : undefined}>
              <span className={isBrowserKey(k) ? "is-weak" : undefined}>{keyLabel(k)}</span>
              <button aria-label={`Remove ${keyLabel(k)} from ${c.name}`} title="Remove" onClick={() => (save(c.id, keys.filter((x) => x !== k)), backTo(c.id))}>
                <X size={12} />
              </button>
            </span>
          ))}
          {recording === c.id ? (
            <Recorder label={`Keys for ${c.name}`} onKeys={(combo) => record(c, combo)} onEnd={() => setRecording((now) => (now === c.id ? null : now))} />
          ) : (
            <button
              className="clickable-icon shortcut-add"
              aria-label={`Add keys to ${c.name}`}
              title="Add keys"
              onClick={() => {
                setProblem(null);
                setRecording(c.id);
              }}
            >
              <Plus size={16} />
            </button>
          )}
          {changed[c.id] && (
            <button className="clickable-icon" aria-label={`Reset ${c.name}`} title="Back to the first keys" onClick={() => (save(c.id), backTo(c.id))}>
              <RotateCcw size={14} />
            </button>
          )}
        </div>
        {mine && (
          <div className="shortcut-problem" role="alert">
            {mine.text}
            {mine.combo && (
              <button onClick={() => (add(c, mine.combo!), backTo(c.id))}>Use it here instead</button>
            )}
            <button onClick={() => (setProblem(null), backTo(c.id))}>{mine.combo ? "Cancel" : "OK"}</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="shortcut-settings" ref={list}>
      <h2>Keyboard shortcuts</h2>
      <p className="setting-item-description">Press + and then the keys. A command can have several. Browsers keep the crossed-out ones for themselves. The same on all your devices.</p>
      <Setting name="Hold Alt to see all shortcuts" description="They show for as long as you hold it.">
        <Toggle value={cheatSheet} label="Hold Alt to see all shortcuts" onChange={(v) => updateSettings({ cheatSheet: v })} />
      </Setting>
      <div className="shortcut-tools">
        <label className="shortcut-search">
          <Search size={16} />
          <input type="search" placeholder="Search commands or keys" aria-label="Search shortcuts" value={query} onChange={(e) => (setByKeys(null), setQuery(e.target.value))} />
        </label>
        {recording === "" ? (
          <Recorder label="Keys to look for" onKeys={(combo) => (setByKeys(combo), setQuery(""), setRecording(null))} onEnd={() => setRecording(null)} />
        ) : byKeys ? (
          <button className="mod-icon-text" onClick={() => setByKeys(null)}>
            {keyLabel(byKeys)} <X size={14} />
          </button>
        ) : (
          <button className="mod-icon-text" onClick={() => setRecording("")}>
            <Keyboard size={16} /> Find by keys
          </button>
        )}
        <button className="mod-icon-text" disabled={Object.keys(changed).length === 0} onClick={() => void resetAll()}>
          <RotateCcw size={16} /> Reset all
        </button>
      </div>
      {groups.map(({ name, items }) => (
        <section key={name} aria-label={name}>
          <h3>{name}</h3>
          {items.map(row)}
        </section>
      ))}
      {groups.length === 0 && <p className="setting-item-description">{byKeys ? `${keyLabel(byKeys)} is free.` : "Nothing found."}</p>}
    </div>
  );
}
