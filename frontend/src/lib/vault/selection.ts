// Which files and folders are picked in the file list.

import { isSameOrInside, key } from "./paths";

export interface Selection {
  paths: string[];
  /** Where a range starts: what was clicked last without Shift. */
  anchor: string | null;
}

export const NOTHING: Selection = { paths: [], anchor: null };

export const isPicked = (selection: Selection, path: string) => selection.paths.some((p) => key(p) === key(path));

/** One more, or one less. */
export const togglePath = (selection: Selection, path: string): Selection => ({
  paths: isPicked(selection, path) ? selection.paths.filter((p) => key(p) !== key(path)) : [...selection.paths, path],
  anchor: path,
});

/** Everything between the start and this one, in the order of the list. `add` keeps what was picked before. */
export function rangeTo(selection: Selection, path: string, list: string[], add = false): Selection {
  const at = (p: string | null) => (p === null ? -1 : list.findIndex((x) => key(x) === key(p)));
  const to = at(path);
  // The start may be in a folder that was closed since.
  const from = at(selection.anchor) < 0 ? to : at(selection.anchor);
  const range = list.slice(Math.min(from, to), Math.max(from, to) + 1);
  const before = add ? selection.paths.filter((p) => !range.some((r) => key(r) === key(p))) : [];
  return { paths: [...before, ...range], anchor: list[from] ?? path };
}

/** Without what is in a picked folder: it goes where the folder goes. */
export const outermost = (paths: string[]) => paths.filter((p) => !paths.some((other) => key(other) !== key(p) && isSameOrInside(p, other)));
