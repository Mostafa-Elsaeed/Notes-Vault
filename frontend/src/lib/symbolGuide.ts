// What can be written in a note, to look it up in the settings. The page shows each example as the app itself shows it.

import type { Mark } from "@/lib/tasks/typedText";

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
      { write: "| Limit | Used | Left |\n| --- | --- | --- |\n| 500 | 120 | =Limit-Used |", what: "A formula in a cell: names of columns, their letters (=B-C is about this row), cells such as =B2*2, or =sum(Limit), avg, min, max, count, round and if. The cell shows the result. =Cards!C5 is a cell of the table named Cards in the same note, and Table1 is the first one." },
      { write: "> [!tip] Good to know\n> The text", what: "A coloured box. Also note, info, warning, danger, question and others." },
      { write: "---\ntags: work\n---", what: "Properties of a note, in its first lines" },
    ],
  },
];

/** With their names, as they are kept in a note. The short form is quicker to write, and becomes this one. Each is one of the marks of a task: see parseQuick. */
export const TASK_GUIDE: (GuideEntry & { kind: Mark["kind"] })[] = [
  { kind: "day", write: "@Date:30/12/2027", what: "The day. Or short: @today, tomorrow, friday, next week, in 3 days, 5 jan, 2027-01-05." },
  { kind: "time", write: "@Time:6:00pm", what: "The time. Or short: @6pm, @18:00, and with a day @tomorrow 6pm. With only a time, it is the next time it is that late." },
  { kind: "repeat", write: "*Repeat:every monday", what: "Or short: *monday, *daily, *weekly, *2w, *1h30m. It comes back when it is done. The note shows it in words, such as Every day for *Repeat:1d, and a press shows what is written. Also *weekday, *2 weeks on monday, *month on the 5th, and *3 days when done, which counts from the day it was done. Any length of time works, up to *1y1mo1d1h1m1s. m is a minute, mo a month. With an @, as it was before, it is still understood." },
  { kind: "remind", write: "^Reminder:20m", what: "A reminder that long before the time. Or short: ^20m. m, h, d, w, mo and y, also together: ^1h10m, ^1d2h30m, ^1mo2d." },
  { kind: "remind", write: "^Every:15m", what: "A reminder again and again, from the time of the task until it is done: ^every:10m, ^every:1h30m. Not between 22:00 and the next morning, unless the task begins later." },
  { kind: "priority", write: "!Priority:High", what: "The priority. Or short: !high, !medium or !low. Also !1, !2 and !3." },
  { kind: "status", write: "%Status:Doing", what: "The status: Todo, Doing, Done or one of your own, which you add on the board. Or short: %doing. A line shows it in its box." },
  { kind: "list", write: "~List:Home", what: "The list. Or short: ~Home. A new name makes a new list. With spaces: ~\"New house\"." },
  { kind: "tag", write: "#family", what: "A tag" },
];
