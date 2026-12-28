import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";
import { publicTree, startFile } from "./publicTree";
import { publicVault } from "./publicVault";

const files = (...paths: string[]) => paths.map((path) => ({ id: `id-${path}`, path, modifiedAt: 0 }));

describe("a shared folder", () => {
  it("becomes a tree in the order people expect", () => {
    const tree = publicTree(files("Note 10.md", "note 2.md", "B/x.md", "a/Deep/y.md", "a/z.pdf"));
    expect(tree.files.map((f) => f.path)).toEqual(["note 2.md", "Note 10.md"]);
    expect(tree.folders.map((f) => f.path)).toEqual(["a", "B"]);
    expect(tree.folders[0].folders[0].files[0].path).toBe("a/Deep/y.md");
  });

  it("begins with its first page", () => {
    const start = (name: string, ...paths: string[]) => startFile(publicTree(files(...paths)), name)?.path;
    expect(start("Trip", "A.md", "README.md", "trip.md")).toBe("trip.md");
    expect(start("Trip", "A.md", "README.md")).toBe("README.md");
    expect(start("Trip", "b.pdf", "Sub/A.md")).toBe("Sub/A.md");
    expect(start("Trip", "b.pdf")).toBe("b.pdf");
    expect(start("Trip")).toBeUndefined();
  });

  it("has links between its notes, and only text for the others", () => {
    const el = document.createElement("div");
    const vault = publicVault({}, { files: files("Plan.md", "a b.mp3"), links: { Plan: "id-Plan.md", "Plan.md": "id-Plan.md", "a b.mp3": "id-a b.mp3" }, fileUrl: (id) => `/files/${id}` });
    el.innerHTML = renderMarkdown("[[Plan|the plan]] [m](Plan.md) ![[Plan]] [[Secret]] [s](Secret.md) ![[a b.mp3]] #tag", "", vault);
    expect([...el.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["the plan", "#id-Plan.md"],
      ["m", "#id-Plan.md"],
      ["Plan", "#id-Plan.md"],
    ]);
    expect([...el.querySelectorAll(".private-link")].map((x) => x.textContent)).toEqual(["Secret", "s"]);
    expect(el.querySelector("audio")?.getAttribute("src")).toBe("/files/id-a b.mp3");
  });
});
