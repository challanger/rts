import { GameMap, type ResourcePlacement, type SpawnPoint, type Terrain } from '../src/core/GameMap';
import { World } from '../src/core/World';
import type { ResourceKind } from '../src/core/types';

const KINDS: Record<string, ResourceKind> = { T: 'tree', S: 'stone', G: 'gold', B: 'berries', F: 'fish' };

/**
 * Build a GameMap from ASCII art.
 *   .  grass        ~  water        T tree   S stone   G gold   B berries   F fish (on water)
 *   0..9  grass + spawn point for that team (town hall is centred here)
 */
export function mapFromAscii(rows: string[]): GameMap {
  const height = rows.length;
  const width = rows[0].length;
  const terrain: Terrain[] = [];
  const resources: ResourcePlacement[] = [];
  const spawns: SpawnPoint[] = [];
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error('ragged ascii map');
    [...row].forEach((ch, x) => {
      terrain.push(ch === '~' || ch === 'F' ? 'water' : 'grass');
      if (ch in KINDS) resources.push({ kind: KINDS[ch], x, y });
      if (/[0-9]/.test(ch)) spawns.push({ teamId: Number(ch), x, y });
    });
  });
  return new GameMap({ width, height, terrain, resources, spawns });
}

/** Deterministic rng so wandering is reproducible. */
export function seededRng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export const BLANK = (w: number, h: number, extra: Record<string, string> = {}): string[] =>
  Array.from({ length: h }, (_, y) => {
    const row = Array.from({ length: w }, () => '.');
    for (const [k, v] of Object.entries(extra)) {
      const [x, yy] = k.split(',').map(Number);
      if (yy === y) row[x] = v;
    }
    return row.join('');
  });

/** World with team 0 (human) based at the first spawn in the map. */
export function worldFromAscii(rows: string[], opts: { teams?: number[] } = {}): World {
  const map = mapFromAscii(rows);
  const world = new World(map, seededRng(7));
  for (const id of opts.teams ?? [0]) {
    world.addTeam({ id, name: `Team ${id}`, color: 0xff0000 + id, isHuman: id === 0 });
    const spawn = map.spawns.find((s) => s.teamId === id);
    if (spawn) world.spawnStartingBase(id, spawn);
  }
  return world;
}

export function run(world: World, seconds: number, step = 0.1): void {
  for (let t = 0; t < seconds - 1e-9; t += step) world.update(step);
}

/** Tops a team up to `count` villagers by training them (the start is only a single villager). */
export function withVillagers(world: World, teamId: number, count: number): World {
  while (world.teamVillagers(teamId).length < count) {
    world.getTeam(teamId).resources.add('food', 50);
    const before = world.teamVillagers(teamId).length;
    if (!world.trainVillager(teamId).ok) throw new Error('population full while adding test villagers');
    for (let t = 0; world.teamVillagers(teamId).length === before && t < 30; t += 0.1) world.update(0.1);
  }
  return world;
}
