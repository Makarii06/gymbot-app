export function getNextDefaultTitle(existingTitles: string[], prefix: string): string {
  const used = new Set(existingTitles.map((t) => t.trim().toLowerCase()));
  let i = 1;
  while (used.has(`${prefix} ${i}`.toLowerCase())) {
    i += 1;
  }
  return `${prefix} ${i}`;
}
