// The sentence that says in plain words what a task is, as the beginning of its description. It is in the file, so other apps show it, too.
// It stays right when the task changes, until someone writes it anew or deletes it.

import { isHabitList } from "./lists";
import { detailsOf, headOf, nameFor, withDetails } from "./note";
import { type Planned, sentenceOf } from "./sentence";
import { addAsNote, type NewTask, type Where } from "./vault";

/** All of a line that was written here, and nothing that somebody added to it. */
const WRITTEN = new RegExp(
  String.raw`^“(.+)” [^.“]+\. (?:Reminds you [^.]+|No reminder)\.(?: (?:High|Medium|Low) priority\.)?(?: (?:In the (?:list|routine) “[^”]+”(?:, with #[^.]+)?|With #[^.]+)\.)?$`,
);

const sentenceFor = (task: Omit<Planned, "title" | "list">, title: string, list: string) =>
  sentenceOf({ ...task, title, list, status: null, isHabit: isHabitList(list) }, new Date(), true);

/** Adds a task whose description begins with what it is. */
export const addDescribed = (where: Where, list: string, task: NewTask, details = "") =>
  addAsNote(where, list, task, [sentenceFor(task, task.body, list), details.trim()].filter(Boolean).join("\n\n"));

const firstLine = (source: string) => detailsOf(source).split(/\r?\n/, 1)[0].trimEnd();
export const isDescribed = (source: string) => WRITTEN.test(firstLine(source));

/** The note with the sentence as the task is now. The same text when there is none. @param name That of the note. */
export function describeAgain(source: string, name: string, list: string, now = new Date()): string {
  const line = firstLine(source);
  const written = WRITTEN.exec(line);
  const head = written && headOf(source, now);
  if (!head) return source;
  // A file cannot have every sign in its name, so the one in the sentence can say more.
  const title = [nameFor(written[1]) === name ? written[1] : name, ...head.tags.map((tag) => `#${tag}`)].join(" ");
  const next = sentenceFor(head, title, list);
  return next === line ? source : withDetails(source, next + detailsOf(source).slice(line.length));
}
