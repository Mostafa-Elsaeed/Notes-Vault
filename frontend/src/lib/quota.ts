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

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** A short, friendly size such as "0 B", "512 KB" or "1.3 GB", for the storage bar and the vault list. */
export function humanBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  // Whole bytes stay whole; larger units keep one decimal unless it is round.
  const shown = unit === 0 ? Math.round(value) : Number(value.toFixed(1));
  return `${shown} ${UNITS[unit]}`;
}

/** How full the storage is, 0 to 100. Returns 0 when there is no limit. */
export function usagePercent(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

/** How close to full, so the bar can warn: "ok" below 80%, "near" from 80%, "full" at or over the limit. */
export function usageLevel(used: number, limit: number): "ok" | "near" | "full" {
  if (limit <= 0) return "ok";
  if (used >= limit) return "full";
  return used / limit >= 0.8 ? "near" : "ok";
}
