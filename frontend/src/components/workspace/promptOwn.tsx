"use client";

// Favourites, short names and what is used often, for the quick switcher and the command prompt.

import { ArrowDown, ArrowUp, CornerDownLeft, Star, Type, X } from "@/components/ui/appIcons";
import { useEffect, useState } from "react";
import { useFeature } from "@/lib/features";
import { calledShort, lastUsed, learned, movedFavourite, NOTHING, ownAfterRename, type PromptOwn, shortName, shortNameProblem, typedStore, usedAfterRename, usedStore, weightOf, withFavourite, withShortName, withTyped, withUse } from "@/lib/promptOwn";
import { isHabitList, listRenamed } from "@/lib/tasks/lists";
import { getSettings, updateSettings, useSettings } from "@/lib/settings";
import type { EntryStat } from "@/lib/api";
import type { VaultStore } from "@/lib/vault/VaultStore";
import type { Step, Suggestion } from "./PromptBox";
import { useWorkspace } from "./WorkspaceContext";

/** Enough of the last ones to fill the empty prompt, although some are gone or in another vault. */
const LOOKED_AT = 40;

const save = (prompt: PromptOwn) => updateSettings({ prompt });

/** Files and lists keep their short names and their place in the favourites when they are renamed, on this device or another one. */
export function usePromptFollow(vault: VaultStore, user: string) {
  useEffect(() => {
    const ref = vault.on("rename", (entry: EntryStat, from: string) => {
      const list = listRenamed(vault, from, entry.path);
      for (const renamed of [{ kind: "file" as const, from, to: entry.path }, ...(list ? [{ ...list, kind: isHabitList(list.to) ? ("habits" as const) : ("tasks" as const) }] : [])]) {
        const own = getSettings().prompt ?? NOTHING;
        const next = ownAfterRename(own, vault.id, renamed);
        if (next !== own) save(next);
        const used = usedStore.read(user);
        const nextUsed = usedAfterRename(used, vault.id, renamed);
        if (nextUsed !== used) usedStore.write(user, nextUsed);
      }
    });
    return () => vault.offref(ref);
  }, [vault, user]);
}

/** @param resolve What a key stands for; null when it is gone, or of another vault. */
export function usePromptOwn(resolve: (key: string) => Suggestion | null) {
  const { email } = useWorkspace();
  const settings = useSettings();
  const isOn = useFeature("promptOwn");
  const own = (isOn && settings.prompt) || NOTHING;
  const [opened] = useState(() => Date.now());
  const [kept, setKept] = useState(() => usedStore.read(email));
  const [typed, setTyped] = useState(() => typedStore.read(email));
  const used = isOn ? kept : {};

  const shown = own.favourites.filter((key) => resolve(key));

  const shortNameStep = (key: string, title: string): Step => ({
    title: `Short name of ${title}`,
    placeholder: "A few letters, such as td",
    items: (text) => {
      const name = shortName(text);
      const problem = shortNameProblem(text);
      const before = calledShort(own, name).filter((k) => k !== key).flatMap((k) => resolve(k)?.title ?? []);
      const row = { id: "short name", icon: <Type size={16} />, isChange: true };
      if (!name || problem) return { first: [{ ...row, title: problem ?? "Write a few letters. Typing them finds it at once.", run: () => Promise.resolve(false) }], named: [] };
      return { first: [{ ...row, title: name, note: before.length ? `It was the short name of ${before.join(", ")}` : `For ${title}`, run: () => save(withShortName(own, key, name)) }], named: [] };
    },
  });

  const actionsFor = (key: string, title: string): Suggestion[] => {
    const group = "In this prompt";
    const isFavourite = own.favourites.includes(key);
    const at = shown.indexOf(key);
    const move = (by: -1 | 1) => () => save(movedFavourite(own, key, by, shown));
    return [
      { id: "favourite", title: isFavourite ? "Remove from the favourites" : "Add to the favourites", icon: <Star size={16} />, group, press: "Mod+Shift+F", isChange: true, run: () => save(withFavourite(own, key, !isFavourite)) },
      ...(at > 0 ? [{ id: "favourite up", title: "Move up in the favourites", icon: <ArrowUp size={16} />, group, press: "Mod+Shift+ArrowUp", isChange: true, run: move(-1) }] : []),
      ...(at >= 0 && at < shown.length - 1 ? [{ id: "favourite down", title: "Move down in the favourites", icon: <ArrowDown size={16} />, group, press: "Mod+Shift+ArrowDown", isChange: true, run: move(1) }] : []),
      { id: "name", title: own.names[key] ? "Change its short name…" : "Give it a short name…", icon: <Type size={16} />, group, press: "Mod+Shift+S", step: shortNameStep(key, title) },
      ...(own.names[key] ? [{ id: "no name", title: `Take away the short name ${own.names[key]}`, icon: <X size={16} />, group, isChange: true, run: () => save(withShortName(own, key, "")) }] : []),
    ];
  };

  /** With its short name, and with what can be done with it. */
  const withOwn = (s: Suggestion): Suggestion => {
    const key = s.own;
    if (!isOn || !key) return s;
    const step: Step = s.step ?? { title: s.title, placeholder: "Choose what to do", items: () => ({ named: [{ id: "do", title: "Do it", icon: <CornerDownLeft size={16} />, run: s.run }] }) };
    return {
      ...s,
      short: own.names[key],
      ...(s.into && { into: { ...s.into, own: key } }),
      step: {
        ...step,
        own: key,
        items: (text, quick) => {
          const items = step.items(text, quick);
          return { ...items, named: [...items.named, ...actionsFor(key, s.title)] };
        },
      },
    };
  };
  const rows = (keys: string[]) => keys.flatMap((key) => resolve(key) ?? []).map(withOwn);

  return {
    isOn,
    withOwn,
    favourites: () => rows(shown),
    last: () => rows(lastUsed(used).slice(0, LOOKED_AT)),
    /** What has this text as its short name, and then what was chosen for it before. */
    first: (text: string) => {
      const called = calledShort(own, text);
      return { called: rows(called), learned: rows(learned(used, text, opened).filter((key) => !called.includes(key))) };
    },
    weight: (key: string) => weightOf(used, key, opened),
    use: (key: string | undefined, text: string) => {
      if (!isOn || !key) return;
      const next = withUse(usedStore.read(email), key, text, Date.now());
      usedStore.write(email, next);
      setKept(next);
    },
    /** What was typed before, the last one first. */
    typed: isOn ? typed : [],
    remember: (text: string) => {
      if (!isOn) return;
      const next = withTyped(typedStore.read(email), text);
      typedStore.write(email, next);
      setTyped(next);
    },
  };
}
