"use client";

// Screen size class: phones get both sidebars as slide-over drawers, tablets the right one.

import { useSyncExternalStore } from "react";

export type Screen = "phone" | "tablet" | "desktop";

const PHONE = "(max-width: 700px)";
const TABLET = "(max-width: 1100px)";

function current(): Screen {
  if (window.matchMedia(PHONE).matches) return "phone";
  if (window.matchMedia(TABLET).matches) return "tablet";
  return "desktop";
}

function subscribe(onChange: () => void) {
  const queries = [window.matchMedia(PHONE), window.matchMedia(TABLET)];
  for (const q of queries) q.addEventListener("change", onChange);
  return () => {
    for (const q of queries) q.removeEventListener("change", onChange);
  };
}

export function useScreen(): Screen {
  return useSyncExternalStore(subscribe, current, () => "desktop");
}
