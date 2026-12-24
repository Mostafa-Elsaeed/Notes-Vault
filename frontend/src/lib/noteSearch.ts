// Finds the parts of the vault that a question is about, to send along with it. Works on words, in the browser, so it
// needs no index on the server and no AI model of its own.

export interface NoteText {
  path: string;
  text: string;
  mtime: number;
}

/** A note, or the parts of it that fit the question. */
export interface NoteExcerpt {
  path: string;
  text: string;
  /** YYYY-MM-DD */
  modified: string;
}

interface Section {
  text: string;
  words: Map<string, number>;
  length: number;
}

interface Indexed {
  text: string;
  sections: Section[];
}

const SECTION = 1500;
const GAP = "\n[…]\n";
/** Scripts written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Words in a form in which "Flights" and "flight", or "الرحلة" and "رحلة", are the same. */
export function words(text: string): string[] {
  const found: string[] = [];
  const plain = text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
  for (const [word] of plain.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (UNSPACED.test(word)) {
      for (let i = 0; i < Math.max(1, word.length - 1); i++) found.push(word.slice(i, i + 2));
    } else if (word.length > 1) {
      const stem = word.length > 4 ? word.replace(/^(وال|ال)(?=..)/, "") : word;
      found.push((stem.length > 3 ? stem.replace(/s$/, "") : stem).slice(0, 6));
    }
  }
  return found;
}

/** Cuts a note into parts of up to about SECTION characters, at headings and empty lines where possible. */
export function sections(text: string): string[] {
  const parts: string[] = [];
  let part = "";
  const push = () => {
    if (part.trim()) parts.push(part);
    part = "";
  };
  for (const block of text.split(/(?<=\n)(?=#{1,6} )|(?<=\n[ \t]*\r?\n)/)) {
    if (part.length + block.length > SECTION || (/^#{1,6} /.test(block) && part.length > SECTION / 3)) push();
    for (let at = 0; at < block.length; at += SECTION) {
      if (at > 0) push();
      part += block.slice(at, at + SECTION);
    }
  }
  push();
  return parts;
}

export class NoteSearch {
  private index = new Map<string, Indexed>();

  /**
   * The open note comes first, then what fits the question best, then the notes changed last while there is room (for
   * questions such as "what did I do this week"). `earlier` are the questions before this one: "and when does it
   * leave?" is about the same notes.
   */
  pick(question: string, earlier: string[], notes: NoteText[], openPath: string | null, limit: number): NoteExcerpt[] {
    this.update(notes);
    const chosen = new Map<string, Set<number>>();
    let room = limit;
    const add = (path: string, i: number) => {
      const set = chosen.get(path) ?? new Set<number>();
      if (set.has(i)) return;
      const size = this.index.get(path)!.sections[i].text.length + (set.size ? GAP.length : path.length + 60);
      if (size > room) return;
      room -= size;
      chosen.set(path, set.add(i));
    };
    const addNote = (path: string, reserve: number) => {
      const count = this.index.get(path)?.sections.length ?? 0;
      for (let i = 0; i < count && room > reserve; i++) add(path, i);
    };

    const ranked = this.rank(question, earlier, notes);
    if (openPath) addNote(openPath, limit / 2);
    for (const { path, i } of ranked) add(path, i);
    if (room > limit / 2) for (const note of [...notes].sort((a, b) => b.mtime - a.mtime).slice(0, 5)) addNote(note.path, limit / 4);

    const byPath = new Map(notes.map((n) => [n.path, n]));
    return [...chosen].map(([path, set]) => {
      const all = this.index.get(path)!.sections;
      const order = [...set].sort((a, b) => a - b);
      const text = order.map((i, n) => (n > 0 ? (order[n - 1] === i - 1 ? "" : GAP) : i > 0 ? GAP : "") + all[i].text).join("");
      return { path, text: order.at(-1)! < all.length - 1 ? text + GAP : text, modified: day(byPath.get(path)!.mtime) };
    });
  }

  private update(notes: NoteText[]) {
    const old = this.index;
    this.index = new Map(
      notes.map(({ path, text }) => {
        const known = old.get(path);
        if (known?.text === text) return [path, known];
        const name = words(path.replace(/\.md$/i, ""));
        const parts = sections(text).map((part) => {
          const counts = new Map<string, number>();
          const all = words(part);
          for (const w of all) counts.set(w, (counts.get(w) ?? 0) + 1);
          // The name says what every part of the note is about.
          for (const w of name) counts.set(w, (counts.get(w) ?? 0) + 2);
          return { text: part, words: counts, length: all.length };
        });
        return [path, { text, sections: parts }];
      }),
    );
  }

  /** BM25, the usual ranking for text search: rare words count more, and long parts have no advantage. */
  private rank(question: string, earlier: string[], notes: NoteText[]) {
    const weights = new Map<string, number>();
    for (const q of earlier.slice(-2)) for (const w of words(q)) weights.set(w, 0.3);
    for (const w of words(question)) weights.set(w, 1);

    const all = notes.flatMap(({ path }) => this.index.get(path)!.sections.map((section, i) => ({ path, i, section })));
    const average = all.reduce((sum, s) => sum + s.section.length, 0) / (all.length || 1) || 1;
    const scores = new Map<(typeof all)[number], number>();
    for (const [word, weight] of weights) {
      const having = all.filter((s) => s.section.words.has(word));
      const rarity = Math.log(1 + (all.length - having.length + 0.5) / (having.length + 0.5));
      for (const s of having) {
        const n = s.section.words.get(word)!;
        const score = (weight * rarity * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * s.section.length) / average));
        scores.set(s, (scores.get(s) ?? 0) + score);
      }
    }
    const ranked = [...scores].sort((a, b) => b[1] - a[1]);
    const best = ranked[0]?.[1] ?? 0;
    // What only shares a common word with the question would crowd out the rest.
    return ranked.filter(([, score]) => score > best / 5).map(([s]) => s);
  }
}

export function day(time: number) {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
