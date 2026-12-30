export const CONFIG_DIR = ".obsidian";

export const key = (path: string) => path.toLowerCase();

export function basename(path: string) {
  const i = path.lastIndexOf("/");
  return i < 0 ? path : path.slice(i + 1);
}

export function parentOf(path: string) {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

export function extension(path: string) {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i <= 0 ? "" : name.slice(i + 1).toLowerCase();
}

/** File name without extension, i.e. Obsidian's `TFile.basename`. */
export function stem(path: string) {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i <= 0 ? name : name.slice(0, i);
}

export const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** Hidden like in Obsidian: anything inside a folder (or named) starting with a dot. */
export const isHidden = (path: string) => path.split("/").some((s) => s.startsWith("."));

/** Never shown, not even with the hidden folders: settings, and what a locked folder needs. Taking one away would break something. */
export const isInternal = (path: string) => isSameOrInside(path, CONFIG_DIR) || basename(path) === ".locked.json";

export const isMarkdown = (path: string) => extension(path) === "md";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "bmp", "svg", "webp", "avif"]);
export const isImage = (path: string) => IMAGE_EXTENSIONS.has(extension(path));

const SOUND_EXTENSIONS = new Set(["webm", "m4a", "mp3", "wav", "ogg", "oga", "opus", "aac", "flac", "3gp"]);
export const isSound = (path: string) => SOUND_EXTENSIONS.has(extension(path));

export const isSameOrInside = (path: string, folder: string) =>
  key(path) === key(folder) || key(path).startsWith(key(folder) + "/");

const FORBIDDEN = /[*"\\<>:|?]/;

/** Mirrors the backend's rules so problems show up before a request is made. */
export function validateName(name: string): string | null {
  if (!name.trim()) return "Name cannot be empty.";
  if (name !== name.trim()) return "Name cannot start or end with spaces.";
  if (name.includes("/")) return "Name cannot contain '/'.";
  if (FORBIDDEN.test(name)) return 'Name cannot contain any of * " \\ < > : | ?';
  if (name === "." || name === "..") return "Invalid name.";
  return null;
}
