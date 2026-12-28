import { describe, expect, it } from "vitest";
import { assign, comboOf, comboOfPlugin, given, joinLabels, keyLabel, keysOf, mainKey, ownerOf, refusal } from "./shortcuts";

const press = (key: string, code: string, mods = "") => ({ key, code, ctrlKey: mods.includes("c"), metaKey: mods.includes("m"), altKey: mods.includes("a"), shiftKey: mods.includes("s") });

const commands = [
  { id: "back", keys: ["Alt+ArrowLeft"] },
  { id: "tile-left", keys: ["Alt+ArrowLeft", "Alt+H"] },
  { id: "find", keys: ["Mod+F"] },
  { id: "bare" },
];

describe("keys", () => {
  it("have one name, whatever the order they were pressed in", () => {
    expect(comboOf(press("P", "KeyP", "cs"))).toBe("Mod+Shift+P");
    expect(comboOf(press("p", "KeyP", "m"))).toBe("Mod+P");
    expect(comboOf(press("ArrowLeft", "ArrowLeft", "a"))).toBe("Alt+ArrowLeft");
    expect(comboOf(press("!", "Digit1", "as"))).toBe("Alt+Shift+1");
    expect(comboOf(press("+", "NumpadAdd", "a"))).toBe("Alt+=");
    expect(comboOf(press("Control", "ControlLeft", "c"))).toBeNull();
  });

  it("work in other alphabets and layouts", () => {
    expect(comboOf(press("ح", "KeyP", "c"))).toBe("Mod+P");
    // AZERTY: A is where Q is.
    expect(comboOf(press("a", "KeyQ", "c"))).toBe("Mod+A");
    // A Mac types "˙" for Option + H.
    expect(comboOf(press("˙", "KeyH", "a"))).toBe("Alt+H");
  });

  it("of plugins are understood", () => {
    expect(comboOfPlugin({ modifiers: ["Shift", "Mod"], key: "k" })).toBe("Mod+Shift+K");
  });

  it("are written for people", () => {
    expect(keyLabel("Mod+Shift+ArrowUp")).toBe("Ctrl + Shift + ↑");
    expect(joinLabels(["Alt + ←", "Alt + ↓"])).toBe("Alt + ← ↓");
    expect(joinLabels(["Alt + ←", "Ctrl + J"])).toBe("Alt + ←, Ctrl + J");
    expect(joinLabels([])).toBe("");
    expect(mainKey(["Mod+N", "Alt+N"])).toBe("Alt+N");
  });

  it("that are needed for typing, or never arrive, are refused", () => {
    for (const no of ["K", "Shift+K", "Enter", "Mod+C", "Mod+Shift+Z", "Mod+W", "Alt+F4"]) expect(refusal(no)).toBeTruthy();
    for (const yes of ["Mod+K", "Alt+Shift+K", "F6", "Shift+F6", "Alt+Enter"]) expect(refusal(yes)).toBeNull();
  });
});

describe("assigning keys", () => {
  it("adds, removes and goes back", () => {
    const one = assign(commands, {}, "bare", ["Mod+K"]);
    expect(one).toEqual({ bare: ["Mod+K"] });
    const none = assign(commands, one, "find", []);
    expect(keysOf(commands[2], none)).toEqual([]);
    expect(assign(commands, none, "find")).toEqual(one);
    expect(assign(commands, one, "bare")).toEqual({});
  });

  it("takes them away from another command", () => {
    expect(ownerOf(commands, {}, "bare", "Mod+F")?.id).toBe("find");
    const l = assign(commands, {}, "bare", ["Mod+F"]);
    expect(l).toEqual({ bare: ["Mod+F"], find: [] });
    // And back, with the first keys.
    expect(keysOf(commands[3], assign(commands, l, "find"))).toEqual([]);
    expect(keysOf(commands[2], assign(commands, l, "find"))).toEqual(["Mod+F"]);
  });

  it("knows which keys the user gave", () => {
    const changed = { find: ["Mod+F", "Alt+P"] };
    expect(given(commands[2], "Alt+P", changed)).toBe(true);
    expect(given(commands[2], "Mod+F", changed)).toBe(false);
    expect(given(commands[1], "Alt+H", changed)).toBe(false);
  });

  it("leaves alone what two commands share from the start", () => {
    expect(ownerOf(commands, {}, "back", "Alt+ArrowLeft")).toBeUndefined();
    expect(assign(commands, {}, "back", ["Alt+ArrowLeft", "Mod+B"])).toEqual({ back: ["Alt+ArrowLeft", "Mod+B"] });
    // A third one takes them from both.
    expect(assign(commands, {}, "bare", ["Alt+ArrowLeft"])).toEqual({ bare: ["Alt+ArrowLeft"], back: [], "tile-left": ["Alt+H"] });
  });
});
