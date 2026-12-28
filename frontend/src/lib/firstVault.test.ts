import { beforeEach, describe, expect, it } from "vitest";
import { openWelcome } from "./firstVault";
import { layoutKey } from "./tiles";

describe("a vault that is opened for the first time", () => {
  beforeEach(() => localStorage.clear());
  const open = () => JSON.parse(localStorage.getItem(layoutKey("v"))!).leaves.map((l: { path: string }) => l.path);

  it("shows the welcome note", () => {
    openWelcome("v");
    expect(open()).toEqual(["Welcome.md"]);
  });

  it("keeps the tabs that were open before", () => {
    localStorage.setItem(layoutKey("v"), JSON.stringify({ leaves: [{ path: "Dune.md" }] }));
    openWelcome("v");
    expect(open()).toEqual(["Dune.md"]);
  });
});
