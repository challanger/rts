import type { Building } from './entities';
import { rectCenter } from './geometry';
import type { TeamId, Vec2 } from './types';
import type { World } from './World';

/** A square ring of wall round a town hall, with a two-tile gate in one side. */
export type Ring = { cx: number; cy: number; half: number; side: 'N' | 'S' | 'E' | 'W'; gate: Vec2; rotated: boolean; gateTiles: Vec2[] };

const SIDES = {
  N: { out: { x: 0, y: -1 } },
  S: { out: { x: 0, y: 1 } },
  E: { out: { x: 1, y: 0 } },
  W: { out: { x: -1, y: 0 } },
} as const;

const placeable = (world: World, teamId: TeamId, x: number, y: number, rotated: boolean): boolean => {
  const r = world.canPlaceBuilding(teamId, 'gate', x, y, rotated);
  return r.ok || r.reason.startsWith('Not enough');
};

/** The nearest walkable tile to a point (searching outwards), or null. */
function walkableNear(world: World, x: number, y: number, radius = 4): Vec2 | null {
  for (let r = 0; r <= radius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (world.map.inBounds(x + dx, y + dy) && world.isWalkable(x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
    }
  }
  return null;
}

/**
 * Plans the ring and picks where the gate goes. The gate prefers the side facing the middle of the map, but only a place
 * with a way through is used: a walkable route from the town hall to just inside the gate, and one from just outside it
 * to the middle of the map (so it does not open onto a dead end of trees or water). Falls back to the preferred side
 * if nowhere has a way out.
 */
export function planRing(world: World, hall: Building, half: number): Ring {
  const c = rectCenter(hall);
  const cx = Math.floor(c.x), cy = Math.floor(c.y);
  const mx = Math.floor(world.map.width / 2), my = Math.floor(world.map.height / 2);
  const dx = mx - c.x, dy = my - c.y;
  const len = Math.hypot(dx, dy) || 1;
  const sides = (Object.keys(SIDES) as Ring['side'][]).sort((a, b) => SIDES[b].out.x * (dx / len) + SIDES[b].out.y * (dy / len) - (SIDES[a].out.x * (dx / len) + SIDES[a].out.y * (dy / len)));
  const home = walkableNear(world, hall.x - 1, hall.y + 1, 3);
  const centre = walkableNear(world, mx, my, 8);

  let fallback: Ring | null = null;
  for (const side of sides) {
    const rotated = side === 'E' || side === 'W';
    const out = SIDES[side].out;
    for (const off of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8]) {
      const gate = side === 'N' ? { x: cx + off, y: cy - half } : side === 'S' ? { x: cx + off, y: cy + half } : side === 'E' ? { x: cx + half, y: cy + off } : { x: cx - half, y: cy + off };
      if (!world.map.inBounds(gate.x, gate.y) || !placeable(world, hall.teamId, gate.x, gate.y, rotated)) continue;
      const gateTiles = rotated ? [gate, { x: gate.x, y: gate.y + 1 }] : [gate, { x: gate.x + 1, y: gate.y }];
      const ring: Ring = { cx, cy, half, side, gate, rotated, gateTiles };
      fallback ??= side === sides[0] ? ring : null;
      const inside = { x: gate.x - out.x * 2, y: gate.y - out.y * 2 };
      const outside = { x: gate.x + out.x * 2, y: gate.y + out.y * 2 };
      if (!world.map.inBounds(inside.x, inside.y) || !world.map.inBounds(outside.x, outside.y)) continue;
      if (!world.isWalkable(inside.x, inside.y) || !world.isWalkable(outside.x, outside.y)) continue;
      if (home && !world.findPathToTile(home, inside)) continue;
      if (centre && !world.findPathToTile(outside, centre)) continue;
      return ring;
    }
  }
  if (fallback) return fallback;
  const out = SIDES[sides[0]].out;
  const gate = { x: cx + out.x * half, y: cy + out.y * half };
  const rotated = sides[0] === 'E' || sides[0] === 'W';
  return { cx, cy, half, side: sides[0], gate, rotated, gateTiles: rotated ? [gate, { x: gate.x, y: gate.y + 1 }] : [gate, { x: gate.x + 1, y: gate.y }] };
}

/** Every tile of the ring except the gate, inside the map. */
export function ringWallTiles(world: World, ring: Ring): Vec2[] {
  const out: Vec2[] = [];
  const { cx, cy, half } = ring;
  const add = (x: number, y: number): void => {
    if (world.map.inBounds(x, y) && !ring.gateTiles.some((g) => g.x === x && g.y === y)) out.push({ x, y });
  };
  for (let x = cx - half; x <= cx + half; x++) {
    add(x, cy - half);
    add(x, cy + half);
  }
  for (let y = cy - half + 1; y <= cy + half - 1; y++) {
    add(cx - half, y);
    add(cx + half, y);
  }
  return out;
}

/**
 * Which way a straight run of our own wall goes through this piece ('x' = along x), or null when the piece is a corner,
 * an end, or stands alone. A gate put in the gap must lie along the run, so only straight pieces are used.
 */
export function wallRun(world: World, teamId: TeamId, b: { x: number; y: number }): 'x' | 'y' | null {
  const own = (x: number, y: number): boolean => {
    const o = world.buildingAtTile(x, y);
    return !!o && o.teamId === teamId && (o.type === 'wall' || o.type === 'gate');
  };
  const alongX = own(b.x - 1, b.y) && own(b.x + 1, b.y) && !own(b.x, b.y - 1) && !own(b.x, b.y + 1);
  const alongY = own(b.x, b.y - 1) && own(b.x, b.y + 1) && !own(b.x - 1, b.y) && !own(b.x + 1, b.y);
  return alongX ? 'x' : alongY ? 'y' : null;
}

/** The two straight wall pieces (this one and a neighbour along the run) that a gate could replace, or null. */
export function gateGap(world: World, teamId: TeamId, b: Building): { axis: 'x' | 'y'; mate: Building; origin: Vec2 } | null {
  const axis = wallRun(world, teamId, b);
  if (!axis) return null;
  const [dx, dy] = axis === 'x' ? [1, 0] : [0, 1];
  for (const sign of [1, -1]) {
    const m = world.buildingAtTile(b.x + dx * sign, b.y + dy * sign);
    if (m && m.teamId === teamId && m.type === 'wall' && wallRun(world, teamId, m) === axis) return { axis, mate: m, origin: { x: Math.min(b.x, m.x), y: Math.min(b.y, m.y) } };
  }
  return null;
}
