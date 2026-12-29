// The icons of folders. They are kept in a file of the vault, by the path of the folder, so all devices show the same ones.

import { changeSettings, parseSettings } from "./vault/edit";
import { isSameOrInside, key } from "./vault/paths";
import type { VaultStore } from "./vault/VaultStore";

export const FOLDER_ICONS = ".obsidian/quanta-icons.json";

/** Paths, as keys, with the names of their icons. */
export type FolderIcons = Record<string, string>;

export const parseIcons = (text: string): FolderIcons =>
  Object.fromEntries(Object.entries(parseSettings(text)).filter((entry): entry is [string, string] => typeof entry[1] === "string"));

export const iconAt = (icons: FolderIcons, path: string): string | undefined => (Object.hasOwn(icons, key(path)) ? icons[key(path)] : undefined);

/** @param icon Null takes it away. */
export const saveIcon = (vault: VaultStore, path: string, icon: string | null) =>
  changeSettings(vault, FOLDER_ICONS, (text) => {
    const others = Object.entries(parseIcons(text)).filter(([p]) => p !== key(path));
    return Object.fromEntries(icon === null ? others : [...others, [key(path), icon]]);
  });

/** After a folder got another name or place: its icon, and those of the folders in it, go along. */
export async function moveIcons(vault: VaultStore, from: string, to: string) {
  if (!vault.exists(FOLDER_ICONS)) return;
  await changeSettings(vault, FOLDER_ICONS, (text) => {
    const icons = Object.entries(parseIcons(text));
    if (!icons.some(([path]) => isSameOrInside(path, from))) return null;
    // What was at the new place before is gone, and so is its icon.
    const stay = icons.filter(([path]) => isSameOrInside(path, from) || !isSameOrInside(path, to));
    return Object.fromEntries(stay.map(([path, icon]) => [isSameOrInside(path, from) ? key(to + path.slice(from.length)) : path, icon]));
  });
}
