// What can be written in a note, to look it up in the settings. The page shows each example as the app itself shows it.

import type { Mark } from "@/lib/tasks/quick";

export interface GuideEntry {
  /** What is typed. */
  write: string;
  what: string;
}
interface GuideGroup {
  title: string;
  note?: string;
  entries: GuideEntry[];
}

export const MARKDOWN_GUIDE: GuideGroup[] = [
  {
    title: "Text",
    entries: [
      { write: "# Title", what: "A heading. Two to six # make smaller ones." },
      { write: "**bold**", what: "Bold" },
      { write: "*italic*", what: "Italic" },
      { write: "~~gone~~", what: "Crossed out" },
      { write: "==marked==", what: "Highlighted" },
      { write: "`code`", what: "Code in a line" },
      { write: "> Said by someone", what: "A quote" },
      { write: "---", what: "A line across the page" },
    ],
  },
  {
    title: "Lists",
    entries: [
      { write: "- Milk\n- Bread", what: "A list. Tab moves a line in, Shift+Tab out." },
      { write: "1. First\n2. Second", what: "A list with numbers" },
      { write: "- [ ] To do\n- [/] Doing\n- [x] Done", what: "Tasks. They are on the tasks page, too." },
    ],
  },
  {
    title: "Links and pictures",
    entries: [
      { write: "[[Note]]", what: "A link to another note" },
      { write: "[[Note|other words]]", what: "A link with its own words" },
      { write: "[[Note#Heading]]", what: "A link to a heading in a note" },
      { write: "[Quanta](https://example.com)", what: "A link to a web page" },
      { write: "![[picture.png]]", what: "Shows a picture, a PDF or another note in this one" },
      { write: "#family", what: "A tag. In the editor, # also offers your templates." },
    ],
  },
  {
    title: "Blocks",
    entries: [
      { write: "```python\nprint(1)\n```", what: "Code with the colours of its language" },
      { write: "| Name | Age |\n| --- | --- |\n| Omar | 30 |", what: "A table. In the editor, write right in its cells." },
      { write: "> [!tip] Good to know\n> The text", what: "A coloured box. Also note, info, warning, danger, question and others." },
      { write: "---\ntags: work\n---", what: "Properties of a note, in its first lines" },
    ],
  },
];

/** Each of them is one of the marks of a task: see parseQuick. */
export const TASK_GUIDE: (GuideEntry & { kind: Mark["kind"] })[] = [
  { kind: "day", write: "@today", what: "The day. Also tomorrow, friday, next week, in 3 days, 5 jan, 2027-01-05." },
  { kind: "time", write: "@tomorrow 6pm", what: "Day and time. Also 18:00. With only a time, it is the next time it is that late." },
  { kind: "repeat", write: "@every monday", what: "It comes back when it is done. Also every day, every 2 weeks, every month on the 5th, and every 3 days when done, which counts from the day it was done." },
  { kind: "remind", write: "@today 6pm ^20m", what: "A reminder that long before. m, h, d, w, mo and y, also together: ^1h10m, ^1d2h30m, ^1mo2d." },
  { kind: "priority", write: "!high", what: "The priority: !high, !medium or !low. Also !1, !2 and !3." },
  { kind: "list", write: "~Home", what: "The list. A new name makes a new list. With spaces: ~\"New house\"." },
  { kind: "tag", write: "#family", what: "A tag" },
];
