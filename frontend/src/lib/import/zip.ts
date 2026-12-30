// Reads zip files in the browser, one file of it at a time, so that a large one needs little memory and nothing has to be uploaded first.

export interface ZipItem {
  path: string;
  isFolder: boolean;
  size: number;
  /** Milliseconds; null when it is not known. */
  modified: number | null;
  read: () => Promise<Uint8Array<ArrayBuffer>>;
}
export interface Zip {
  items: ZipItem[];
  comment: string;
}

const BROKEN = "This zip file is damaged or not complete.";
const END = 0x06054b50;
const END_64 = 0x06064b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const NOT_HERE = 0xffffffff;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes: Uint8Array): number {
  let crc = NOT_HERE;
  for (const byte of bytes) crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ NOT_HERE) >>> 0;
}

const viewOf = async (file: Blob, from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
const big = (view: DataView, at: number) => Number(view.getBigUint64(at, true));

function textOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The time of a zip has no time zone, unless there is a field with the real one. */
function timeOf(date: number, time: number, extra: DataView): number | null {
  for (let at = 0; at + 4 <= extra.byteLength; at += 4 + extra.getUint16(at + 2, true)) {
    if (extra.getUint16(at, true) === 0x5455 && extra.getUint16(at + 2, true) >= 5 && extra.getUint8(at + 4) & 1) return extra.getInt32(at + 5, true) * 1000;
  }
  const day = date & 31;
  const month = (date >> 5) & 15;
  return day && month ? Date.UTC(1980 + (date >> 9), month - 1, day, time >> 11, (time >> 5) & 63, (time & 31) * 2) : null;
}

/** Stops as soon as more comes out than the file said: a small zip can hold a file without an end. */
async function inflate(data: Blob, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size);
  let at = 0;
  const reader = data.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) {
      await reader.cancel().catch(() => {});
      throw new Error(BROKEN);
    }
    out.set(value, at);
    at += value.length;
  }
  if (at !== size) throw new Error(BROKEN);
  return out;
}

export async function openZip(file: Blob): Promise<Zip> {
  const start = Math.max(0, file.size - 65_557);
  const tail = await viewOf(file, start, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== END) end--;
  if (end < 0) throw new Error("This is not a zip file.");

  let count = tail.getUint16(end + 10, true);
  let length = tail.getUint32(end + 12, true);
  let from = tail.getUint32(end + 16, true);
  const comment = textOf(new Uint8Array(tail.buffer, end + 22, Math.min(tail.getUint16(end + 20, true), tail.byteLength - end - 22)));
  // Large files have these numbers in another place.
  if ((count === 0xffff || length === NOT_HERE || from === NOT_HERE) && start + end >= 20) {
    const pointer = await viewOf(file, start + end - 20, start + end);
    const at = big(pointer, 8);
    const end64 = await viewOf(file, at, at + 56);
    if (end64.byteLength < 56 || end64.getUint32(0, true) !== END_64) throw new Error(BROKEN);
    count = big(end64, 32);
    length = big(end64, 40);
    from = big(end64, 48);
  }

  const list = await viewOf(file, from, from + length);
  const items: ZipItem[] = [];
  for (let at = 0, n = 0; n < count; n++) {
    if (at + 46 > list.byteLength || list.getUint32(at, true) !== ENTRY) throw new Error(BROKEN);
    const flags = list.getUint16(at + 8, true);
    const method = list.getUint16(at + 10, true);
    const crc = list.getUint32(at + 16, true);
    let packed = list.getUint32(at + 20, true);
    let size = list.getUint32(at + 24, true);
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((o) => list.getUint16(at + o, true));
    let offset = list.getUint32(at + 42, true);
    if (at + 46 + nameLength + extraLength > list.byteLength) throw new Error(BROKEN);
    const path = textOf(new Uint8Array(list.buffer, at + 46, nameLength)).replace(/\\/g, "/");
    const extra = new DataView(list.buffer, at + 46 + nameLength, extraLength);
    for (let e = 0; e + 4 <= extraLength; e += 4 + extra.getUint16(e + 2, true)) {
      if (extra.getUint16(e, true) !== 1) continue;
      let next = e + 4;
      const long = (now: number) => (now === NOT_HERE && next + 8 <= extraLength ? big(extra, (next += 8) - 8) : now);
      size = long(size);
      packed = long(packed);
      offset = long(offset);
    }
    items.push({
      path: path.replace(/\/+$/, ""),
      isFolder: path.endsWith("/"),
      size,
      modified: timeOf(list.getUint16(at + 14, true), list.getUint16(at + 12, true), extra),
      read: async () => {
        if (flags & 1) throw new Error("It is protected with a password. Unpack the zip and make one without.");
        if (method !== 0 && method !== 8) throw new Error("It is packed in a way that cannot be read here.");
        const head = await viewOf(file, offset, offset + 30);
        if (head.byteLength < 30 || head.getUint32(0, true) !== LOCAL) throw new Error(BROKEN);
        const data = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const blob = file.slice(data, data + packed);
        const bytes = method ? await inflate(blob, size) : new Uint8Array(await blob.arrayBuffer());
        if (crc32(bytes) !== crc) throw new Error(BROKEN);
        return bytes;
      },
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return { items, comment };
}
