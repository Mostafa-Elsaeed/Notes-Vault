// Which keys run which command. A command has keys from the start; the user can give it others, which are kept in the
// settings of the device. Keys are written like "Mod+Shift+P"; Mod is Ctrl, or Cmd on a Mac.

export interface Bound {
  id: string;
  /** The keys it has from the start. */
  keys?: string[];
}
/** What the user changed: all keys of a command, or none. */
export type Shortcuts = Record<string, string[]>;

const BY_CODE: Record<string, string> = {
  Equal: "=",
  Minus: "-",
  Slash: "/",
  Backslash: "\\",
  Comma: ",",
  Period: ".",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backquote: "`",
  IntlBackslash: "<",
  NumpadAdd: "=",
  NumpadSubtract: "-",
  NumpadMultiply: "*",
  NumpadDivide: "/",
  NumpadDecimal: ".",
  NumpadEnter: "Enter",
};
const MODIFIERS = ["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock", "Fn", "Dead", "Unidentified", "Process"];

type Press = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** The key itself. By its place on the keyboard, unless it types a Latin letter: so Ctrl + P works in Arabic, and follows AZERTY. */
function nameOf({ key, code, altKey }: Press): string | null {
  // With Alt, a Mac types other letters.
  if (!altKey && /^[a-z]$/i.test(key)) return key.toUpperCase();
  const plain = /^(?:Key([A-Z])|(?:Digit|Numpad)(\d))$/.exec(code);
  if (plain) return plain[1] ?? plain[2];
  if (BY_CODE[code]) return BY_CODE[code];
  if (key === " " || code === "Space") return "Space";
  if (MODIFIERS.includes(key)) return null;
  return key.length === 1 ? key.toUpperCase() : key;
}

/** What is pressed, or null while it is only Ctrl, Alt or Shift. */
export function comboOf(e: Press): string | null {
  const name = nameOf(e);
  if (!name) return null;
  return [...(e.ctrlKey || e.metaKey ? ["Mod"] : []), ...(e.altKey ? ["Alt"] : []), ...(e.shiftKey ? ["Shift"] : []), name].join("+");
}

/** The keys a plugin asks for. */
export function comboOfPlugin({ modifiers, key }: { modifiers: string[]; key: string }): string {
  const has = (...names: string[]) => names.some((m) => modifiers.includes(m));
  const name = key === " " ? "Space" : key.length === 1 ? key.toUpperCase() : key;
  return [...(has("Mod", "Ctrl", "Meta") ? ["Mod"] : []), ...(has("Alt") ? ["Alt"] : []), ...(has("Shift") ? ["Shift"] : []), name].join("+");
}

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "");
const SIGNS: Record<string, string> = { Mod: isMac ? "Cmd" : "Ctrl", Alt: isMac ? "Option" : "Alt", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };

/** As people write it: "Ctrl + Shift + P". */
export const keyLabel = (combo: string) =>
  combo
    .split("+")
    .map((part) => SIGNS[part] ?? part)
    .join(" + ");

const TEXT_KEYS = ["Mod+A", "Mod+C", "Mod+V", "Mod+X", "Mod+Z", "Mod+Y", "Mod+Shift+Z", "Mod+Shift+V"];
const BROWSER_KEYS = ["Mod+N", "Mod+T", "Mod+W", "Mod+Shift+N", "Mod+Shift+T", "Mod+Shift+W", "Mod+Tab", "Mod+Shift+Tab", "Alt+Tab", "Alt+Shift+Tab", "Alt+F4"];

/** Whether browsers, or the system, do not pass these keys on to a page. */
export const isBrowserKey = (combo: string) => BROWSER_KEYS.includes(combo);

/** Why keys can not be used, or null. */
export function refusal(combo: string): string | null {
  if (TEXT_KEYS.includes(combo)) return `${keyLabel(combo)} is needed for copying, pasting and undoing.`;
  if (!/^(?:Mod|Alt)\+/.test(combo) && !/^(?:Shift\+)?F\d+$/.test(combo)) return "Use Ctrl or Alt with another key, or F1 to F12. Other keys are for typing.";
  if (isBrowserKey(combo)) return `Browsers keep ${keyLabel(combo)} for themselves.`;
  return null;
}

export const keysOf = (command: Bound, changed: Shortcuts = {}): string[] => (Array.isArray(changed[command.id]) ? changed[command.id] : (command.keys ?? []));

/** Whether the user gave a command these keys, and not the app. */
export const given = (command: Bound, combo: string, changed: Shortcuts = {}) => !!changed[command.id]?.includes(combo) && !command.keys?.includes(combo);

/** The keys to show for a command: those that work in every browser come first. */
export const mainKey = (keys: string[]): string | undefined => keys.find((k) => !isBrowserKey(k)) ?? keys[0];

/** Two commands may share keys that both have from the start: then it depends on the moment which one is meant. */
const shares = (a: Bound, b: Bound, combo: string) => !!a.keys?.includes(combo) && !!b.keys?.includes(combo);

/** The command that would lose these keys. */
export const ownerOf = <C extends Bound>(commands: C[], changed: Shortcuts, id: string, combo: string): C | undefined => {
  const me = commands.find((c) => c.id === id);
  return commands.find((c) => c.id !== id && keysOf(c, changed).includes(combo) && !(me && shares(me, c, combo)));
};

/** Gives a command these keys, and takes them away from the others. Without `keys`, it gets its first ones back. */
export function assign(commands: Bound[], changed: Shortcuts, id: string, keys?: string[]): Shortcuts {
  const me = commands.find((c) => c.id === id);
  if (!me) return changed;
  const next = { ...changed };
  const wanted = [...new Set(keys ?? me.keys ?? [])];
  for (const combo of wanted) {
    for (let other = ownerOf(commands, next, id, combo); other; other = ownerOf(commands, next, id, combo)) next[other.id] = keysOf(other, next).filter((k) => k !== combo);
  }
  if (wanted.join(" ") === (me.keys ?? []).join(" ")) delete next[id];
  else next[id] = wanted;
  return next;
}

const endsOf = (ends: string[]) =>
  ends.length > 2 && ends.every((k, i) => /^\d$/.test(k) && Number(k) === Number(ends[0]) + i) ? `${ends[0]} – ${ends.at(-1)}` : ends.join(" ");

/** "Alt + ← ↓ ↑ →" for keys that only differ in the last one, and "Alt + 1 – 9" for numbers in a row. */
export function joinLabels(labels: string[]): string {
  const split = labels.map((l) => {
    const at = l.lastIndexOf(" + ");
    return at < 0 ? ["", l] : [l.slice(0, at + 3), l.slice(at + 3)];
  });
  return split.every(([start]) => start === split[0][0]) ? (split[0]?.[0] ?? "") + endsOf(split.map(([, end]) => end)) : labels.join(", ");
}
