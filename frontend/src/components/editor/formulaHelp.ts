// The list below a cell in which a formula is written: the columns of the table, and what can be done with them.

import { columnLetter, columnWord, FUNCTIONS, writingAt } from "@/lib/formulas";
import type { Table } from "@/lib/tables";

interface Choice {
  label: string;
  note: string;
  /** What is put into the formula. */
  text: string;
}

const FIRST_FUNCTIONS = 5;
const IN_TOTAL = /(?:^|[^\p{L}])(?:sum|total|avg|average|mean|min|max|count)\s*\([^()]*$/iu;

/** What fits to the text before the cursor. The first one is chosen as long as the word is not one already. */
export function choicesFor(table: Table, row: number, column: number, before: string): { word: string; choices: Choice[]; isWhole: boolean } | null {
  const writing = writingAt(before);
  if (!writing || (!writing.word && !writing.wantsValue)) return null;
  const word = writing.word.replace(/^\[/, "").trimStart().toLowerCase();
  const fits = (name: string) => name.toLowerCase().split(" ").some((_, i, words) => words.slice(i).join(" ").startsWith(word));
  const isName = (name: string) => name.trim().toLowerCase() === word.trim();
  // A cell cannot use itself, but it can be the total of what is above it.
  const inTotal = IN_TOTAL.test(before.slice(0, before.length - writing.word.length));
  const columns = table.rows[0].flatMap((name, c) =>
    (c !== column || inTotal) && name && fits(name) && !isName(name) ? [{ label: name, note: columnLetter(c), text: columnWord(table, c, row) }] : [],
  );
  const functions = (word ? FUNCTIONS.filter((f) => f.name.startsWith(word)) : FUNCTIONS.slice(0, FIRST_FUNCTIONS)).map((f) => ({ label: `${f.name}( )`, note: f.note, text: `${f.name}(` }));
  if (inTotal) columns.sort((a, b) => Number(b.note === columnLetter(column)) - Number(a.note === columnLetter(column)));
  return { word: writing.word, choices: [...columns, ...functions], isWhole: !word || table.rows[0].some(isName) };
}

export interface FormulaHelp {
  /** Shows what fits to a cell, or nothing. */
  update: (cell: HTMLElement, table: Table, row: number, column: number, before: string) => void;
  close: () => void;
  /** Whether the key was for the list. */
  onKey: (key: string) => boolean;
}

/** @param put Writes the choice in place of the word, which is the end of what is before the cursor. */
export function formulaHelp(dom: HTMLElement, put: (word: string, text: string) => void): FormulaHelp {
  const box = document.createElement("div");
  box.className = "formula-help";
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", "Columns and functions");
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
    update(cell, table, row, column, before) {
      const found = choicesFor(table, row, column, before);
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
