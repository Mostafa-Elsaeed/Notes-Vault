import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightCode } from "@lezer/highlight";
import { detectLanguage, languageName } from "./detect";
import { highlightStyle } from "./style";

const MAX_LENGTH = 200_000;

/** Colours every code block in `root`. The text stays exactly the same. */
export async function colorCode(root: HTMLElement, detect: boolean, wanted: () => boolean = () => true) {
  await Promise.all(
    [...root.querySelectorAll<HTMLElement>("pre > code")].map(async (el) => {
      const code = el.textContent ?? "";
      const pre = el.parentElement!;
      if (code.length > MAX_LENGTH || el.childElementCount > 0) return;
      const written = /(?:^|\s)language-(\S+)/.exec(el.className)?.[1];
      const id = written ?? (detect ? detectLanguage(code)?.id : undefined);
      if (!id) return;
      const language = LanguageDescription.matchLanguageName(languages, id, !written);
      if (!language) return;
      const { parser } = (await language.load()).language;
      // A plugin may have replaced the block, or the note may have changed.
      if (!wanted() || !el.isConnected || el.textContent !== code) return;

      const out = document.createDocumentFragment();
      highlightCode(
        code,
        parser.parse(code),
        highlightStyle,
        (text, classes) => {
          if (!classes) return out.append(text);
          const span = document.createElement("span");
          span.className = classes;
          span.textContent = text;
          out.append(span);
        },
        () => out.append("\n"),
      );
      el.replaceChildren(out);
      pre.dataset.language = languageName(id) === id ? language.name : languageName(id);
    }),
  );
}
