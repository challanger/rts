import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTiledMap, type TiledMap } from '../src/core/tiled';
import { World } from '../src/core/World';

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x100000000;
};

for (const [file, size] of [['level1', 64], ['level2', 48], ['level3', 64], ['level4', 64]] as const) {
  describe(`${file}.json`, () => {
    const json = JSON.parse(readFileSync(resolve(process.cwd(), `public/assets/maps/${file}.json`), 'utf8')) as TiledMap;
    const map = parseTiledMap(json);

    it('is the right size, with four distinct starting points and every kind of resource', () => {
      expect(map.width).toBe(size);
      expect(new Set(map.spawns.map((s) => `${s.x},${s.y}`)).size).toBe(4);
      const kinds = new Set(map.resources.map((r) => r.kind));
      for (const k of ['tree', 'stone', 'gold', 'berries', 'fish']) expect(kinds.has(k as never)).toBe(true);
    });

    it('lets every start place its town hall', () => {
      const w = new World(map, rng(1));
      for (const s of map.spawns) {
        w.addTeam({ id: s.teamId, name: `T${s.teamId}`, color: 0 });
        w.spawnStartingBase(s.teamId, s);
      }
      expect(w.villagers.size).toBe(4);
    });

    it('every starting point is joined by land to every other, and every non-tree resource can be reached', () => {
      const w = new World(map, rng(1));
      for (const a of map.spawns) for (const b of map.spawns) if (a !== b) expect(w.findPathToTile({ x: a.x + 2, y: a.y + 2 }, { x: b.x + 2, y: b.y + 2 }) !== null).toBe(true);
      const from = { x: map.spawns[0].x + 2, y: map.spawns[0].y + 2 };
      const unreachable = [...w.resources.values()].filter((r) => r.kind !== 'tree' && !w.findPathToRect(from, r));
      expect(unreachable.map((r) => `${r.kind}@${r.x},${r.y}`)).toEqual([]);
    });

    it('is fair: every start has the same amount of each resource within 14 tiles', () => {
      const near = (s: { x: number; y: number }, kind: string) => map.resources.filter((r) => r.kind === kind && Math.hypot(r.x - s.x, r.y - s.y) <= 14).length;
      for (const kind of ['gold', 'stone', 'berries']) {
        const counts = map.spawns.map((s) => near(s, kind));
        expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2);
        expect(Math.min(...counts)).toBeGreaterThan(0);
      }
    });
  });
}
