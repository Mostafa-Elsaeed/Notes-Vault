import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";
import { publicVault } from "./publicVault";

const render = (source: string, images: Record<string, string> = {}) => {
  const el = document.createElement("div");
  el.innerHTML = renderMarkdown(source, "", publicVault(images));
  return el;
};

describe("a note on its public page", () => {
  it("shows links into the vault and tags as plain text", () => {
    const el = render("[[Private/Other|other]] and [local](Other.md) #tag");
    expect(el.querySelectorAll("a")).toHaveLength(0);
    expect(el.textContent).toContain("other and local #tag");
  });

  it("keeps links to web pages", () => {
    expect(render("[site](https://example.com/)").querySelector("a")?.getAttribute("href")).toBe("https://example.com/");
  });

  it("loads only the images the server listed", () => {
    const el = render("![[pic.png|200]] ![x](my%20pic.png) ![[other.png]] ![y](other.png)", { "pic.png": "/i/1", "my pic.png": "/i/2" });
    expect([...el.querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual(["/i/1", "/i/2"]);
  });

  it("does not let visitors tick tasks", () => {
    expect(render("- [ ] todo").querySelector("input")?.disabled).toBe(true);
  });

  it("removes scripts", () => {
    expect(render('<img src=x onerror="alert(1)"><script>alert(1)</script>').innerHTML).not.toMatch(/onerror|script/);
  });
});
