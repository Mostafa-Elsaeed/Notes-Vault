import { expect, it } from "vitest";
import { alone } from "@/lib/tableNames";
import { parseTable } from "@/lib/tables";
import { choicesFor } from "./formulaHelp";

const table = parseTable("| Limit | Total cost | Used |\n| - | - | - |\n| 1 | 2 | |");
const labels = (before: string, column = 2) => choicesFor(alone(table), 1, column, before)?.choices.map((c) => c.text) ?? null;

it("offers the other columns, and in a total its own first", () => {
  expect(labels("=")?.slice(0, 3)).toEqual(["Limit", "[Total cost]", "sum("]);
  expect(labels("=sum(")?.slice(0, 3)).toEqual(["Used", "Limit", "[Total cost]"]);
  expect(labels("=cost")).toEqual(["[Total cost]"]);
  expect(labels("=Limit-to")).toEqual(["[Total cost]"]);
});

it("offers nothing where no word is being written", () => {
  expect(labels("Limit")).toBeNull();
  expect(labels("=Limit+2")).toBeNull();
  expect(choicesFor(alone(table), 1, 2, "=Limit")).toMatchObject({ choices: [], isWhole: true });
});

it("keeps the letter of a column", () => {
  expect(choicesFor(alone(table), 1, 2, "=B")?.isWhole).toBe(true);
  expect(choicesFor(alone(table), 1, 2, "=l")?.isWhole).toBe(false);
});

it("offers the other tables, and then their totals and columns", () => {
  const cards = { ...parseTable("| Card | Limit |\n| - | - |\n| a | 5 |\n| Total | =sum(Limit) |"), name: "My cards" };
  const texts = (before: string) => choicesFor({ tables: [cards, table], at: 1 }, 1, 2, before)?.choices.map((c) => c.text);
  expect(texts("=")).toContain("[My cards]!");
  expect(texts("=My")).toEqual(["[My cards]!"]);
  expect(texts("=[My cards]!")).toEqual(["B3"]);
  expect(texts("=sum([My cards]!")).toEqual(["Card", "Limit", "B3"]);
  // Not what is there already.
  expect(texts("=[My cards]!B3")).toEqual([]);
  expect(texts("=sum(My cards!li")).toEqual(["Limit", "B3"]);
});
