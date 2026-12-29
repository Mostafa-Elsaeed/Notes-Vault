// The colour of each list. It is kept in the vault, so all devices show the same one.

import { readSettings } from "@/lib/vault/edit";
import { key } from "@/lib/vault/paths";
import type { VaultStore } from "@/lib/vault/VaultStore";

export const LIST_SETTINGS = ".obsidian/quanta-lists.json";
export const COLOURS = ["purple", "blue", "green", "yellow", "orange", "red", "pink", "cyan"] as const;
export type Colour = (typeof COLOURS)[number];
type Chosen = Record<string, Colour>;

export function chosenColours(text: string): Chosen {
  try {
    const { colours } = JSON.parse(text) as { colours?: Record<string, unknown> };
    return Object.fromEntries(Object.entries(colours ?? {}).filter((c): c is [string, Colour] => COLOURS.includes(c[1] as Colour)));
  } catch {
    return {};
  }
}

/** The chosen colour, or one that is worked out from the name, so that a new list has one, too. */
export function colourOf(list: string, chosen: Chosen): Colour {
  const name = key(list);
  if (Object.hasOwn(chosen, name)) return chosen[name];
  let sum = 0;
  for (const c of name) sum = (sum * 31 + c.codePointAt(0)!) % 9973;
  return COLOURS[sum % COLOURS.length];
}

/** @param before The name it had until now. */
export async function saveColour(vault: VaultStore, list: string, colour: Colour, before = list) {
  const text = await readSettings(vault, LIST_SETTINGS);
  const colours = { ...chosenColours(text) };
  delete colours[key(before)];
  colours[key(list)] = colour;
  const next = JSON.stringify({ colours }, null, 2);
  if (!vault.exists(LIST_SETTINGS)) await vault.create(LIST_SETTINGS, next);
  else if (next !== text) await vault.modify(LIST_SETTINGS, next);
}
