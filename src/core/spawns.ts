import type { SpawnPoint } from './GameMap';
import type { TeamId } from './types';

/**
 * Gives every team a different starting point, chosen at random: the points are shuffled and dealt out, so no two
 * teams can share one. (The `teamId` stored on a map's spawn objects is only the number of that starting point.)
 */
export function assignStartPoints(spawns: readonly SpawnPoint[], teamIds: readonly TeamId[], rng: () => number = Math.random): Map<TeamId, SpawnPoint> {
  if (teamIds.length > spawns.length) throw new Error(`${teamIds.length} teams but only ${spawns.length} starting points`);
  const pool = [...spawns];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return new Map(teamIds.map((id, i) => [id, pool[i]]));
}
