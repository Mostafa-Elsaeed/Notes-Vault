/** "5 hours", "20 minutes": how long a demo is still there. */
export function timeLeft(until: number, now: number) {
  const minutes = Math.max(0, Math.round((until - now) / 60_000));
  const [value, unit] = minutes >= 90 ? [Math.round(minutes / 60), "hour"] : [minutes, "minute"];
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}
