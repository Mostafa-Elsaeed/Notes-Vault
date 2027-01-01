// Turning a storage size people type (in GB) to and from bytes, for the admin panel.

/** Reads a number of GB into bytes. Returns "invalid" when it is not a number of zero or more. */
export function gbToBytes(input: string): number | "invalid" {
  const text = input.trim();
  if (text === "") return "invalid";
  const gb = Number(text);
  if (!Number.isFinite(gb) || gb < 0) return "invalid";
  return Math.round(gb * 1024 ** 3);
}

/** The GB to show in the box when editing a byte size, so it is pre-filled. */
export function bytesToGb(bytes: number): string {
  return bytes > 0 ? String(Number((bytes / 1024 ** 3).toFixed(3))) : "0";
}
