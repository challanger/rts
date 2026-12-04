import { buildingSize } from './config';
import type { BuildingType, TeamId, Vec2 } from './types';
import type { World } from './World';

/**
 * Where to suggest the next building of a row: right beside the one just placed at `at`. If it was itself placed beside
 * `previous`, the row carries on that way; otherwise (or if that spot is no good) the first side that fits is taken.
 * Null if no side fits or another one can't be paid for.
 */
export function nextInRow(world: World, teamId: TeamId, type: BuildingType, at: Vec2, rotated = false, previous?: Vec2): Vec2 | null {
  const { w, h } = buildingSize(type, rotated);
  const sides = [{ x: w, y: 0 }, { x: 0, y: h }, { x: -w, y: 0 }, { x: 0, y: -h }];
  const onward = previous && sides.find((s) => s.x === at.x - previous.x && s.y === at.y - previous.y);
  for (const s of onward ? [onward, ...sides] : sides) {
    const spot = { x: at.x + s.x, y: at.y + s.y };
    if (world.canPlaceBuilding(teamId, type, spot.x, spot.y, rotated).ok) return spot;
  }
  return null;
}
