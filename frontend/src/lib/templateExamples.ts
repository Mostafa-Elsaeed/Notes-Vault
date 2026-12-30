// Templates to start with. What is between ‹ and › is only in the picture of the template, to show what it is for.

export type TemplateColor = "purple" | "blue" | "cyan" | "green" | "orange" | "red" | "pink";
export type ExampleIcon = "day" | "meeting" | "week" | "month" | "project" | "book" | "study" | "trip" | "recipe";

export interface TemplateExample {
  name: string;
  note: string;
  icon: ExampleIcon;
  color: TemplateColor;
  /** The template. */
  text: string;
  /** The same, as it looks when it is used. */
  picture: string;
}

const example = (name: string, icon: ExampleIcon, color: TemplateColor, note: string, source: string): TemplateExample => ({
  name,
  icon,
  color,
  note,
  text: source.replace(/‹[^›]*›/g, ""),
  picture: source.replace(/[‹›]/g, ""),
});

const WEEK = [0, 1, 2, 3, 4, 5, 6].map((n) => `| {{date+${n}:ddd D}} | ‹${["Kick-off", "Write the offer", "Dentist, 10:00", "Review", "Demo", "Hike", ""][n]}› |`).join("\n");

export const EXAMPLES: TemplateExample[] = [
  example(
    "Daily note",
    "day",
    "purple",
    "The one thing that counts, a plan, and links to the days around it",
    `# {{date:dddd, D MMMM}}

[[{{date-1}}|← Yesterday]] · [[{{date+1}}|Tomorrow →]]

> [!example] Most important today
> ‹Send the offer to Lina›

## Plan

- [ ] ‹Reply to Omar›
- [ ] ‹Book the train›

## Notes

- ‹The new office opens in March›

## Good today

- ‹Lunch in the sun›
`,
  ),
  example(
    "Meeting",
    "meeting",
    "blue",
    "Who, what about, what was decided, and who does what",
    `---
date: {{date}}
tags: [meeting]
---

**With:** ‹Omar, Lina›

**When:** {{date:dddd, D MMMM YYYY}}

> [!info] What we want to reach
> ‹Agree on the date of the launch›

## Talked about

- ‹The texts are ready, the pictures are not›

> [!success] Decided
> ‹Launch on Monday›

## To do

- [ ] ‹Lina: choose the pictures›
- [ ] ‹Omar: write to the press›
`,
  ),
  example(
    "Week",
    "week",
    "green",
    "Goals, a plan for each day, and a look back",
    `---
date: {{date}}
---

# Week {{date:W}}

{{date:D MMM}} to {{date+6:D MMM}}

> [!success] Goals
> - [ ] ‹Finish the report›
> - [ ] ‹Run twice›

| Day | Plan |
| --- | --- |
${WEEK}

## How it went

**Went well:** ‹More time to write›

**Next week:** ‹Fewer meetings›
`,
  ),
  example(
    "Month",
    "month",
    "cyan",
    "What this month is for, important days, and a look back",
    `# {{date:MMMM YYYY}}

[[{{date-1:YYYY-MM}}|← Last month]] · [[{{date+31:YYYY-MM}}|Next month →]]

> [!info] This month is for
> ‹Moving to the new office›

## Goals

- [ ] ‹Finish the website›
- [ ] ‹Read two books›

## Important days

| Day | What |
| --- | --- |
| ‹12› | ‹Launch› |
| ‹24› | ‹Dinner with Sara› |

## Looking back

- ‹More walks, fewer meetings›
`,
  ),
  example(
    "Project",
    "project",
    "orange",
    "What it is for, the steps, open questions, and a log",
    `---
started: {{date}}
tags: [project]
---

> [!warning] Goal
> ‹A garden that needs little water›

**Until:** ‹1 May›

**With:** ‹Sara›

## Steps

- [ ] ‹Measure the beds›
- [ ] ‹Choose the plants›
- [ ] ‹Order the soil›

## Open questions

- ‹Who waters it in August?›

## Log

- **{{date:D MMM}}:** started
`,
  ),
  example(
    "Book",
    "book",
    "red",
    "What it says, the best lines, and what you take from it",
    `---
started: {{date}}
tags: [book]
---

**Author:** ‹Frank Herbert›

**Stars:** ‹★★★★★›

> [!danger] In one sentence
> ‹Who controls the water controls the planet›

## What it says

- ‹Power changes those who have it›

## Best lines

> ‹Fear is the mind-killer.›

## What I take from it

- ‹Look further ahead›
`,
  ),
  example(
    "Study notes",
    "study",
    "cyan",
    "Questions to test yourself, notes, and a summary",
    `---
date: {{date}}
tags: [study]
---

**Subject:** ‹Biology›

**Source:** ‹Chapter 4›

> [!question] Can I answer these?
> - ‹Why are leaves green?›
> - ‹Where does the oxygen come from?›

## Notes

- ‹Chlorophyll takes in red and blue light›

> [!tip] In short
> ‹Light, water and air become sugar›
`,
  ),
  example(
    "Trip",
    "trip",
    "pink",
    "Bookings, what to see, and a list for packing",
    `---
date: {{date}}
tags: [trip]
---

> [!info] Good to know
> **Where:** ‹Lisbon›
>
> **Stay:** ‹Rua Augusta 12›

| What | When | Booked |
| --- | --- | --- |
| ‹Flight› | ‹3 May, 09:40› | ‹Yes› |
| ‹Hotel› | ‹3 to 7 May› | ‹Yes› |

## To see

- ‹Tram 28›

## To pack

- [ ] Passport
- [ ] Charger
- [ ] ‹Sun cream›
`,
  ),
  example(
    "Recipe",
    "recipe",
    "orange",
    "What you need, how it is made, and how to do it better",
    `---
tags: [recipe]
---

**For:** ‹4 people›

**Time:** ‹30 minutes›

## You need

- [ ] ‹400 g of tomatoes›
- [ ] ‹1 onion›
- [ ] ‹Basil›

## How to make it

1. ‹Fry the onion until it is golden.›
2. ‹Add the tomatoes and wait 20 minutes.›

> [!tip] Next time
> ‹A little less salt›
`,
  ),
];

const COLORS: TemplateColor[] = ["purple", "blue", "green", "orange", "cyan", "pink", "red"];

/** Templates of one's own keep the colour of the example they come from; others get one by their name. */
export function lookOf(name: string): { icon: ExampleIcon | null; color: TemplateColor } {
  const from = EXAMPLES.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (from) return from;
  return { icon: null, color: COLORS[[...name].reduce((sum, c) => sum + c.codePointAt(0)!, 0) % COLORS.length] };
}
