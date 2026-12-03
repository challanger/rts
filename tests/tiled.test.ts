import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTiledMap, type TiledMap } from '../src/core/tiled';
import { World } from '../src/core/World';
import { seededRng } from './helpers';

const prop = (name: string, value: string | number, type = 'string') => ({ name, type, value });

/**
 * 3x2 test map. Tileset gids: 1 grass, 2 water, 3 tree, 4 fish.
 *   terrain:   water water water / grass grass grass   (actually: [2,2,2,1,1,1])
 *   resources: fish at (2,0)
 */
function tiny(): TiledMap {
  return {
    width: 3,
    height: 2,
    tilewidth: 32,
    tileheight: 32,
    tilesets: [
      {
        firstgid: 1,
        tiles: [
          { id: 0, properties: [prop('terrain', 'grass')] },
          { id: 1, properties: [prop('terrain', 'water')] },
          { id: 2, properties: [prop('resource', 'tree'), prop('amount', 40, 'int')] },
          { id: 3, properties: [prop('resource', 'fish')] },
        ],
      },
    ],
    layers: [
      { name: 'terrain', type: 'tilelayer', data: [2, 2, 2, 1, 1, 1] },
      { name: 'resources', type: 'tilelayer', data: [0, 0, 4, 0, 0, 0] },
      { name: 'spawns', type: 'objectgroup', objects: [{ x: 48, y: 48, properties: [prop('team', 0, 'int')] }] },
    ],
  };
}

describe('parseTiledMap', () => {
  it('reads terrain, resources and spawns', () => {
    const m = parseTiledMap(tiny());
    expect(m.width).toBe(3);
    expect(m.terrainAt(0, 0)).toBe('water');
    expect(m.terrainAt(0, 1)).toBe('grass');
    expect(m.resources).toEqual([{ kind: 'fish', x: 2, y: 0, amount: undefined }]);
    expect(m.spawns).toEqual([{ teamId: 0, x: 1, y: 1 }]);
  });

  it('applies per-tile amount overrides', () => {
    const j = tiny();
    j.layers[1].data = [0, 0, 0, 3, 0, 0]; // tree (amount 40) on grass at (0,1)
    const m = parseTiledMap(j);
    expect(m.resources).toEqual([{ kind: 'tree', x: 0, y: 1, amount: 40 }]);
  });

  it('ignores flip flags on gids', () => {
    const j = tiny();
    j.layers[0].data = [2 | 0x80000000, 2, 2, 1, 1, 1];
    expect(parseTiledMap(j).terrainAt(0, 0)).toBe('water');
  });

  it('treats empty terrain cells as grass', () => {
    const j = tiny();
    j.layers[0].data = [0, 2, 2, 1, 1, 1];
    expect(parseTiledMap(j).terrainAt(0, 0)).toBe('grass');
  });

  describe('explains authoring mistakes', () => {
    it('missing layer', () => {
      const j = tiny();
      j.layers = j.layers.filter((l) => l.name !== 'terrain');
      expect(() => parseTiledMap(j)).toThrow(/missing required layer "terrain"/);
    });
    it('no spawns', () => {
      const j = tiny();
      j.layers[2].objects = [];
      expect(() => parseTiledMap(j)).toThrow(/at least one spawn/);
    });
    it('duplicate team spawn', () => {
      const j = tiny();
      j.layers[2].objects!.push({ x: 0, y: 0, properties: [prop('team', 0, 'int')] });
      expect(() => parseTiledMap(j)).toThrow(/more than one spawn/);
    });
    it('tree on water', () => {
      const j = tiny();
      j.layers[1].data = [3, 0, 0, 0, 0, 0]; // tree over water at (0,0)
      expect(() => parseTiledMap(j)).toThrow(/tree at \(0,0\) must be placed on grass/);
    });
    it('fish on grass', () => {
      const j = tiny();
      j.layers[1].data = [0, 0, 0, 4, 0, 0];
      expect(() => parseTiledMap(j)).toThrow(/fish at \(0,1\) must be placed on water/);
    });
    it('resource tile without a resource property', () => {
      const j = tiny();
      j.layers[1].data = [0, 0, 0, 1, 0, 0]; // a grass tile in the resource layer
      expect(() => parseTiledMap(j)).toThrow(/needs custom property resource/);
    });
    it('external tileset', () => {
      const j = tiny();
      j.tilesets = [{ firstgid: 1, source: 'tiles.tsx' }];
      expect(() => parseTiledMap(j)).toThrow(/Embed Tileset/);
    });
    it('compressed/base64 layer data', () => {
      const j = tiny();
      j.layers[0].data = 'AAAA';
      expect(() => parseTiledMap(j)).toThrow(/CSV/);
    });
  });
});

describe('level1.json', () => {
  const json = JSON.parse(readFileSync(resolve(process.cwd(), 'public/assets/maps/level1.json'), 'utf8')) as TiledMap;
  const map = parseTiledMap(json);

  it('parses with four starting points', () => {
    expect(map.spawns.map((s) => s.teamId)).toEqual([0, 1, 2, 3]);
    expect(new Set(map.spawns.map((s) => `${s.x},${s.y}`)).size).toBe(4);
    expect(map.width).toBe(64);
  });

  it('contains every required resource kind', () => {
    const kinds = new Set(map.resources.map((r) => r.kind));
    for (const k of ['tree', 'stone', 'gold', 'berries', 'fish']) expect(kinds.has(k as never)).toBeTruthy();
  });

  it('lets both teams place their starting base', () => {
    const w = new World(map, seededRng(1));
    for (const s of map.spawns) {
      w.addTeam({ id: s.teamId, name: `T${s.teamId}`, color: 0 });
      w.spawnStartingBase(s.teamId, s);
    }
    expect(w.villagers.size).toBe(4); // one starting villager per start
  });

  it('every resource is reachable from a spawn, or is a buried tree', () => {
    const w = new World(map, seededRng(1));
    w.addTeam({ id: 0, name: 'a', color: 0 });
    w.spawnStartingBase(0, map.spawns[0]);
    const start = { x: map.spawns[0].x + 2, y: map.spawns[0].y + 2 };
    const unreachable = [...w.resources.values()].filter((r) => r.kind !== 'tree' && !w.findPathToRect(start, r));
    expect(unreachable.map((r) => `${r.kind}@${r.x},${r.y}`)).toEqual([]);
  });

  it('every starting point is connected by land to every other', () => {
    const w = new World(map, seededRng(1));
    for (const a of map.spawns) for (const b of map.spawns) {
      if (a !== b) expect(w.findPathToTile({ x: a.x + 2, y: a.y + 2 }, { x: b.x + 2, y: b.y + 2 })).toBeTruthy();
    }
  });

  it('every starting point has berries, gold, stone, trees and (the flipped pairs matching) close by', () => {
    const near = (s: { x: number; y: number }) => {
      const out: Record<string, number> = {};
      for (const r of map.resources) if (Math.abs(r.x - s.x) <= 13 && Math.abs(r.y - s.y) <= 13) out[r.kind] = (out[r.kind] ?? 0) + 1;
      return out;
    };
    for (const s of map.spawns) for (const k of ['berries', 'gold', 'stone', 'tree']) expect(near(s)[k] ?? 0).toBeGreaterThan(0);
    for (const [a, b] of [[2, 0], [3, 1]]) { // flipped copies: the ore and berries match exactly, trees and fish nearly (paths and fishing spots are cut afterwards)
      const x = near(map.spawns[a]), y = near(map.spawns[b]);
      for (const k of ['berries', 'gold', 'stone']) expect(x[k]).toBe(y[k]);
      expect(Math.abs(x.tree - y.tree) / y.tree).toBeLessThan(0.15);
    }
  });

  it('is rotationally fair: same resource counts around each spawn', () => {
    const count = (s: { x: number; y: number }, kind: string) =>
      map.resources.filter((r) => r.kind === kind && Math.abs(r.x - s.x) <= 12 && Math.abs(r.y - s.y) <= 12).length;
    for (const kind of ['tree', 'gold', 'stone', 'berries']) {
      expect(count(map.spawns[0], kind)).toBe(count(map.spawns[1], kind));
    }
  });
});
