/** Puts one item in the place of another: before it when it comes from below, after it when it comes from above. */
export function moveTo<T extends { id: string }>(items: T[], id: string, target: string): T[] {
  const from = items.findIndex((x) => x.id === id);
  const to = items.findIndex((x) => x.id === target);
  if (from < 0 || to < 0 || from === to) return items;
  const next = items.filter((x) => x.id !== id);
  next.splice(to, 0, items[from]);
  return next;
}
