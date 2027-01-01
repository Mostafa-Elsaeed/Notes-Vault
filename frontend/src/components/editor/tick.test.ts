import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tickRepeating } from "./tick";

beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 29, 12, 0) }));
afterEach(() => void vi.useRealTimers());

const tick = (doc: string) => {
  const view = new EditorView({ doc });
  return { isDone: tickRepeating(view, view.state.doc.length), text: view.state.doc.toString() };
};

it("brings back a task that repeats, whichever way that is written", () => {
  expect(tick("- [ ] Swim @Date:29/12/2026, *Repeat:every 2 days")).toEqual({ isDone: true, text: "- [ ] Swim @Date:31/12/2026, *Repeat:every 2 days\n- [x] Swim @Date:29/12/2026, @Done:29/12/2026" });
  expect(tick("- [ ] Swim 🔁 every 2 days 📅 2026-12-29").text).toBe("- [ ] Swim 🔁 every 2 days 📅 2026-12-31\n- [x] Swim 📅 2026-12-29 ✅ 2026-12-29");
});

it("leaves other tasks to be ticked only", () => {
  for (const text of ["- [ ] Swim @Date:29/12/2026", "- [x] Swim *Repeat:every day", "Swim *Repeat:every day"]) expect(tick(text), text).toEqual({ isDone: false, text });
});
