import { type RefObject, useEffect } from "react";

/** Colours the code blocks of a rendered note. `html` is what was rendered; `again` changes when it was put in anew. */
export function useCodeColors(ref: RefObject<HTMLElement | null>, html: string, detect: boolean, again?: unknown) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !html.includes("<pre")) return;
    let current = true;
    // Loaded only for notes with code in them.
    void import("./colors")
      .then(({ colorCode }) => colorCode(el, detect, () => current))
      .catch((error) => console.warn("The code could not be coloured", error));
    return () => {
      current = false;
    };
  }, [ref, html, detect, again]);
}
