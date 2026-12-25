// Browsers write a recording as an endless stream, without its length. Players then show no length and cannot jump.

const INFO = 0x1549a966;
const SEGMENT = 0x18538067;
const DURATION = 0x4489;
const TIMESTAMP_SCALE = 0x2ad7b1;

/** Reads a number whose length is in its first byte; with `marker`, the byte's length bit stays (as in ids). */
function vint(b: Uint8Array, at: number, marker: boolean) {
  const length = Math.clz32(b[at]) - 23;
  if (at >= b.length || length > 8) return null;
  let value = marker ? b[at] : b[at] & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + b[at + i];
  return { value, next: at + length, open: !marker && value === 2 ** (7 * length) - 1 };
}

/** The first bytes of a WebM file with its length written into them; unchanged when they do not look as expected. */
export function withDuration(head: Uint8Array, ms: number): Uint8Array {
  let at = 0;
  while (at < head.length) {
    const id = vint(head, at, true);
    const size = id && vint(head, id.next, false);
    if (!id || !size) return head;
    if (id.value === SEGMENT) {
      if (!size.open) return head; // Its size would be wrong afterwards.
      at = size.next;
      continue;
    }
    const end = size.next + size.value;
    if (id.value !== INFO) {
      at = end;
      continue;
    }

    if (size.open || end > head.length) return head;
    let scale = 1_000_000;
    for (let p = size.next; p < end; ) {
      const field = vint(head, p, true);
      const length = field && vint(head, field.next, false);
      if (!field || !length || field.value === DURATION) return head;
      if (field.value === TIMESTAMP_SCALE) scale = head.slice(length.next, length.next + length.value).reduce((n, x) => n * 256 + x, 0);
      p = length.next + length.value;
    }
    const added = new Uint8Array(11);
    added.set([0x44, 0x89, 0x88]);
    new DataView(added.buffer).setFloat64(3, (ms * 1_000_000) / scale);
    const length = size.value + added.length;
    const result = new Uint8Array(id.next + 4 + length + head.length - end);
    result.set(head.subarray(0, id.next));
    result.set([0x10 | (length >> 24), (length >> 16) & 255, (length >> 8) & 255, length & 255], id.next);
    result.set(head.subarray(size.next, end), id.next + 4);
    result.set(added, id.next + 4 + size.value);
    result.set(head.subarray(end), id.next + 4 + length);
    return result;
  }
  return head;
}

const HEAD = 4096;

export async function finishWebM(recording: Blob, ms: number): Promise<Blob> {
  const head = new Uint8Array(await recording.slice(0, HEAD).arrayBuffer());
  return new Blob([withDuration(head, ms).slice(), recording.slice(HEAD)], { type: recording.type });
}
