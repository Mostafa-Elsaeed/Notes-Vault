import type { PublicFile } from "./api";
import { isBoard } from "./board/file";
import { basename, isMarkdown, key, parentOf, stem } from "./vault/paths";

/** A shared folder as visitors browse it. */
export interface PublicTree {
  name: string;
  /** From the shared folder on; empty for that one itself. */
  path: string;
  folders: PublicTree[];
  files: PublicFile[];
}

const compare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

export function publicTree(files: PublicFile[]): PublicTree {
  const root: PublicTree = { name: "", path: "", folders: [], files: [] };
  const known = new Map([["", root]]);
  const folderAt = (path: string): PublicTree => {
    const found = known.get(key(path));
    if (found) return found;
    const folder: PublicTree = { name: basename(path), path, folders: [], files: [] };
    known.set(key(path), folder);
    folderAt(parentOf(path)).folders.push(folder);
    return folder;
  };
  for (const file of files) folderAt(parentOf(file.path)).files.push(file);
  for (const folder of known.values()) {
    folder.folders.sort((a, b) => compare(a.name, b.name));
    folder.files.sort((a, b) => compare(basename(a.path), basename(b.path)));
  }
  return root;
}

/** How a file is called in the list. */
export const publicName = (path: string) => (isMarkdown(path) || isBoard(path) ? stem(path) : basename(path));

/** The note to begin with: one that is called like the folder or like a first page, or else the first one. */
export function startFile(tree: PublicTree, folderName: string): PublicFile | undefined {
  for (const name of [folderName, "index", "readme", "home"]) {
    const found = tree.files.find((f) => isMarkdown(f.path) && key(stem(f.path)) === key(name));
    if (found) return found;
  }
  const first = (t: PublicTree): PublicFile | undefined => {
    const here = t.files.find((f) => isMarkdown(f.path));
    if (here) return here;
    for (const folder of t.folders) {
      const found = first(folder);
      if (found) return found;
    }
    return undefined;
  };
  return first(tree) ?? tree.files[0];
}
