import { describe, expect, it } from "vitest";
import { calculate, columnLetter, columnWord, fillColumn, followCells, followName, isFormula, readNumber, writingAt } from "./formulas";
import { parseTable, type Table } from "./tables";

const HEAD = "Card | Limit | Remaining | Used | Status";
const tableOf = (...rows: string[]): Table => parseTable([rows[0], rows[0].split("|").map(() => "---").join("|"), ...rows.slice(1)].map((r) => `|${r}|`).join("\n"));
/** What a formula shows in the row of the first card. */
const shown = (formula: string) => calculate(tableOf(HEAD, `Arabi | 26,000 | 24,081.70 | | ${formula}`, "Gold | 39,000 | 9,000 | | ", "Red | 12,000 | | | x")).get("1,4")!.text;

describe("a formula", () => {
  it("uses the columns of its row, by name or by cell", () => {
    for (const formula of ["=Limit-Remaining", "=limit - remaining", "=[Limit]-[Remaining]", "=B2-C2", "= b2 − c2"]) expect(shown(formula), formula).toBe("1,918.30");
    expect(shown("=B3-C3")).toBe("30,000");
  });
  it("works out in the usual order", () => {
    expect(shown("=2+3*4")).toBe("14");
    expect(shown("=(2+3)*4")).toBe("20");
    expect(shown("=-2^2+10%")).toBe("-3.9");
    expect(shown("=10-3-2")).toBe("5");
    expect(shown("=0.1+0.2")).toBe("0.3");
    expect(shown("=1/3")).toBe("0.3333");
    expect(shown("=1/40000")).toBe("0.000025");
  });
  it("adds up columns and cells from one to another", () => {
    expect(shown("=sum(Limit)")).toBe("77,000");
    expect(shown("=SUM(B2:B3)")).toBe("65,000");
    expect(shown("=sum(B2:C2, 5)")).toBe("50,086.70");
    expect(shown("=avg(Limit)")).toBe("25,666.6667");
    expect(shown("=min(Limit)&\" to \"&max(Limit)")).toBe("12,000 to 39,000");
    expect(shown("=count(Remaining)")).toBe("2");
    expect(shown("=sum(Card)")).toBe("0");
  });
  it("rounds, compares and chooses", () => {
    expect(shown("=round((Limit-Remaining)/Limit*100)")).toBe("7");
    expect(shown("=round(Remaining, 1)")).toBe("24,081.7");
    expect(shown("=round(-2.5)")).toBe("-3");
    expect(shown('=if(Limit-Remaining>1000, "High", "OK")')).toBe("High");
    expect(shown('=if(Used="", "", Limit/Used)')).toBe("");
    expect(shown('=if(and(Limit>=26000, Card="arabi"); 1; 2)')).toBe("1");
    expect(shown("=Limit<>26000")).toBe("No");
  });
  it("says what is wrong", () => {
    expect(shown("=Limt-1")).toBe("There is no column “Limt”");
    expect(shown("=Limit/0")).toBe("Dividing by 0 is not possible");
    expect(shown("=Card+1")).toBe("“Arabi” is not a number");
    expect(shown("=Limit-")).toBe("Something is missing at the end");
    expect(shown("=(1+2")).toBe("A “)” is missing");
    expect(shown("=Z99")).toBe("There is no cell Z99");
    expect(shown("=Status+1")).toBe("This cell needs its own result");
    expect(shown("=E2")).toBe("This cell needs its own result");
    expect(shown("=run(1)")).toBe("“run” is not something that can be worked out");
    expect(shown("=1 2")).toBe("“2” does not belong here");
    expect(shown("=round(1,2,3)")).toBe("round needs one or two values");
    expect(shown("=B2:B3")).toMatch(/^Cells from/);
  });
  it("is not every text with that sign", () => {
    for (const text of ["==marked==", "=> next", "=", "a=b", "=)"]) expect(isFormula(text), text).toBe(false);
    expect(calculate(tableOf("a | =1", "x | y")).size).toBe(0);
  });
});

describe("a table with formulas", () => {
  const all = (table: Table) => Object.fromEntries([...calculate(table)].map(([at, r]) => [at, r.text]));
  it("uses the results of other formulas, and leaves totals out of totals", () => {
    const table = tableOf("Card | Limit | Used | Share", "A | 100 | =Limit/2 | =Limit/sum(Limit)*100", "B | 300 | =Limit/2 | =Limit/sum(Limit)*100", "All | =sum(Limit) | =sum(Used) | =sum(Limit)");
    expect(all(table)).toEqual({ "1,2": "50", "1,3": "25", "2,2": "150", "2,3": "75", "3,1": "400", "3,2": "200", "3,3": "400" });
  });
  it("finds circles, also long ones", () => {
    expect(all(tableOf("a | b", "=b | =a"))).toEqual({ "1,0": "This cell needs its own result", "1,1": "This cell needs its own result" });
    const deep = { align: [null], rows: [["n"], ["1"], ...Array.from({ length: 300 }, (_, i) => [`=A${i + 2}+1`])] };
    expect(calculate(deep).get("301,0")!.text).toBe("301");
  });
  it("knows columns whose name has several words, or looks like a cell", () => {
    expect(all(tableOf("Total | Total cost | Q1 | x-y | r", "1 | 20 | 300 | 4000 | =Total cost + Q1 + Total + [x-y]"))).toEqual({ "1,4": "4321" });
  });
});

it("reads numbers as people write them", () => {
  const read = (text: string) => readNumber(text)?.n ?? null;
  expect(["26,000", "24,081.70", "24.081,70", "12,5", "$5", "26,000 EGP", "-3", "15%", "1,00,000", "٢٦٬٠٠٠"].map(read)).toEqual([26000, 24081.7, 24081.7, 12.5, 5, 26000, -3, 0.15, 100000, 26000]);
  expect(["", "2026-12-30", "13:58", "1.2.3", "A1", "5 cards"].map(read)).toEqual([null, null, null, null, null, null]);
});

it("names columns with letters", () => expect([0, 25, 26, 51, 52].map(columnLetter)).toEqual(["A", "Z", "AA", "AZ", "BA"]));

describe("changing a table", () => {
  const formulas = (table: Table) => table.rows.slice(1).map((r) => r.at(-1));
  const table = tableOf("a | b | r", "1 | 2 | =A2+B3", "3 | 4 | =sum(A2:A3)", "5 | 6 | =a&\"A2\"");
  it("lets cells go along with rows and columns", () => {
    expect(formulas(followCells(table, { row: (r) => (r > 1 ? r + 1 : r) }))).toEqual(["=A2+B4", "=sum(A2:A4)", '=a&"A2"']);
    expect(formulas(followCells(table, { row: (r) => (r === 2 ? null : r > 2 ? r - 1 : r) }))).toEqual(["=A2+#gone", "=sum(A2:A2)", '=a&"A2"']);
    expect(formulas(followCells(table, { column: (c) => c + 1 }))).toEqual(["=B2+C3", "=sum(B2:B3)", '=a&"A2"']);
    expect(calculate(followCells(table, { row: (r) => (r === 2 ? null : r) })).get("1,2")!.text).toBe("A cell that it used was deleted");
  });
  it("lets names go along with the head", () => {
    const now = { ...table, rows: [["First one", "b", "r"], ...table.rows.slice(1)] };
    expect(formulas(followName(now, 0, "a"))).toEqual(["=A2+B3", "=sum(A2:A3)", '=[First one]&"A2"']);
    expect(followName({ ...table, rows: [["", "b", "r"], ...table.rows.slice(1)] }, 0, "a").rows[3][2]).toBe('=a&"A2"');
  });
  it("puts a formula into the whole column, but not over what is written there", () => {
    const next = fillColumn(tableOf("a | b", "1 | =A2*2", "2 | ", "3 | own", "4 | =1", "5 | =sum(b)"), 1, 1);
    expect(formulas(next)).toEqual(["=A2*2", "=A3*2", "own", "=A5*2", "=sum(b)"]);
  });
  it("writes the name of a column as it is needed", () => {
    const heads = tableOf("Limit | Total cost |  | Limit | sum", "1 | 2 | 3 | 4 | 5");
    expect([0, 1, 2, 3, 4].map((c) => columnWord(heads, c, 1))).toEqual(["Limit", "[Total cost]", "C2", "D2", "[sum]"]);
  });
});

it("knows what is being written", () => {
  expect(writingAt("=")).toEqual({ word: "", wantsValue: true });
  expect(writingAt("=Limit-Rem")).toEqual({ word: "Rem", wantsValue: true });
  expect(writingAt("=Limit")).toEqual({ word: "Limit", wantsValue: true });
  expect(writingAt("=sum(")).toEqual({ word: "", wantsValue: true });
  expect(writingAt("=2")).toEqual({ word: "", wantsValue: false });
  for (const text of ["Limit", "==x", '=if(a="Hi']) expect(writingAt(text), text).toBeNull();
});
