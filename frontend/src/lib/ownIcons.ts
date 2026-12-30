// Other icons for the app, on this device: a name, or an own picture. Without one, an icon is as it always was.

import { useSyncExternalStore } from "react";
import { isOn, subscribeFeatures } from "./features";
import { getSettings, subscribeSettings, updateSettings } from "./settings";

/** By the id of the icon in components/ui/appIcons. */
export type OwnIcons = Record<string, string>;

const PICTURE = "data:image/png;base64,";
/** A picture of one colour follows the colour of the text, as the usual icons do. */
const ONE_COLOUR = "tint:";
export function pictureOf(value: string): { href: string; isTinted: boolean } | null {
  const isTinted = value.startsWith(ONE_COLOUR);
  const href = isTinted ? value.slice(ONE_COLOUR.length) : value;
  return href.startsWith(PICTURE) ? { href, isTinted } : null;
}

const subscribe = (fn: () => void) => {
  const ends = [subscribeSettings(fn), subscribeFeatures(fn)];
  return () => ends.forEach((end) => end());
};
const NONE: OwnIcons = {};
const chosen = () => (isOn("ownIcons") ? getSettings().ownIcons : undefined) ?? NONE;
/** Each icon only follows its own choice. The pages are built with the usual ones. */
export const useOwnIcon = (id: string) => useSyncExternalStore(subscribe, () => (Object.hasOwn(chosen(), id) ? chosen()[id] : undefined), () => undefined);
export const useOwnIcons = () => useSyncExternalStore(subscribe, chosen, () => NONE);

/** @param value Null for the usual one. */
export function withIcon(icons: OwnIcons, id: string, value: string | null): OwnIcons {
  const others = Object.entries(icons).filter(([other]) => other !== id);
  return Object.fromEntries(value === null ? others : [...others, [id, value]]);
}

export function saveOwnIcons(ownIcons: OwnIcons) {
  const before = getSettings().ownIcons;
  try {
    updateSettings({ ownIcons });
  } catch {
    updateSettings({ ownIcons: before });
    throw new Error("There is no more room for pictures on this device. Take one away first.");
  }
}

/** Whether all that can be seen has the same colour. @param pixels Red, green, blue and alpha of each. */
export function isOneColour(pixels: ArrayLike<number>): boolean {
  const least = [255, 255, 255];
  const most = [0, 0, 0];
  let isSeen = false;
  let isClear = false;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) {
      isClear = true;
      continue;
    }
    isSeen = true;
    for (let c = 0; c < 3; c++) {
      least[c] = Math.min(least[c], pixels[i + c]);
      most[c] = Math.max(most[c], pixels[i + c]);
    }
  }
  // Without anything clear around it, it would only be a square.
  return isSeen && isClear && most.every((m, c) => m - least[c] < 40);
}

const SIZE = 96;
const LARGEST = 2 * 1024 * 1024;

/** Makes a small picture of a file. What an SVG could do besides being looked at is gone after that. */
export async function readPicture(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("This is not a picture. Choose an SVG, PNG, JPEG or WebP file.");
  if (file.size > LARGEST) throw new Error("This picture is too large. The most is 2 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const pen = canvas.getContext("2d")!;
    // An SVG can be without a size.
    const [width, height] = [image.naturalWidth || SIZE, image.naturalHeight || SIZE];
    const scale = SIZE / Math.max(width, height);
    pen.drawImage(image, (SIZE - width * scale) / 2, (SIZE - height * scale) / 2, width * scale, height * scale);
    const isTinted = isOneColour(pen.getImageData(0, 0, SIZE, SIZE).data);
    return `${isTinted ? ONE_COLOUR : ""}${canvas.toDataURL("image/png")}`;
  } catch {
    throw new Error("This picture could not be read.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
