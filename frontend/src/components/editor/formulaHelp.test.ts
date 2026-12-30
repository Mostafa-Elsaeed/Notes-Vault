import { expect, it } from "vitest";
import { parseTable } from "@/lib/tables";
import { choicesFor } from "./formulaHelp";

const table = parseTable("| Limit | Total cost | Used |\n| - | - | - |\n| 1 | 2 | |");
const labels = (before: string, column = 2) => choicesFor(table, 1, column, before)?.choices.map((c) => c.text) ?? null;

it("offers the other columns, and in a total its own first", () => {
  expect(labels("=")?.slice(0, 3)).toEqual(["Limit", "[Total cost]", "sum("]);
  expect(labels("=sum(")?.slice(0, 3)).toEqual(["Used", "Limit", "[Total cost]"]);
  expect(labels("=cost")).toEqual(["[Total cost]"]);
  expect(labels("=Limit-to")).toEqual(["[Total cost]"]);
});

it("offers nothing where no word is being written", () => {
  expect(labels("Limit")).toBeNull();
  expect(labels("=Limit+2")).toBeNull();
  expect(choicesFor(table, 1, 2, "=Limit")).toMatchObject({ choices: [], isWhole: true });
});
