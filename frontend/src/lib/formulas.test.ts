import { describe, expect, it } from "vitest";
import { calculate, calculateAll, columnLetter, columnWord, fillColumn, followCells, followName, followTables, isFormula, readNumber, writingAt } from "./formulas";
import { alone } from "./tableNames";
import { parseTable, type Table } from "./tables";

/** For a table that is the only one of its note. */
const followOwn = (table: Table, moves: Parameters<typeof followCells>[1]) => followCells(alone(table), moves)[0];
const followOwnName = (table: Table, column: number, before: string) => followName(alone(table), column, before)[0];
const fillOwn = (table: Table, row: number, column: number) => fillColumn(alone(table), row, column);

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
    // Nothing to see would look as if the formula was gone.
    for (const formula of ["=D2", "=Used", "=(D2)", "=if(Limit>0, D2, 5)"]) expect(shown(formula), formula).toBe("0");
    expect(shown("=if(Limit<0, 5)")).toBe("");
    expect(shown("=average(Used)")).toBe("");
    expect(shown('=D2&"x"')).toBe("x");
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
    expect(formulas(followOwn(table, { row: (r) => (r > 1 ? r + 1 : r) }))).toEqual(["=A2+B4", "=sum(A2:A4)", '=a&"A2"']);
    expect(formulas(followOwn(table, { row: (r) => (r === 2 ? null : r > 2 ? r - 1 : r) }))).toEqual(["=A2+#gone", "=sum(A2:A2)", '=a&"A2"']);
    expect(formulas(followOwn(table, { column: (c) => c + 1 }))).toEqual(["=B2+C3", "=sum(B2:B3)", '=a&"A2"']);
    expect(calculate(followOwn(table, { row: (r) => (r === 2 ? null : r) })).get("1,2")!.text).toBe("A cell that it used was deleted");
  });
  it("lets names go along with the head", () => {
    const now = { ...table, rows: [["First one", "b", "r"], ...table.rows.slice(1)] };
    expect(formulas(followOwnName(now, 0, "a"))).toEqual(["=A2+B3", "=sum(A2:A3)", '=[First one]&"A2"']);
    expect(followOwnName({ ...table, rows: [["", "b", "r"], ...table.rows.slice(1)] }, 0, "a").rows[3][2]).toBe('=a&"A2"');
  });
  it("puts a formula into the whole column, but not over what is written there", () => {
    const next = fillOwn(tableOf("a | b", "1 | =A2*2", "2 | ", "3 | own", "4 | =1", "5 | =sum(b)"), 1, 1);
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

describe("formulas about other tables", () => {
  const cards: Table = { ...tableOf("Card | Limit", "A | 26,000", "B | 39,000", "Total | =sum(Limit)"), name: "Credit cards" };
  const other = (...formulas: string[]) => tableOf("x | y", ...formulas.map((f) => ` | ${f}`));
  const shownIn = (formula: string) => calculateAll([cards, other(formula)])[1].get("1,1")!.text;
  it("use their cells and columns", () => {
    expect(shownIn("=Credit cards!B4")).toBe("65,000");
    expect(shownIn("=[credit cards]!B4 - 5,000".replace(",", ""))).toBe("60,000");
    expect(shownIn("=Table1!B2*2")).toBe("52,000");
    expect(calculateAll([{ ...tableOf("a | b", "1 | ", " | "), name: "Salary" }, other("=Salary!B3")])[1].get("1,1")).toEqual({ text: "0", isError: false });
    expect(shownIn("=sum(Table1!Limit)")).toBe("65,000");
    expect(shownIn("=max([Credit cards]!B2:B3)")).toBe("39,000");
    expect(shownIn("=if(Table1!B2 != 3, 1, 2)")).toBe("1");
  });
  it("tell what is wrong", () => {
    expect(shownIn("=Cars!B4")).toBe("There is no table “Cars” in this note");
    expect(shownIn("=Table1!B9")).toBe("There is no cell [Credit cards]!B9");
    expect(shownIn("=Table1!Limit")).toContain("whole column");
    expect(shownIn("=Table1!")).toContain("Which cell?");
    expect(calculateAll([tableOf("a", "=Table2!A2"), tableOf("a", "=Table1!A2")])[0].get("1,0")!.text).toBe("This cell needs its own result");
  });
  it("go along when tables are added, named or deleted", () => {
    const [plain, before] = [{ ...cards, name: undefined }, other("=Table1!B4", "=sum(Table1!Limit)")];
    const formulas = (all: Table[]) => all.at(-1)!.rows.slice(1).map((r) => r[1]);
    expect(formulas(followTables([plain, before], [other("1"), plain, before], (at) => at + 1))).toEqual(["=Table2!B4", "=sum(Table2!Limit)"]);
    expect(formulas(followTables([plain, before], [cards, before], (at) => at))).toEqual(["=[Credit cards]!B4", "=sum([Credit cards]!Limit)"]);
    expect(formulas(followTables([plain, before], [before], (at) => (at ? 0 : null)))).toEqual(["=#gone", "=sum(#gone)"]);
  });
  it("follow the name of a column, and fill a column", () => {
    const renamed = { ...cards, rows: [["Card", "Most"], ...cards.rows.slice(1)] };
    expect(followName({ tables: [renamed, other("=sum(Table1!Limit)")], at: 0 }, 1, "Limit").map((t) => t.rows.at(-1)![1])).toEqual(["=sum(Most)", "=sum(Table1!Most)"]);
    expect(fillColumn({ tables: [cards, other("=Table1!B2+Table1!B4", "")], at: 1 }, 1, 1).rows[2][1]).toBe("=Table1!B3+Table1!B4");
  });
});

describe("the letter of a column", () => {
  const plan = tableOf("n | Income | Home | Card fees | Left", "a | 90,000 | 30,000 | 3,000 | =Income-sum(C+D)", "b | 10 | 4 | 1 | =B-C-D", "all | =sum(B) | | | ");
  const shownNow = (table: Table) => [...calculate(table).values()].map((r) => r.text);
  it("is its cell in this row, and all of it in a total", () => {
    expect(shownNow(plan)).toEqual(["57,000", "5", "90,010"]);
    expect(calculate(tableOf("a | b | c", "1 | 2 | =sum(A:B)")).get("1,2")!.text).toContain("sum(A2:C2)");
    // A name comes first.
    expect(calculate(tableOf("C | b | c", "7 | 2 | =C+0")).get("1,2")!.text).toBe("7");
    expect(calculate(tableOf("a | b", "1 | =Z")).get("1,1")!.text).toBe("There is no column “Z”");
  });
  it("goes along with its column, also in other tables", () => {
    const next = followCells({ tables: [plan, tableOf("x", "=sum(Table1!C)")], at: 0 }, { column: (c) => (c === 3 ? null : c > 0 && c < 3 ? 3 - c : c) });
    expect(next[0].rows.slice(1).map((r) => r.join("|"))).toEqual(["a|90,000|30,000|3,000|=Income-sum(B+#gone)", "b|10|4|1|=C-B-#gone", "all|=sum(C)|||"]);
    expect(next[1].rows[1][0]).toBe("=sum(Table1!B)");
  });
});
