import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FEATURE_GROUPS, isAllowed, isOn, setFeatures, turnOwn } from "./features";
import { getSettings } from "./settings";

describe("features", () => {
  beforeEach(() => setFeatures({}));

  it("are on unless the server says otherwise", () => {
    expect(isOn("whiteboards")).toBe(true);
    setFeatures({ whiteboards: false, split: true });
    expect([isOn("whiteboards"), isOn("split"), isOn("live")]).toEqual([false, true, true]);
  });

  it("that need AI are off without it", () => {
    setFeatures({ ai: false, chat: true, handwritingSearch: true, boardAi: true, voice: true });
    expect([isOn("chat"), isOn("handwritingSearch"), isOn("boardAi"), isOn("voice")]).toEqual([false, false, false, true]);
  });

  it("can be turned off by a user, but not turned on against the admin", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    turnOwn("habits", false);
    expect([isOn("habits"), isOn("prayers"), isAllowed("habits"), isOn("tasks")]).toEqual([false, false, true, true]);
    setFeatures({ habits: true, tasks: false });
    expect([isOn("habits"), isAllowed("tasks")]).toEqual([false, false]);
    turnOwn("habits", true);
    turnOwn("tasks", true);
    expect([isOn("habits"), isOn("tasks")]).toEqual([true, false]);
    expect(getSettings().turnedOff).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("lets a user hide the small calendar without losing daily notes, which only the admin turns off", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    turnOwn("calendar", false);
    expect([isOn("calendar"), isAllowed("calendar"), isOn("calendars")]).toEqual([false, true, true]);
    turnOwn("calendar", true);
    vi.unstubAllGlobals();
  });

  it("that a user has turned off look the same to the AI buttons as when the admin did it", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    setFeatures({});
    turnOwn("ai", false);
    expect([isOn("ai"), isOn("chat"), isOn("agent"), isAllowed("ai"), isOn("mcp")]).toEqual([false, false, false, true, true]);
    turnOwn("ai", true);
    vi.unstubAllGlobals();
  });

  it("are the same as on the server", () => {
    const server = readFileSync("../backend/src/NotesVault.Api/Admin/Features.cs", "utf8");
    const there = [...server.matchAll(/(?:Named|= new)\("(\w+)"/g)].map((m) => m[1]);
    expect(FEATURE_GROUPS.flatMap((g) => g.features.map((f) => f.id as string)).sort()).toEqual(there.sort());
  });

  it("are listed once each", () => {
    const ids = FEATURE_GROUPS.flatMap((g) => g.features.map((f) => f.id as string));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
