import { planRing, ringWallTiles } from './aiRing';
import { reachableFrom } from './reach';
import { BUILDINGS, buildingSize, type UnitRole } from './config';
import { rectsOverlap } from './geometry';
import type { BuildingType, TeamId } from './types';
import type { World } from './World';

/** What the test base holds. */
export const TEST_BASE = { townspeople: 15, archers: 15, swordsmen: 15, towers: 2, wallHalf: 14 };

/**
 * TEMPORARY, for testing: gives a team a ready-made base - 15 townspeople, 15 archers, 15 swordsmen, an archery range,
 * an armory, a walled ring with a gate (on a side that has a way out), 2 watch towers, houses to match the population and
 * one farm per house. The team's stockpile is left exactly as it was. Switched on by VITE_TEST_BLUE_BASE=true (src/game/flags.ts).
 */
export function giveTestBase(world: World, teamId: TeamId): void {
  const team = world.getTeam(teamId);
  const saved = { wood: team.resources.wood, food: team.resources.food, stone: team.resources.stone, gold: team.resources.gold };
  for (const k of ['wood', 'food', 'stone', 'gold'] as const) team.resources[k] = 100000; // so everything can be placed; put back below

  const hall = world.teamBuildings(teamId, 'townhall')[0];
  const ring = planRing(world, hall, TEST_BASE.wallHalf);
  const room = (x: number, y: number): boolean => Math.abs(x - ring.cx) <= ring.half - 3 && Math.abs(y - ring.cy) <= ring.half - 3;

  // the wall ring and its gate
  world.placeBuilding(teamId, 'gate', ring.gate.x, ring.gate.y, ring.rotated);
  for (const t of ringWallTiles(world, ring)) world.placeBuilding(teamId, 'wall', t.x, t.y);

  // a tile beside the hall and the tile just inside the gate: nothing placed may cut the one off from the other
  const inwardDir = ring.side === 'N' ? { x: 0, y: 1 } : ring.side === 'S' ? { x: 0, y: -1 } : ring.side === 'E' ? { x: -1, y: 0 } : { x: 1, y: 0 };
  const insideGate = { x: ring.gate.x + inwardDir.x * 2, y: ring.gate.y + inwardDir.y * 2 };
  let home: { x: number; y: number } | null = null; // beside the hall, in the biggest stretch of open ground there (where the people will stand)
  let homeSize = 0;
  for (let r = 2; r <= 3; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !world.isWalkable(ring.cx + dx, ring.cy + dy)) continue;
        const n = reachableFrom(world, ring.cx + dx, ring.cy + dy).reduce((m, f) => m + f, 0);
        if (n > homeSize) {
          home = { x: ring.cx + dx, y: ring.cy + dy };
          homeSize = n;
        }
      }
    }
  }
  const connected = (): boolean => !home || !world.isWalkable(insideGate.x, insideGate.y) || world.findPathToTile(home, insideGate) !== null;
  const refused = new Set<string>();

  // buildings go to the nearest free spot to a goal, inside the walls, with a tile of space round everything; one that would
  // shut the way from the hall to the gate is taken down again and another spot is tried
  const put = (type: BuildingType, goal: { x: number; y: number }): boolean => {
    const size = buildingSize(type);
    for (let attempt = 0; attempt < 8; attempt++) {
      let best: { x: number; y: number } | null = null;
      let bestD = Infinity;
      for (let y = ring.cy - ring.half + 2; y <= ring.cy + ring.half - 2; y++) {
        for (let x = ring.cx - ring.half + 2; x <= ring.cx + ring.half - 2; x++) {
          const d = Math.hypot(x - goal.x, y - goal.y);
          if (d >= bestD || !room(x, y) || !room(x + size.w - 1, y + size.h - 1) || refused.has(`${type}:${x},${y}`)) continue;
          if (!world.canPlaceBuilding(teamId, type, x, y).ok) continue;
          const padded = { x: x - 1, y: y - 1, w: size.w + 2, h: size.h + 2 };
          const clear = { x: hall.x - 2, y: hall.y - 2, w: hall.w + 4, h: hall.h + 4 };
          if (rectsOverlap(padded, clear) || [...world.buildings.values()].some((b) => b.type !== 'wall' && b.type !== 'gate' && rectsOverlap(padded, b))) continue;
          best = { x, y };
          bestD = d;
        }
      }
      if (!best) return false;
      if (!world.placeBuilding(teamId, type, best.x, best.y).ok) return false;
      if (connected()) return true;
      world.removeBuilding(world.buildingAtTile(best.x, best.y)!.id);
      refused.add(`${type}:${best.x},${best.y}`);
    }
    return false;
  };

  const inward = inwardDir;
  const along = { x: Math.abs(inward.y), y: Math.abs(inward.x) };
  for (let i = 0; i < TEST_BASE.towers; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    put('tower', { x: ring.gate.x + inward.x * 3 + along.x * 4 * s, y: ring.gate.y + inward.y * 3 + along.y * 4 * s });
  }
  put('archery', { x: ring.cx + inward.x * -5 + 5, y: ring.cy - 6 });
  put('armory', { x: ring.cx - 8, y: ring.cy + 6 });

  const people = TEST_BASE.townspeople + TEST_BASE.archers + TEST_BASE.swordsmen;
  const houses = Math.ceil((people - BUILDINGS.townhall.population) / BUILDINGS.house.population);
  for (let i = 0; i < houses; i++) {
    const a = (i / houses) * Math.PI * 2;
    put('house', { x: ring.cx + Math.cos(a) * 7, y: ring.cy + Math.sin(a) * 7 });
    put('farm', { x: ring.cx + Math.cos(a + 0.2) * 10, y: ring.cy + Math.sin(a + 0.2) * 10 });
  }

  // the people, on free ground inside the walls near the hall
  const reach = home ? reachableFrom(world, home.x, home.y) : null;
  const used = new Set<string>();
  const spot = (n: number): { x: number; y: number } | null => {
    for (let r = 3; r < ring.half; r++) {
      for (let k = 0; k < r * 8; k++) {
        const a = ((k + n * 0.37) / (r * 8)) * Math.PI * 2;
        const x = Math.round(ring.cx + Math.cos(a) * r), y = Math.round(ring.cy + Math.sin(a) * r);
        if (!room(x, y) || used.has(`${x},${y}`) || !world.map.inBounds(x, y) || !world.isWalkable(x, y) || (reach && reach[y * world.map.width + x] !== 1)) continue;
        used.add(`${x},${y}`);
        return { x, y };
      }
    }
    return null;
  };
  const add = (role: UnitRole, count: number): void => {
    for (let i = 0; i < count; i++) {
      const p = spot(used.size);
      if (p) world.addUnit(teamId, role, p.x, p.y);
    }
  };
  add('villager', Math.max(0, TEST_BASE.townspeople - world.teamVillagers(teamId).length));
  add('archer', TEST_BASE.archers);
  add('swordsman', TEST_BASE.swordsmen);

  for (const k of ['wood', 'food', 'stone', 'gold'] as const) team.resources[k] = saved[k];
}
