import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { FEATURE_GROUPS, isOn, setFeatures } from "./features";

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
