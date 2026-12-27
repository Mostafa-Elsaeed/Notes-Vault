/** Recognises code, and which language it is in, from the text alone. Nothing leaves the browser. */

export interface Detected {
  /** What is written after ```. */
  id: string;
  name: string;
  score: number;
}

type Rule = [pattern: RegExp, weight: number];

const LANGUAGES: { id: string; name: string; rules: Rule[] }[] = [
  {
    id: "python",
    name: "Python",
    rules: [
      [/^\s*(?:async )?def \w+\(.*\)?\s*(?:->.*)?:?\s*$/gm, 5],
      [/^\s*class \w+(?:\([\w., =]*\))?:\s*$/gm, 5],
      [/^from [\w.]+ import [\w*(]/gm, 5],
      [/^import \w[\w.]*(?: as \w+)?(?:, ?\w[\w.]*)*\s*$/gm, 3],
      [/^\s*(?:if|elif|for|while|with|try|except|else|finally)\b[^{};]*:\s*(?:#.*)?$/gm, 2],
      [/^\s*(?:elif\b.*|except\b.*|try|finally):\s*$/gm, 2],
      [/\bself\.\w/g, 2],
      [/\bprint\(/g, 2],
      [/^\s*@\w+(?:\.\w+)*(?:\(.*\))?\s*$/gm, 1],
      [/\b(?:None|True|False)\b/g, 1],
      [/\bf"/g, 2],
      [/__\w+__/g, 3],
      [/\bfor \w+(?:, ?\w+)* in\b/g, 1],
      [/\b(?:range|len|enumerate|input|str|int)\(/g, 1],
      [/^\w+ = [^;]*[^;{,\s]\s*$/gm, 1],
    ],
  },
  {
    id: "csharp",
    name: "C#",
    rules: [
      [/^\s*using (?:static )?[A-Z][\w.]*;/gm, 5],
      [/^\s*namespace [\w.]+\s*[;{]?\s*$/gm, 4],
      [/\bConsole\.(?:Write|Read)\w*\(/g, 5],
      [/\{ ?get;(?: ?(?:private |protected |internal )?(?:set|init);)? ?\}/g, 5],
      [/\b(?:public|private|protected|internal) (?:(?:static|async|override|virtual|sealed|abstract|readonly|partial|required) )*(?:class|record|struct|interface|enum|void|string|int|bool|decimal|double|var|I?[A-Z]\w*(?:<.*?>)?\??) \w+/g, 2],
      [/\bstatic (?:async )?(?:void|int|Task) Main\(/g, 4],
      [/\bvar \w+ = /g, 1],
      [/\bawait \w+[\w.]*Async\(/g, 4],
      [/\basync Task\b/g, 4],
      [/\bstring\??(?:\[\])? \w+/g, 2],
      [/\$"/g, 2],
      [/\bforeach \(/g, 3],
      [/\.(?:Where|Select|ToList|FirstOrDefault|OrderBy|Any)\(/g, 2],
      [/\bnew(?: \w+(?:<.*?>)?)?\(.*\);/g, 1],
      [/^\s*\[\w+(?:\(.*\))?\]\s*$/gm, 2],
    ],
  },
  {
    id: "sql",
    name: "SQL",
    rules: [
      [/^\s*select\b[^;]*?\bfrom\s+[\w["`]/gim, 3],
      [/\bSELECT\b[^;]*?\bFROM\b/g, 3],
      [/\bselect\s+(?:\*|(?:top \d+|distinct)\b|\w+\.\w+)/gi, 2],
      [/\binsert\s+into\s+[\w."[\]`]+\s*(?:\(|values\b|select\b)/gi, 7],
      [/^\s*update\s+[\w."[\]`]+(?:\s+\w+)?\s+set\s+[\w."[\]`]+\s*=/gim, 7],
      [/^\s*delete\s+from\s+[\w."[\]`]+(?:\s+where\b|\s*;)/gim, 7],
      [/^\s*(?:create|alter|drop)\s+(?:or\s+(?:replace|alter)\s+)?(?:unique\s+)?(?:table|view|index|procedure|proc|function|database|schema|trigger)\s+[\w."[\]`]+/gim, 7],
      [/\bwhere\s+(?:not\s+)?[\w."[\]`]+\s*(?:=|<|>|!=|\blike\b|\bin\s*\(|\bis\s+(?:not\s+)?null\b|\bbetween\b)/gi, 3],
      [/\bjoin\s+[\w."[\]`]+(?:\s+(?:as\s+)?\w+)?\s+on\b/gi, 5],
      [/\b(?:ORDER|GROUP|PARTITION) BY\b/g, 3],
      [/\b(?:order|group) by [\w.]+(?:\s+(?:asc|desc))?\s*[,;]?\s*$/gim, 2],
      [/\b(?:VARCHAR|NVARCHAR|PRIMARY KEY|NOT NULL|FOREIGN KEY)\b/gi, 2],
      [/\b(?:COUNT|SUM|AVG|MAX|MIN|COALESCE)\(/g, 1],
      [/^WITH \w+ AS\s*\(/gim, 4],
      [/^\s*DECLARE @\w+/gim, 5],
    ],
  },
  {
    id: "typescript",
    name: "TypeScript",
    rules: [
      [/\b(?:const|let|var) \w+: ?[\w<>[\]{} |]+ =/g, 6],
      [/^\s*(?:export )?interface \w+(?: extends [\w, ]+)? \{\s*$/gm, 4],
      [/^\s*(?:export )?type \w+(?:<.*>)? = /gm, 6],
      [/[(,]\s*\w+\??: ?(?:string|number|boolean|unknown|any|void|\w+\[\])\b/g, 4],
      [/^\s*(?:readonly )?\w+\??: (?:string|number|boolean|unknown|any)(?:\[\])?;/gm, 4],
      [/\)\s*: ?(?:string|number|boolean|void|Promise<.*?>|\w+\[\])\s*(?:=>|\{)/g, 5],
      [/\bas (?:const|string|number|unknown|any)\b/g, 3],
      [/^\s*import (?:type )?.*\bfrom\b\s*["']/gm, 3],
      [/\b(?:const|let) (?:\w+|[[{].*?[\]}]) = /g, 2],
      [/=>/g, 1],
      [/\bconsole\.\w+\(/g, 2],
      [/===|!==/g, 2],
    ],
  },
  {
    id: "javascript",
    name: "JavaScript",
    rules: [
      [/\b(?:const|let) (?:\w+|[[{].*?[\]}]) = /g, 3],
      [/^\s*(?:export (?:default )?)?(?:async )?function\*? ?\w*\([^:]*\)\s*\{/gm, 4],
      [/\bconsole\.\w+\(/g, 5],
      [/^\s*import .*\bfrom\b\s*["']/gm, 4],
      [/\brequire\(["']/g, 4],
      [/\bmodule\.exports\b/g, 5],
      [/=>/g, 1],
      [/===|!==/g, 2],
      [/\b(?:document|window|JSON|Math|Promise|localStorage)\.\w+/g, 2],
      [/\bawait fetch\(/g, 3],
      [/\bvar \w+ = /g, 1],
      [/\.(?:then|map|filter|forEach|addEventListener)\(/g, 1],
    ],
  },
  {
    id: "java",
    name: "Java",
    rules: [
      [/^\s*import (?:static )?(?:java|javax|org|com|io)\.[\w.*]+;/gm, 6],
      [/^\s*package [\w.]+;/gm, 5],
      [/\bSystem\.(?:out|err|in)\b/g, 6],
      [/\bpublic static void main\(String/g, 8],
      [/\b(?:public|private|protected) (?:(?:static|final|abstract|synchronized) )*(?:class|interface|enum|void|int|boolean|String|[A-Z]\w*(?:<.*?>)?) \w+/g, 2],
      [/\b(?:String|boolean|final) \w+/g, 2],
      [/@(?:Override|Autowired|Test|Entity|Service)\b/g, 4],
      [/\b(?:extends|implements|throws) [A-Z]\w+/g, 2],
      [/\bnew (?:ArrayList|HashMap|Scanner)\b/g, 4],
    ],
  },
  {
    id: "kotlin",
    name: "Kotlin",
    rules: [
      [/^\s*(?:(?:private|override|suspend|inline|internal|public) )*fun (?:<.*?> )?[\w.]+\(.*\)/gm, 6],
      [/\bval \w+(?:: ?[\w<>?]+)? = /g, 4],
      [/\bdata class \w+\(/g, 6],
      [/\bprintln\(/g, 1],
      [/\bwhen ?(?:\(.*\))? ?\{/g, 3],
    ],
  },
  {
    id: "swift",
    name: "Swift",
    rules: [
      [/^\s*import (?:SwiftUI|UIKit|Foundation|Combine)\s*$/gm, 7],
      [/^\s*(?:(?:private|public|override|static) )*func \w+\(.*\)(?: (?:async )?(?:throws )?-> [\w[\]?<>]+)? \{/gm, 3],
      [/\b(?:guard|if) let \w+/g, 4],
      [/\bvar body: some View\b/g, 8],
      [/\b(?:let|var) \w+: [A-Z]\w*/g, 2],
    ],
  },
  {
    id: "cpp",
    name: "C++",
    rules: [
      [/^\s*#include <(?:iostream|vector|string|map|memory|algorithm|fstream|sstream|cmath)>/gm, 8],
      [/\bstd::\w+/g, 5],
      [/\busing namespace \w+;/g, 7],
      [/\b(?:cout|cin|cerr) ?(?:<<|>>)/g, 5],
      [/\btemplate ?</g, 5],
      [/^\s*#include [<"][\w./]+[>"]/gm, 3],
      [/^\s*(?:public|private|protected):\s*$/gm, 4],
      [/^\s*(?:int|void|bool|double|auto) \w+\(.*\)\s*\{?\s*$/gm, 2],
      [/\w+::\w+/g, 1],
    ],
  },
  {
    id: "c",
    name: "C",
    rules: [
      [/^\s*#include [<"][\w./]+\.h[>"]/gm, 6],
      [/\b(?:printf|scanf|malloc|free|sizeof|strlen|memcpy)\(/g, 3],
      [/^\s*#(?:define|ifdef|ifndef|endif)\b/gm, 4],
      [/^\s*(?:static )?(?:int|void|char|float|double)\*? \*?\w+\(.*\)\s*\{?\s*$/gm, 2],
      [/\b(?:int|char|float|double) \*?\w+(?:\[\w*\])?(?: = .*)?;/g, 2],
      [/\btypedef struct\b|\bstruct \w+ \{/g, 3],
    ],
  },
  {
    id: "go",
    name: "Go",
    rules: [
      [/^package \w+\s*$/gm, 6],
      [/^func (?:\(\w+ \*?\w+\) )?\w+\(.*\{\s*$/gm, 6],
      [/\b\w+(?:, \w+)* := /g, 3],
      [/\bfmt\.\w+\(/g, 5],
      [/\bif err != nil\b/g, 6],
      [/^type \w+ (?:struct|interface) \{/gm, 6],
      [/^import (?:\(|")/gm, 3],
    ],
  },
  {
    id: "rust",
    name: "Rust",
    rules: [
      [/^\s*(?:pub(?:\(\w+\))? )?(?:async )?fn \w+(?:<.*>)?\(.*/gm, 6],
      [/\blet mut \w+/g, 6],
      [/\b(?:println|format|vec|panic|assert_eq)!/g, 5],
      [/^\s*use (?:std|crate|super|\w+)::[\w:{}, *]+;/gm, 6],
      [/^\s*impl(?:<.*>)? \w+/gm, 5],
      [/&(?:mut|str|self)\b/g, 3],
      [/^\s*#\[\w+(?:\(.*\))?\]/gm, 4],
      [/^\s*let \w+ = /gm, 1],
    ],
  },
  {
    id: "php",
    name: "PHP",
    rules: [
      [/<\?php/g, 15],
      [/^\s*\$\w+ = .*;/gm, 3],
      [/\$\w+->\w+/g, 4],
      [/^\s*echo .*;/gm, 3],
      [/\bfunction \w*\((?:.*\$\w+)/g, 4],
      [/\bforeach ?\(\$/g, 4],
    ],
  },
  {
    id: "ruby",
    name: "Ruby",
    rules: [
      [/^\s*def \w+[?!]?(?:\(.*\))?\s*$/gm, 3],
      [/^\s*end\s*$/gm, 3],
      [/\bputs\b/g, 3],
      [/\bdo \|.*?\|/g, 6],
      [/^\s*require(?:_relative)? ["']/gm, 5],
      [/\battr_(?:accessor|reader|writer)\b/g, 6],
      [/^\s*@\w+ = /gm, 2],
    ],
  },
  {
    id: "powershell",
    name: "PowerShell",
    rules: [
      [/\b(?:Get|Set|New|Remove|Add|Write|Start|Stop|Import|Invoke|Test|Select|Where|ForEach)-[A-Z]\w+/g, 5],
      [/^\s*\$\w+ = [^;]*$/gm, 2],
      [/^\s*param ?\(/gim, 3],
      [/ -(?:eq|ne|like|match|gt|lt) /g, 3],
      [/\$_\b/g, 3],
    ],
  },
  {
    id: "bash",
    name: "Shell",
    rules: [
      [/^#!.*\b(?:ba|z)?sh\b/gm, 15],
      [/^\s*(?:\$ )?(?:sudo|apt|apt-get|brew|npm|npx|yarn|pnpm|pip3?|git|docker|kubectl|curl|wget|chmod|chown|mkdir|ssh|scp|systemctl|dotnet|cargo) +(?:-{1,2}\w|(?:install|run|clone|pull|push|add|commit|checkout|compose|build|update|upgrade|apply|get|restart|enable|start|status|exec|init|new|ps)\b|https?:|[\w.~]*\/)/gm, 4],
      [/^\s*(?:\$ )?sudo [a-z][\w-]* +\S/gm, 5],
      [/^\s*(?:cd|export|echo|source|rm|cp|mv|cat|ls) +[-$"~./\w]*[$"~./=-]/gm, 2],
      [/^\s*if \[\[? .* \]\]?; ?then\b/gm, 6],
      [/^\s*(?:fi|done|esac)\s*$/gm, 4],
      [/\bfor \w+ in .*; ?do\b/g, 5],
      [/\$\{?\w+\}?/g, 1],
      [/\| ?(?:grep|awk|sed|xargs|sort|head|tail|wc)\b/g, 3],
    ],
  },
  {
    id: "html",
    name: "HTML",
    rules: [
      [/<!doctype html/gi, 15],
      [/<(?:html|head|body|div|span|p|a|ul|ol|li|table|tr|td|form|input|button|img|script|style|link|meta|h[1-6]|section|nav|header|footer)(?:\s+[\w-]+(?:="[^"]*")?)*\s*\/?>/gi, 3],
      [/<\/(?:html|head|body|div|span|p|a|ul|ol|table|form|button|script|style|h[1-6]|section|nav|header|footer)>/gi, 3],
    ],
  },
  {
    id: "xml",
    name: "XML",
    rules: [
      [/^\s*<\?xml\b/g, 15],
      [/^\s*<([A-Za-z][\w.:-]*)(?:\s+[\w.:-]+="[^"]*")*\s*>.*<\/\1>\s*$/gm, 2],
      [/^\s*<\/?[A-Za-z][\w.:-]*(?:\s+[\w.:-]+="[^"]*")*\s*\/?>\s*$/gm, 2],
    ],
  },
  {
    id: "css",
    name: "CSS",
    rules: [
      [/^\s*(?:[.#]?[a-z][\w-]*|\*|:root)(?:[\s>+~,:.#[][^{};]*)?\{\s*$/gim, 2],
      [/^\s*(?:color|background|margin|padding|display|font|border|width|height|position|flex|grid|gap|top|left|right|bottom|opacity|transition)(?:-[a-z-]+)?\s*:\s*[^;{}]+;/gm, 4],
      [/^\s*@(?:media|keyframes|import|font-face)\b/gm, 5],
      [/^\s*--[\w-]+\s*:/gm, 4],
    ],
  },
  {
    id: "dockerfile",
    name: "Dockerfile",
    rules: [
      [/^FROM [\w./:-]+(?: AS \w+)?\s*$/gm, 5],
      [/^(?:RUN|COPY|WORKDIR|ENTRYPOINT|CMD|EXPOSE|ENV|ARG) \S/gm, 4],
    ],
  },
  {
    id: "yaml",
    name: "YAML",
    rules: [
      [/^---\s*$/gm, 1],
      [/^(?:apiVersion|kind|services|version|jobs|steps|metadata|spec|on|image):/gm, 3],
      [/^\s*[\w.-]+:\s*$/gm, 2],
      [/^(?: {2,}|\s*- )[\w.-]+: \S/gm, 2],
    ],
  },
  {
    id: "diff",
    name: "Diff",
    rules: [
      [/^diff --git /gm, 12],
      [/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/gm, 10],
    ],
  },
];

const NAMES = new Map([["json", "JSON"], ...LANGUAGES.map((l) => [l.id, l.name] as [string, string])]);

export const languageName = (id: string) => NAMES.get(id) ?? id;

/** Text in quotes on one line says nothing about the language around it, such as SQL inside C#. */
const withoutStrings = (text: string) => text.replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, (s) => s[0] + s[0]);

function isJson(text: string) {
  const t = text.trim();
  if (!/^(?:\{\s*"|\{\s*\}|\[\s*[[{"\d])/.test(t)) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    // Cut off or with comments, but with names in quotes line after line.
    return (t.match(/^\s*"[^"\n]+"\s*:/gm)?.length ?? 0) >= 2;
  }
}

/** The most likely language, or null when nothing points to one. */
export function detectLanguage(text: string): Detected | null {
  const sample = text.slice(0, 20_000);
  if (!sample.trim()) return null;
  if (text.length < 1_000_000 && isJson(text)) return { id: "json", name: "JSON", score: 20 };

  const bare = withoutStrings(sample);
  let best: Detected | null = null;
  for (const { id, name, rules } of LANGUAGES) {
    // Attributes and imports are in quotes themselves.
    const looked = id === "html" || id === "xml" || id === "cpp" || id === "c" ? sample : bare;
    let score = 0;
    for (const [pattern, weight] of rules) {
      const count = Math.min(looked.match(pattern)?.length ?? 0, 3);
      if (count) score += weight * (1 + (count - 1) * 0.5);
    }
    if (score > (best?.score ?? 0)) best = { id, name, score };
  }
  return best && best.score >= 3 ? best : null;
}

/** A sentence: many words, and none of the signs that code is full of. */
const isProse = (line: string) => (line.match(/\p{L}[\p{L}']*/gu)?.length ?? 0) >= 6 && !/[{}();=<>]|\w\.\w+\(/.test(line) && !/^\s*(?:#|\/\/|--|\*|\/\*)/.test(line);
const MARKDOWN = /^\s*(?:`{3,}|~{3,}|#{2,6} |> |[-*+] \[[ x]\] )|\[\[[^\]\n]+\]\]|\]\(https?:|\*\*\w[^*\n]*\*\*/m;

/**
 * For text that nobody said is code, such as something pasted: the language only when it is clearly code.
 * Taking a normal text for code is worse than missing some code.
 */
export function detectCode(text: string): Detected | null {
  const lines = text.split("\n").filter((l) => l.trim());
  if (lines.length === 0 || MARKDOWN.test(text)) return null;
  const found = detectLanguage(text);
  if (found?.id === "json" && !text.includes("{")) return null;
  if (!found || found.score < (lines.length === 1 ? 8 : 6)) return null;
  if (lines.filter(isProse).length > lines.length * 0.3) return null;
  // Lists of "Name: value" are common in notes.
  if (found.id === "yaml" && found.score < 9) return null;
  return found;
}

/** Without the spaces that every line starts with, and without empty lines around it. */
export function tidyCode(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd().split("\n");
  let common: string | null = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    const indent: string = /^[ \t]*/.exec(line)![0];
    if (common === null) common = indent;
    while (!indent.startsWith(common)) common = common.slice(0, -1);
  }
  return lines.map((l) => (l.trim() ? l.slice(common?.length ?? 0) : "")).join("\n");
}

/** The code between ``` and ```, with a longer fence when the code has one in it. */
export function fenced(code: string, language = "") {
  const longest = Math.max(2, ...(code.match(/^\s*`{3,}/gm) ?? []).map((m) => m.trim().length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${code}\n${fence}`;
}
