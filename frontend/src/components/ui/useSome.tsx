"use client";

import { useState } from "react";

const AT_ONCE = 200;

/** The first ones of a long list, and a button for the rest. */
export function useSome<T>(items: T[], atOnce = AT_ONCE) {
  const [all, setAll] = useState(false);
  const more = !all && items.length > atOnce && (
    <button className="tag-view-more" onClick={() => setAll(true)}>
      Show all {items.length}
    </button>
  );
  return { some: all ? items : items.slice(0, atOnce), more };
}
