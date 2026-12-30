// The list below a cell in which a formula is written: the columns of the table, the other tables of the note, other notes with
// tables, and what can be done with them.

import { calculateAll, cellName, columnLetter, columnWord, FUNCTIONS, totalRows, writingAt } from "@/lib/formulas";
import { type Among, findByName, noteWord, tableTitle, tableWord } from "@/lib/tableNames";

interface Choice {
  label: string;
  note: string;
  /** What is put into the formula. */
  text: string;
}

const FIRST_FUNCTIONS = 5;
const MOST_NOTES = 8;
const IN_TOTAL = /(?:^|[^\p{L}])(?:sum|total|avg|average|mean|min|max|count)\s*\([^()]*$/iu;

/** Whether the end of a formula is inside sum( ) or another total, which can use a whole column. */
export const isInTotal = (before: string) => IN_TOTAL.test(before);

const noteOf = ({ notes, path = "" }: Among, name: string) => {
  const note = notes?.find(name.trim(), path);
  return typeof note === "string" ? undefined : note;
};

/** After "[Note1].": the tables of that note. */
const IN_NOTE = /(?:\[([^\]]*)\]|([\p{L}_][\p{L}\p{M}\p{N}_]*))\.(\[?[\p{L}\p{M}\p{N}_ ]*)$/u;
function choicesOfNote(among: Among, before: string): { word: string; choices: Choice[]; isWhole: boolean } | null {
  const found = IN_NOTE.exec(before);
  const note = found && noteOf(among, found[1] ?? found[2]);
  if (!note) return null;
  const typed = found[3].replace(/^\[/, "").trim().toLowerCase();
  const titles = note.tables.map((_, i) => tableTitle(note.tables, i));
  return { word: found[3], isWhole: false, choices: titles.flatMap((title, i) => (title.toLowerCase().startsWith(typed) ? [{ label: title, note: "Table", text: tableWord(note.tables, i) }] : [])) };
}

/** After "Cards!": the totals of that table, and its columns where a whole one can be used. */
const IN_OTHER = /(?:(?:\[([^\]]*)\]|([\p{L}_][\p{L}\p{M}\p{N}_]*))\.)?(?:\[([^\]]*)\]|([\p{L}\p{N}_][\p{L}\p{M}\p{N}_ ]*))!(\[?[\p{L}\p{M}\p{N}_ ]*)$/u;
function choicesOfOther(among: Among, before: string): { word: string; choices: Choice[]; isWhole: boolean } | null {
  const found = IN_OTHER.exec(before);
  if (!found) return null;
  const inNote = found[1] ?? found[2];
  const note = inNote === undefined ? { ...among, path: among.path ?? "" } : noteOf(among, inNote);
  const at = note ? findByName(note.tables, found[3] ?? found[4]) : -1;
  if (!note || at < 0) return null;
  const { tables, path } = note;
  const word = found[5];
  const typed = word.replace(/^\[/, "").trimStart().toLowerCase();
  const table = tables[at];
  const results = calculateAll(tables, { path, notes: among.notes })[at];
  const columns = isInTotal(before.slice(0, found.index)) ? table.rows[0].flatMap((name, c) => (name ? [{ label: name, note: columnLetter(c), text: columnWord(table, c, 0) }] : [])) : [];
  const totals = [...totalRows(table)].flatMap((row) =>
    table.rows[row].flatMap((text, c) => {
      const shown = results.get(`${row},${c}`);
      const cell = cellName(row, c);
      return shown && !shown.isError ? [{ label: `${table.rows[0][c] || columnLetter(c)}: ${shown.text}`, note: cell, text: cell }] : [];
    }),
  );
  const all = [...columns, ...totals];
  const isWhole = !typed || all.some((c) => c.text.toLowerCase() === typed);
  const choices = all.filter(({ label, note, text }) => text.toLowerCase() !== typed && ( label.toLowerCase().startsWith(typed) || note.toLowerCase().startsWith(typed)));
  return { word, choices, isWhole };
}

/** What fits to the text before the cursor. The first one is chosen as long as the word is not one already. */
export function choicesFor(among: Among, row: number, column: number, before: string): { word: string; choices: Choice[]; isWhole: boolean } | null {
  const { tables, at } = among;
  const table = tables[at];
  const writing = writingAt(before);
  const other = writing && (choicesOfOther(among, before) ?? choicesOfNote(among, before));
  if (other) return other;
  if (!writing || (!writing.word && !writing.wantsValue)) return null;
  const word = writing.word.replace(/^\[/, "").trimStart().toLowerCase();
  const fits = (name: string) => name.toLowerCase().split(" ").some((_, i, words) => words.slice(i).join(" ").startsWith(word));
  const isName = (name: string) => name.trim().toLowerCase() === word.trim();
  // A capital that is the letter of a column: Enter keeps it.
  const isLetter = table.rows[0].some((_, c) => columnLetter(c) === writing.word.trim());
  // A cell cannot use itself, but it can be the total of what is above it.
  const inTotal = isInTotal(before.slice(0, before.length - writing.word.length));
  const columns = table.rows[0].flatMap((name, c) =>
    (c !== column || inTotal) && name && fits(name) && !isName(name) ? [{ label: name, note: columnLetter(c), text: columnWord(table, c, row) }] : [],
  );
  const functions = (word ? FUNCTIONS.filter((f) => f.name.startsWith(word)) : FUNCTIONS.slice(0, FIRST_FUNCTIONS)).map((f) => ({ label: `${f.name}( )`, note: f.note, text: `${f.name}(` }));
  if (inTotal) columns.sort((a, b) => Number(b.note === columnLetter(column)) - Number(a.note === columnLetter(column)));
  const others = tables.flatMap((_, i) => (i !== at && fits(tableTitle(tables, i)) ? [{ label: tableTitle(tables, i), note: "Table", text: tableWord(tables, i) }] : []));
  // All at once would hide the rest: they come with the first letter.
  const notes = word ? (among.notes?.list?.(among.path ?? "") ?? []).filter((name) => fits(name.split("/").at(-1)!) || fits(name)).slice(0, MOST_NOTES).map((name) => ({ label: name, note: "Note", text: noteWord(name) })) : [];
  return { word: writing.word, choices: [...columns, ...others, ...functions, ...notes], isWhole: !word || isLetter || table.rows[0].some(isName) };
}

export interface FormulaHelp {
  /** Shows what fits to a cell, or nothing. */
  update: (cell: HTMLElement, among: Among, row: number, column: number, before: string) => void;
  close: () => void;
  /** Whether the key was for the list. */
  onKey: (key: string) => boolean;
}

/** @param put Writes the choice in place of the word, which is the end of what is before the cursor. */
export function formulaHelp(dom: HTMLElement, put: (word: string, text: string) => void): FormulaHelp {
  const box = document.createElement("div");
  box.className = "formula-help";
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", "Columns, tables, notes and functions");
  let shown: { word: string; choices: Choice[] } | null = null;
  let active = -1;

  const mark = (next: number) => {
    active = next;
    [...box.children].forEach((el, i) => {
      el.setAttribute("aria-selected", String(i === active));
      if (i === active) el.scrollIntoView({ block: "nearest" });
    });
  };
  const close = () => {
    shown = null;
    box.remove();
  };
  const choose = (at: number) => {
    if (!shown) return;
    const { word, choices } = shown;
    close();
    put(word, choices[at].text);
  };
  // The cell keeps the focus, and a phone its keyboard.
  box.addEventListener("mousedown", (e) => (e.preventDefault(), e.stopPropagation()));
  box.addEventListener("click", (e) => {
    e.stopPropagation();
    const at = [...box.children].indexOf((e.target as Element).closest("[role=option]")!);
    if (at >= 0) choose(at);
  });

  return {
    close,
    update(cell, among, row, column, before) {
      const found = choicesFor(among, row, column, before);
      if (!found?.choices.length) return close();
      shown = found;
      box.replaceChildren(
        ...found.choices.map(({ label, note }) => {
          const line = document.createElement("div");
          line.setAttribute("role", "option");
          const name = document.createElement("span");
          name.textContent = label;
          name.dir = "auto";
          const about = document.createElement("small");
          about.textContent = note;
          line.append(name, about);
          return line;
        }),
      );
      if (!box.isConnected) dom.append(box);
      const [outer, inner] = [dom.getBoundingClientRect(), cell.getBoundingClientRect()];
      const bottom = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
      const isAbove = inner.bottom + box.offsetHeight + 8 > bottom && inner.top > box.offsetHeight + 60;
      // It may be wider than what is left of the screen beside the cell.
      const left = Math.min(inner.left, window.innerWidth - box.offsetWidth - 8);
      Object.assign(box.style, { left: `${Math.max(8, left) - outer.left}px`, top: `${(isAbove ? inner.top - box.offsetHeight - 4 : inner.bottom + 4) - outer.top}px` });
      mark(found.isWhole ? -1 : 0);
    },
    onKey(key) {
      if (!shown) return false;
      const { length } = shown.choices;
      if (key === "ArrowDown") mark((active + 1) % length);
      else if (key === "ArrowUp") mark((Math.max(active, 0) + length - 1) % length);
      else if (key === "Escape") close();
      else if ((key === "Enter" || key === "Tab") && active >= 0) choose(active);
      else return false;
      return true;
    },
  };
}
