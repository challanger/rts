/**
 * Which idle villager to jump to next: the first one after `last` (by id), wrapping round to the first.
 * Returns null when nobody is idle. `last` may be a villager that is no longer idle (or gone).
 */
export function nextIdle(idleIds: readonly number[], last: number | null): number | null {
  if (idleIds.length === 0) return null;
  const sorted = [...idleIds].sort((a, b) => a - b);
  if (last === null) return sorted[0];
  return sorted.find((id) => id > last) ?? sorted[0];
}
