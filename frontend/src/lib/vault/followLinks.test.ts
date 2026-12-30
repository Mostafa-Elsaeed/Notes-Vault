import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mergeTexts } from "@/lib/merge";
import { FakeServer } from "@/lib/plugins/test/fakeServer";
import { changeLinks } from "./changeLinks";
import { renameWithLinks } from "./followLinks";
import { saveNote } from "./live";
import { SaveQueue } from "./SaveQueue";
import { VaultStore } from "./VaultStore";

let server: FakeServer;
beforeEach(() => {
  server = new FakeServer();
  server.install();
});
afterEach(() => vi.unstubAllGlobals());

async function renamed(files: Record<string, string>, from: string, to: string, isTask?: (path: string) => boolean) {
  for (const [path, text] of Object.entries(files)) server.put(path, text);
  const vault = new VaultStore("v1", "Test");
  await vault.load();
  const saves = new SaveQueue((path, content) => saveNote(vault, path, content, mergeTexts), () => {}, 10_000);
  const result = await renameWithLinks(vault, saves, from, to, isTask);
  return { ...result, text: (path: string) => vault.cachedRead(path) };
}

it("changes only the targets of links", () => {
  const to = (path: string) => (path === "A" || path === "A.md" ? "My (B)" : null);
  expect(changeLinks("[[A]] ![[A#Top|a $& b]] [[C]] A `[[A]]`\n[x](A.md#Top) [[A]]\n```\n[[A]]\n```", to)).toBe(
    "[[My (B)]] ![[My (B)#Top|a $& b]] [[C]] A `[[A]]`\n[x](My%20%28B%29#Top) [[My (B)]]\n```\n[[A]]\n```",
  );
  expect(changeLinks("a\r\n[[A]]\r\n", to)).toBe("a\r\n[[My (B)]]\r\n");
});

it("lets links follow a note", async () => {
  const { changed, text } = await renamed({ "A.md": "[[A#Top]]", "B.md": "[[A]] and [[Gone]]", "Trips/C.md": "[a](A.md)", "D.md": "nothing" }, "A.md", "New.md");
  expect(changed).toBe(3);
  expect(["New.md", "B.md", "Trips/C.md", "D.md"].map(text)).toEqual(["[[New#Top]]", "[[New]] and [[Gone]]", "[a](New.md)", "nothing"]);
});

it("leaves links that still lead there", async () => {
  const { changed, text } = await renamed({ "A.md": "", "B.md": "[[A]]", "Trips/x.md": "" }, "A.md", "Trips/A.md");
  expect([changed, text("B.md")]).toEqual([0, "[[A]]"]);
});

it("follows a folder with everything in it", async () => {
  const { text } = await renamed({ "Trips/A.md": "[[Trips/B]]", "Trips/B.md": "", "C.md": "[[Trips/A|there]] [[B]]" }, "Trips", "Travel/Old");
  expect([text("Travel/Old/A.md"), text("C.md")]).toEqual(["[[B]]", "[[A|there]] [[B]]"]);
});

it("does not let a link go to another note with the new name", async () => {
  const { text } = await renamed({ "One/A.md": "", "Two/Long/B.md": "", "C.md": "[[B]] [[A]]" }, "One/A.md", "B.md");
  expect(text("C.md")).toBe("[[Two/Long/B]] [[B]]");
});

it("leaves the lines that show a task to the lists", async () => {
  const { text } = await renamed({ "Tasks/Call.md": "", "L.md": "- [ ] [[Tasks/Call|Call]]\nsee [[Tasks/Call]]" }, "Tasks/Call.md", "Tasks/Ring.md", (path) => path.startsWith("Tasks/"));
  expect(text("L.md")).toBe("- [ ] [[Tasks/Call|Call]]\nsee [[Ring]]");
});

it("lets formulas follow a note whose tables they use", async () => {
  const table = (formula: string) => `| A | B |\n|---|---|\n| [[Cards]] | ${formula} |`;
  const { changed, text } = await renamed({ "Cards.md": table("1").replace("[[Cards]]", ""), "B.md": table("=[Cards].[Cards]!A2+Cards.Table1!B2"), "C.md": table("[Cards].x!A1").replace("[[Cards]]", "") }, "Cards.md", "My cards.md");
  expect(changed).toBe(1);
  expect(text("B.md")).toBe(table("=[My cards].[Cards]!A2+[My cards].Table1!B2").replace("[[Cards]]", "[[My cards]]"));
  expect(text("C.md")).toContain("[Cards].x!A1");
});

it("cards on a whiteboard follow, too", async () => {
  const board = `{"elements":[{"id":"a","type":"rectangle","version":1,"versionNonce":1,"link":"[[Old]]"}]}`;
  const { changed, text } = await renamed({ "Old.md": "", "Plan.excalidraw": board, "Empty.excalidraw": "", "Broken.excalidraw": "{" }, "Old.md", "New.md");
  expect(changed).toBe(1);
  expect(text("Plan.excalidraw")).toContain('"link":"[[New]]"');
  expect(text("Broken.excalidraw")).toBe("{");
});
