"use client";

// All shortcuts at once, for as long as Alt is held down.

import { useEffect, useRef, useState } from "react";
import { useFeature } from "@/lib/features";
import { onHoldAlt } from "@/lib/holdKey";
import { useSettings } from "@/lib/settings";
import { isBrowserKey, joinLabels, keyLabel, keysOf, mainKey } from "@/lib/shortcuts";
import { groupCommands } from "./commandGroups";
import { useChanged } from "./useShortcuts";
import { type Command, useWorkspace } from "./WorkspaceContext";

/** Commands that only differ in the side or the number take one line. */
const FAMILIES: [RegExp, string][] = [
  [/^tiles:go-/, "Go to another tile"],
  [/^tiles:move-/, "Swap with another tile"],
  [/^tiles:desk-/, "Go to a workspace"],
  [/^tiles:send-/, "Take the tile there"],
  [/^editor:heading-[1-6]$/, "Heading 1 to 6"],
];
/** What the heading above, or the rest of the name, says already. */
const shortName = (name: string) => name.replace(/^(?:Text|Tiles|Command palette|Quick switcher|Search): /, "");

interface Row {
  name: string;
  keys: string[];
  /** Whether it does something at this moment. */
  now: boolean;
}

function rowsOf(commands: Command[], changed: ReturnType<typeof useChanged>): Row[] {
  const rows = new Map<string, Row>();
  for (const c of commands) {
    if (c.available && !c.available()) continue;
    const all = keysOf(c, changed);
    if (all.length === 0) continue;
    const now = !c.when || c.when();
    const family = FAMILIES.find(([is]) => is.test(c.id))?.[1];
    if (family) {
      const row = rows.get(family) ?? { name: family, keys: [], now };
      row.keys.push(keyLabel(mainKey(all)!));
      rows.set(family, row);
    } else {
      const usable = all.filter((k) => !isBrowserKey(k));
      rows.set(c.id, { name: shortName(c.name), keys: (usable.length ? usable : all).map(keyLabel), now });
    }
  }
  return [...rows.values()].map((r) => (FAMILIES.some(([, name]) => name === r.name) ? { ...r, keys: [joinLabels(r.keys)] } : r));
}

export function CheatSheet() {
  const on = useFeature("shortcuts");
  const { cheatSheet } = useSettings();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!on || !cheatSheet) return;
    const stop = onHoldAlt(() => !document.querySelector(".modal-container, .menu, .prompt"), setShown);
    return () => {
      stop();
      setShown(false);
    };
  }, [on, cheatSheet]);
  return shown ? <Sheet /> : null;
}

function Sheet() {
  const { commands } = useWorkspace();
  const changed = useChanged();
  const box = useRef<HTMLDivElement>(null);
  // As it was when Alt was pressed: the cursor is still in the note.
  const [groups] = useState(() => groupCommands(commands).flatMap(({ name, items }) => {
    const rows = rowsOf(items, changed);
    return rows.length ? [{ name, rows }] : [];
  }));

  useEffect(() => {
    // With Alt, some browsers go through the history with the wheel.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      box.current?.scrollBy(0, e.deltaY || e.deltaX);
    };
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => window.removeEventListener("wheel", onWheel, { capture: true });
  }, []);

  return (
    <div className="cheat-sheet" role="region" aria-label="Keyboard shortcuts">
      <div className="cheat-sheet-box" ref={box}>
        <div className="cheat-sheet-groups">
          {groups.map(({ name, rows }) => (
            <section key={name}>
              <h3>{name}</h3>
              <dl>
                {rows.map((row) => (
                  <div key={row.name} className={row.now ? undefined : "is-off"}>
                    <dt>{row.name}</dt>
                    <dd>
                      {row.keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p>
          Let go of Alt to close. Pale ones do nothing at this moment.
        </p>
      </div>
    </div>
  );
}
