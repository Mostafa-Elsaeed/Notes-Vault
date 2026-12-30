// The colour of each list. It is kept in the vault, so all devices show the same one.

import { key } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";
import { changeTaskSettings, parseTaskSettings } from "./settings";

export const COLOURS = ["purple", "blue", "green", "yellow", "orange", "red", "pink", "cyan"] as const;
export type Colour = (typeof COLOURS)[number];
type Chosen = Record<string, Colour>;

export const chosenColours = (text: string): Chosen =>
  Object.fromEntries(Object.entries(parseTaskSettings(text).colours ?? {}).filter((c): c is [string, Colour] => COLOURS.includes(c[1] as Colour)));

/** The chosen colour, or one that is worked out from the name, so that a new list has one, too. */
export function colourOf(list: string, chosen: Chosen): Colour {
  const name = key(list);
  if (Object.hasOwn(chosen, name)) return chosen[name];
  let sum = 0;
  for (const c of name) sum = (sum * 31 + c.codePointAt(0)!) % 9973;
  return COLOURS[sum % COLOURS.length];
}

/** @param before The name it had until now. */
export const saveColour = (vault: VaultStore, list: string, colour: Colour, before = list) =>
  changeTaskSettings(vault, (was) => {
    const others = Object.fromEntries(Object.entries(was.colours ?? {}).filter(([name]) => name !== key(before)));
    return { ...was, colours: { ...others, [key(list)]: colour } };
  });
