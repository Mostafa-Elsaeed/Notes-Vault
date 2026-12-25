import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { type PassageTool, usePassage } from "./Passages";

vi.mock("./WorkspaceContext", () => ({ useWorkspace: () => ({}), takeJump: () => false, wasTaken: () => false }));

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it("a quote is what is selected when the button is pressed, not at the last look", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const page = document.createElement("p");
  page.textContent = "The river rose in the night.";
  const host = document.createElement("div");
  document.body.append(page, host);
  const select = (end: number) => document.getSelection()!.setBaseAndExtent(page.firstChild!, 0, page.firstChild!, end);

  let tool: PassageTool;
  const Reader = () => {
    tool = usePassage(true, () => document.getSelection(), () => ({ root: page }));
    return null;
  };
  const root = createRoot(host);
  await act(async () => root.render(createElement(Reader)));
  select(9);
  await act(async () => vi.advanceTimersByTime(300));
  expect(tool!.read()?.text).toBe("The river");

  select(14);
  expect(tool!.read()?.text).toBe("The river rose");

  // On some devices the tap itself takes the selection away.
  await act(async () => vi.advanceTimersByTime(300));
  document.getSelection()!.removeAllRanges();
  expect(tool!.read()?.text).toBe("The river rose");
  await act(async () => root.unmount());
});
