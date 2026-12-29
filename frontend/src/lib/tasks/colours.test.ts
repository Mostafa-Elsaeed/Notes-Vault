import { expect, it } from "vitest";
import { chosenColours, colourOf, COLOURS, saveColour } from "./colours";
import { TASK_SETTINGS } from "./settings";
import { vaultOf } from "./testVault";

it("gives every list a colour, always the same one", () => {
  expect(COLOURS).toContain(colourOf("Work", {}));
  expect(colourOf("work", {})).toBe(colourOf("Work", {}));
  expect(colourOf("Work", { work: "red" })).toBe("red");
  expect(COLOURS).toContain(colourOf("constructor", {}));
});

it("keeps what was chosen, also for another name", async () => {
  const notes: Record<string, string> = {};
  const { vault } = vaultOf(notes);
  await saveColour(vault, "Work", "red");
  await saveColour(vault, "Home", "blue");
  await saveColour(vault, "Office", "green", "Work");
  expect(chosenColours(notes[TASK_SETTINGS])).toEqual({ home: "blue", office: "green" });
});

it("does not trust the file", () => {
  expect(chosenColours("no json")).toEqual({});
  expect(chosenColours('{"colours":{"a":"url(x)","b":"red"}}')).toEqual({ b: "red" });
});
