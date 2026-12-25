import { describe, expect, it } from "vitest";
import { renderAnswer, renderMarkdown } from "@/lib/markdown";
import { serverCanRead, toWav } from "./convert";
import { append, dailyNote, insertText, placeholder, recordingName, removePlaceholder, waitingLine } from "./notes";
import { withDuration } from "./webm";

const ID = "0b7c1c0e-1111-4222-8333-444455556666";

describe("where the text goes", () => {
  const vault = (...paths: string[]) => ({ getMarkdownFiles: () => paths.map((path) => ({ path })) as never });
  const date = new Date(2026, 11, 5, 9, 7);

  it("finds the daily note or names a new one like Obsidian", () => {
    expect(dailyNote(vault(), "{}", date)).toBe("2026-12-05.md");
    expect(dailyNote(vault("Diary/2026/2026-12-05.md", "Diary/2026-12-05.md"), "{}", date)).toBe("Diary/2026-12-05.md");
    expect(dailyNote(vault(), '{"folder":"/Diary/"}', date)).toBe("Diary/2026-12-05.md");
    expect(dailyNote(vault(), '{"folder":"D","format":"YYYY/MM/DD-MM-YYYY"}', date)).toBe("D/2026/12/05-12-2026.md");
    expect(dailyNote(vault(), '{"format":"dddd"}', date)).toBe("2026-12-05.md");
    for (const damaged of ["", "null", "{"]) expect(dailyNote(vault(), damaged, date)).toBe("2026-12-05.md");
  });

  it("names recordings without characters that files cannot have", () => {
    expect(recordingName(date.getTime())).toBe("2026-12-05 09.07");
  });

  it("replaces only the line with the placeholder", () => {
    const note = append("# Day\n\ntext\n\n\n", `## Recording\n\n${waitingLine(ID)}`);
    expect(note).toBe(`# Day\n\ntext\n\n## Recording\n\n*Transcribing…* ${placeholder(ID)}\n`);
    expect(insertText(note, ID, "- [ ] $& call")).toBe("# Day\n\ntext\n\n## Recording\n\n- [ ] $& call\n");
    expect(removePlaceholder(note + "\nlater", ID)).toBe("# Day\n\ntext\n\n## Recording\n\nlater");
    expect(insertText("something else", ID, "x")).toBeNull();
    expect(removePlaceholder("something else", ID)).toBeNull();
    expect(insertText(placeholder(ID), ID, "x")).toBe("x");
    expect(append("", "x")).toBe("x\n");
  });
});

describe("sound files", () => {
  const info = [0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]; // scale: 1 000 000
  const head = (segmentSize: number[]) =>
    new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x81, 0x00, 0x18, 0x53, 0x80, 0x67, ...segmentSize, ...info, 0x1f, 0x43, 0xb6, 0x75, 0xff, 1, 2, 3]);

  it("get their length written into them", () => {
    const open = [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
    const before = head(open);
    const after = withDuration(before, 61_500);
    const at = after.findIndex((x, i) => x === 0x44 && after[i + 1] === 0x89 && after[i + 2] === 0x88);
    expect(new DataView(after.buffer).getFloat64(at + 3)).toBe(61_500);
    expect([...after.slice(-8)]).toEqual([0x1f, 0x43, 0xb6, 0x75, 0xff, 1, 2, 3]);
    expect([...after.slice(18, 26)]).toEqual([0x15, 0x49, 0xa9, 0x66, 0x10, 0, 0, 18]);
    // Has one already, has a fixed size, or is something else.
    expect(withDuration(after, 5)).toBe(after);
    const fixed = head([0x94]);
    expect(withDuration(fixed, 5)).toBe(fixed);
    for (const other of [[], [0, 0, 0], [0x1a], [0x49, 0x44, 0x33, 4, 0]]) expect([...withDuration(new Uint8Array(other), 5)]).toEqual(other);
  });

  it("are converted unless the server can read them", async () => {
    const opus = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, ...new TextEncoder().encode("A_OPUS")]);
    expect(serverCanRead(opus)).toBe(true);
    expect(serverCanRead(opus.slice(0, 9))).toBe(false);
    expect(serverCanRead(new TextEncoder().encode("ID3 A_OPUS"))).toBe(false);
    const wav = new DataView(await toWav([new Float32Array([0, 1, -2]), new Float32Array([0, 0, -2])]).arrayBuffer());
    expect(wav.byteLength).toBe(50);
    expect(wav.getUint32(24, true)).toBe(16000);
    expect([44, 46, 48].map((at) => wav.getInt16(at, true))).toEqual([0, 16383, -32767]);
  });

  it("are played in notes, but never in an AI's answer", () => {
    const vault = { id: "v", getFirstLinkpathDest: (p: string) => ({ path: p }), cachedRead: () => "" };
    const html = renderMarkdown(`![[Recordings/a b.webm]]\n\n${waitingLine(ID)}`, "x.md", vault);
    expect(html).toContain('<audio class="internal-embed audio-embed" controls="" preload="metadata" src="/api/vaults/v/raw?path=Recordings%2Fa%20b.webm"');
    expect(html).not.toContain("voice:");
    expect(renderAnswer("![[a.webm]]", vault)).not.toContain("<audio");
  });
});
