// Formulas about a table in another note go along when its rows or columns change: "=[Note1].[Cards]!C5" stays about the same cell.

import { followInFormula, isFormula, type Moves } from "@/lib/formulas";
import { notesIn, notesOf } from "@/lib/otherNotes";
import type { Notes } from "@/lib/tableNames";
import { changeCells, type Table } from "@/lib/tables";
import { editNote } from "./edit";
import { key } from "./paths";
import type { SaveQueue } from "./SaveQueue";
import type { VaultStore } from "./VaultStore";

/** Rows or columns of a table that were added, deleted or moved. */
export interface CellsMoved {
  /** All tables of the note before that, and which of them it was. */
  tables: Table[];
  at: number;
  moves: Moves;
  /** This takes back another change. */
  undoes?: CellsMoved;
}

const inverse = (move: ((at: number) => number | null) | undefined, size: number) => {
  if (!move) return undefined;
  const from = new Map(Array.from({ length: size }, (_, at) => [move(at), at]));
  return (at: number) => from.get(at) ?? null;
};

/** What undoing a change does. Undoing that is the change again. */
export function takenBack(moved: CellsMoved, tables: Table[]): CellsMoved {
  if (moved.undoes) return moved.undoes;
  const { rows, align } = moved.tables[moved.at];
  return { tables, at: moved.at, moves: { row: inverse(moved.moves.row, rows.length), column: inverse(moved.moves.column, align.length) }, undoes: moved };
}

/** Most new rows are the last one. When a deleted last one comes back, nothing moves, but formulas about it have to come back, too. */
function movesNothing({ tables, at, moves, undoes }: CellsMoved) {
  if (undoes) return false;
  const stays = (move: ((at: number) => number | null) | undefined, size: number) => !move || Array.from({ length: size }, (_, n) => n).every((n) => move(n) === n);
  return stays(moves.row, tables[at].rows.length) && stays(moves.column, tables[at].align.length);
}

/** What was written for a change. A cell that was deleted is gone from the formulas, so only the old text can bring it back. */
const written = new WeakMap<CellsMoved, { path: string; before: string; after: string }[]>();
/** One after the other: each begins with what the one before has written. */
let last: Promise<unknown> = Promise.resolve();

async function follow(vault: VaultStore, saves: SaveQueue, path: string, moved: CellsMoved): Promise<string[]> {
  const known = notesOf(vault);
  /** The note as it was before the change, by its name in another one. */
  const find: Notes["find"] = (name, from) => {
    const note = known.find(name, from);
    return typeof note !== "string" && key(note.path) === key(path) ? { path, tables: moved.tables } : "Another note";
  };
  const isAboutIt = (from: string) => notesIn(vault.cachedRead(from) ?? "").some((name) => typeof find(name, from) !== "string");
  const before = moved.undoes && written.get(moved.undoes);
  const now: { path: string; before: string; after: string }[] = [];
  const failed: string[] = [];
  const others = vault.getMarkdownFiles().filter((e) => key(e.path) !== key(path) && !vault.isClosed(e.path));
  for (const { path: from } of others) {
    const wrote = before?.find((w) => w.path === from);
    if (!wrote && !isAboutIt(from)) continue;
    const changed = { path, table: moved.tables[moved.at], at: moved.at };
    const inCell = (cell: string) => {
      const formula = cell.trimStart();
      return isFormula(formula) ? cell.slice(0, cell.length - formula.length) + followInFormula(formula, { path: from, notes: { find } }, changed, moved.moves) : cell;
    };
    try {
      await editNote(vault, saves, from, (text) => {
        const next = wrote?.after === text ? wrote.before : changeCells(text, inCell);
        if (next === text) return null;
        now.push({ path: from, before: text, after: next });
        return next;
      });
    } catch {
      // The others still get theirs.
      failed.push(from);
    }
  }
  written.set(moved, now);
  return failed;
}

/** @returns The notes that could not be changed. */
export function followCellsElsewhere(vault: VaultStore, saves: SaveQueue, path: string, moved: CellsMoved): Promise<string[]> {
  if (movesNothing(moved)) return Promise.resolve([]);
  const work = last.then(() => follow(vault, saves, path, moved));
  last = work.catch(() => {});
  return work;
}
