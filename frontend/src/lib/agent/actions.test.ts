import { expect, it } from "vitest";
import { readAnswer } from "./actions";

const block = (body: string) => `I would add this.\n\n\`\`\`quanta\n${body}\n\`\`\``;

it("takes the actions out of the answer", () => {
  const { text, actions, broken } = readAnswer(`${block('{"do":"task","title":"Call Omar","day":"2027-01-05","tags":["#work","new house"]}\n{"do":"note","path":"Trips/Rome","text":"One\\n\\n```js\\n{ a }\\n```"}')}\nShall I?`);
  expect(text).toBe("I would add this.\n\nShall I?");
  expect(broken).toBe(0);
  expect(actions).toEqual([
    { do: "task", fields: { title: "Call Omar", day: "2027-01-05" }, tags: ["work", "new-house"] },
    { do: "note", fields: { path: "Trips/Rome", text: "One\n\n```js\n{ a }\n```" }, tags: [] },
  ]);
});

it("reads what other models write: a list, over several lines, with line breaks in a text", () => {
  expect(readAnswer(block('[\n  {\n    "do": "today",\n    "text": "One\nTwo"\n  },\n  {"do": "done", "item": "Milk", "tags": "a, b"}\n]')).actions).toEqual([
    { do: "today", fields: { text: "One\nTwo" }, tags: [] },
    { do: "done", fields: { item: "Milk" }, tags: ["a", "b"] },
  ]);
});

it("counts what cannot be read, and never makes something else of it", () => {
  expect(readAnswer(block('{"do":"format disk"}\n{"do":"constructor"}\n{do: task}\n{"do":"done","item":"Milk"}'))).toMatchObject({ broken: 3, actions: [{ do: "done" }] });
});

it("shows no half action while it is written", () => {
  expect(readAnswer("Fine.\n\n``", true)).toMatchObject({ text: "Fine.", isOpen: false });
  expect(readAnswer('Fine.\n\n```quanta\n{"do":"task","ti', true)).toMatchObject({ text: "Fine.", isOpen: true, actions: [] });
});

it("leaves other code alone", () => {
  expect(readAnswer("```js\n{}\n```")).toMatchObject({ text: "```js\n{}\n```", actions: [] });
});
