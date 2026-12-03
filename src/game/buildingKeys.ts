import type { Building } from '../core/entities';
import { isComplete } from '../core/entities';
import type { World } from '../core/World';
import type { BuildingType } from '../core/types';

/** One drawn picture of a building: `name` + `-<team>` is its texture key. */
export interface BuildingPicture {
  name: string;
  type: BuildingType;
  open: boolean;
  /** Wall: which neighbours it joins (see isoWall). Gate: 1 when it runs along y. */
  variant: number;
}

/** Every picture a team needs: walls and towers come in 16 shapes each (by which neighbours they join), gates in 2 turns x open / shut. */
export function buildingPictures(): BuildingPicture[] {
  const out: BuildingPicture[] = (['townhall', 'house', 'farm', 'archery', 'armory'] as const).map((type) => ({ name: type, type, open: true, variant: 0 }));
  for (let m = 0; m < 16; m++) out.push({ name: `wall-${m}`, type: 'wall', open: true, variant: m });
  for (let m = 0; m < 16; m++) out.push({ name: `tower-${m}`, type: 'tower', open: true, variant: m });
  for (const rot of [0, 1]) {
    out.push({ name: `gate-${rot ? 'y' : 'x'}`, type: 'gate', open: true, variant: rot });
    out.push({ name: `gate-${rot ? 'y' : 'x'}-closed`, type: 'gate', open: false, variant: rot });
  }
  return out;
}

/** Which neighbours a wall or tower joins: bit 1 = -y, 2 = +x, 4 = +y, 8 = -x. Walls join walls and towers of their team, and gates along the gate's own line. */
export function wallMask(world: World, b: Building): number {
  const dirs: [number, number, number][] = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
  let mask = 0;
  for (const [dx, dy, bit] of dirs) {
    const n = world.buildingAtTile(b.x + dx, b.y + dy);
    if (!n || n.teamId !== b.teamId) continue;
    if (n.type === 'wall' || n.type === 'tower') mask |= bit;
    else if (n.type === 'gate' && (n.rotated ? dy !== 0 : dx !== 0)) mask |= bit;
  }
  return mask;
}

/** The picture name (without the team suffix) for a building as it looks right now. */
export function pictureName(world: World, b: Building): string {
  if (b.type === 'wall' || b.type === 'tower') return `${b.type}-${wallMask(world, b)}`;
  if (b.type === 'gate') return `gate-${b.rotated ? 'y' : 'x'}${b.open || !isComplete(b) ? '' : '-closed'}`;
  return b.type;
}

/** The picture used for the placement ghost. */
export function ghostName(type: BuildingType, rotated: boolean): string {
  if (type === 'wall' || type === 'tower') return `${type}-0`;
  if (type === 'gate') return `gate-${rotated ? 'y' : 'x'}`;
  return type;
}
