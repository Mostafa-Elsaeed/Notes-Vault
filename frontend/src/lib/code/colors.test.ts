import { expect, it } from "vitest";
import { colorCode } from "./colors";

const render = (html: string) => {
  const el = document.createElement("div");
  el.innerHTML = html;
  document.body.append(el);
  return el;
};

it("colours code without changing its text", async () => {
  const code = 'def a():\n    return "<b>x</b>"\n\n';
  const el = render(`<pre><code class="language-python"></code></pre>`);
  el.querySelector("code")!.textContent = code;
  await colorCode(el, false);
  expect(el.querySelector("code")!.textContent).toBe(code);
  expect(el.querySelector(".cm-keyword")?.textContent).toBe("def");
  expect(el.querySelector("b")).toBeNull();
  expect(el.querySelector("pre")!.dataset.language).toBe("Python");
});

it("finds the language of a block without one, when that is on", async () => {
  const html = "<pre><code>SELECT *\nFROM users\nWHERE id = 1;</code></pre>";
  const off = render(html);
  await colorCode(off, false);
  expect(off.innerHTML).toBe(html);
  const on = render(html);
  await colorCode(on, true);
  expect(on.querySelector("pre")!.dataset.language).toBe("SQL");
  expect(on.querySelectorAll(".cm-keyword").length).toBeGreaterThan(2);
});

it("knows C#, and leaves unknown languages alone", async () => {
  const el = render(`<pre><code class="language-csharp">public class A { }</code></pre><pre><code class="language-mermaid">graph TD</code></pre>`);
  await colorCode(el, true);
  expect(el.querySelector("pre")!.dataset.language).toBe("C#");
  expect(el.querySelectorAll("pre")[1].innerHTML).toBe('<code class="language-mermaid">graph TD</code>');
});
