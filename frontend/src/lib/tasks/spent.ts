// How long a task was worked on, "@Spent:1h15m". Always in hours and minutes: a day of work is not 24 hours.

export const SPENT = String.raw`\d{1,5}h(?: ?\d{1,2}m)?|\d{1,6}m`;

export function minutesOf(spent: string | undefined): number {
  const [, hours = 0, minutes = 0] = /^(?:(\d+)h)? ?(?:(\d+)m)?$/i.exec(spent ?? "") ?? [];
  return Number(hours) * 60 + Number(minutes);
}
export function writeSpent(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours}h`, (minutes % 60 || !hours) && `${minutes % 60}m`].filter(Boolean).join("");
}
/** The same length is always written the same: "90m" is "1h30m". Null for none. */
export const readSpent = (text: string): string | null => (minutesOf(text) ? writeSpent(minutesOf(text)) : null);

export const addSpent = <T extends { spent?: string }>(task: T, minutes: number): T => (minutes ? { ...task, spent: writeSpent(minutesOf(task.spent) + minutes) } : task);
