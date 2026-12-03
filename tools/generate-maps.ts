/**
 * Generates the extra maps: public/assets/maps/level2.json (Open Plains), level3.json (River Fords), level4.json (Deep Forest).
 * (level1.json, Lakeside, comes from generate-level.ts.) Run with:  npx tsx tools/generate-maps.ts
 *
 * Every map is four-way symmetric (mirrored left-right and top-bottom) with four starting points, one in each quarter,
 * so whichever two the game deals out are equally well off. They are Tiled maps like level1.json and can be edited in Tiled.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TILE_COUNT, TILE_IDS } from '../src/game/art';
import { RESOURCE_KINDS } from '../src/core/config';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../public/assets/maps');
mkdirSync(OUT, { recursive: true });
const T = 32;
const { grass: GRASS, water: WATER, tree: TREE, stone: STONE, gold: GOLD, berries: BERRIES, fish: FISH } = TILE_IDS;

class Builder {
  readonly terrain: number[];
  readonly res: number[];
  readonly spawns: { x: number; y: number }[] = [];
  private seed: number;
  constructor(readonly name: string, readonly W: number, readonly H: number, seed: number) {
    this.terrain = new Array(W * H).fill(GRASS);
    this.res = new Array(W * H).fill(0);
    this.seed = seed;
  }
  rnd = (): number => {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  };
  idx = (x: number, y: number): number => y * this.W + x;
  inMap = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < this.W && y < this.H;
  /** Applies an edit to a tile and its three mirror images. */
  quad(fn: (x: number, y: number) => void, x: number, y: number): void {
    for (const [px, py] of [[x, y], [this.W - 1 - x, y], [x, this.H - 1 - y], [this.W - 1 - x, this.H - 1 - y]]) if (this.inMap(px, py)) fn(px, py);
  }
  isGrass = (x: number, y: number): boolean => this.inMap(x, y) && this.terrain[this.idx(x, y)] === GRASS;
  nearSpawn = (x: number, y: number, r: number): boolean => this.spawns.some((s) => Math.abs(s.x - x) <= r && Math.abs(s.y - y) <= r);
  setSpawn(x: number, y: number): void {
    this.spawns.length = 0;
    const seen = new Set<string>();
    this.quad((px, py) => { if (!seen.has(`${px},${py}`)) { seen.add(`${px},${py}`); this.spawns.push({ x: px, y: py }); } }, x, y);
  }
  water(x: number, y: number): void { this.quad((px, py) => { this.terrain[this.idx(px, py)] = WATER; this.res[this.idx(px, py)] = 0; }, x, y); }
  land(x: number, y: number): void { this.quad((px, py) => { this.terrain[this.idx(px, py)] = GRASS; }, x, y); }
  lake(cx: number, cy: number, rx: number, ry: number): void {
    for (let y = cy - ry - 1; y <= cy + ry + 1; y++) for (let x = cx - rx - 1; x <= cx + rx + 1; x++) {
      if (this.inMap(x, y) && ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + (this.rnd() - 0.5) * 0.25 < 1) this.water(x, y);
    }
  }
  put(tile: number, x: number, y: number): void {
    this.quad((px, py) => { if (this.isGrass(px, py) && this.res[this.idx(px, py)] === 0 && !this.nearSpawn(px, py, 3)) this.res[this.idx(px, py)] = tile; }, x, y);
  }
  cluster(tile: number, cx: number, cy: number, r: number, density: number): void {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && this.rnd() < density) this.put(tile, x, y);
  }
  clearTrees(x: number, y: number): void { this.quad((px, py) => { if (this.res[this.idx(px, py)] === TREE) this.res[this.idx(px, py)] = 0; }, x, y); }
  /** Land the first starting point can walk to, trees and ore counting as walls. */
  reach(): Uint8Array {
    const seen = new Uint8Array(this.W * this.H);
    const s = this.spawns[0];
    const stack: [number, number][] = [[s.x + 2, s.y + 2]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (!this.isGrass(x, y) || this.res[this.idx(x, y)] !== 0 || seen[this.idx(x, y)]) continue;
      seen[this.idx(x, y)] = 1;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    return seen;
  }
  /** Cuts a narrow path through trees from (tx, ty) to the open ground the first start can reach. */
  connect(tx: number, ty: number): void {
    const seen = this.reach();
    if (seen[this.idx(tx, ty)]) return;
    const prev = new Map<number, number>([[this.idx(tx, ty), -1]]);
    const queue = [this.idx(tx, ty)];
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head], cx = cur % this.W, cy = Math.floor(cur / this.W);
      if (seen[cur]) {
        for (let at = cur; at !== -1; at = prev.get(at)!) {
          const ax = at % this.W, ay = Math.floor(at / this.W);
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) this.clearTrees(ax + dx, ay + dy);
        }
        return;
      }
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
        if (!this.isGrass(nx, ny) || prev.has(this.idx(nx, ny))) continue;
        const r = this.res[this.idx(nx, ny)];
        if (r !== 0 && r !== TREE) continue;
        prev.set(this.idx(nx, ny), cur);
        queue.push(this.idx(nx, ny));
      }
    }
  }
  /** Final tidy: clear the starts, join up every start and deposit, add fish, write the Tiled file. */
  finish(file: string): void {
    const { W, H } = this;
    for (const s of this.spawns) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      if (!this.inMap(s.x + dx, s.y + dy)) continue;
      this.terrain[this.idx(s.x + dx, s.y + dy)] = GRASS;
      this.res[this.idx(s.x + dx, s.y + dy)] = 0;
    }
    // a clear ring round every berry bush and ore deposit so a forest cannot bury it
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = this.res[this.idx(x, y)];
      if (t !== STONE && t !== GOLD && t !== BERRIES) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (this.inMap(x + dx, y + dy) && this.res[this.idx(x + dx, y + dy)] === TREE) this.res[this.idx(x + dx, y + dy)] = 0;
    }
    for (const s of this.spawns.slice(1)) this.connect(s.x + 2, s.y + 2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (([STONE, GOLD, BERRIES] as number[]).includes(this.res[this.idx(x, y)])) {
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (this.isGrass(nx, ny) && [0, TREE].includes(this.res[this.idx(nx, ny)])) { this.connect(nx, ny); break; }
    }
    // fish on shore water that has a free bank to stand on
    const reach = this.reach();
    let last: [number, number] | null = null;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (this.terrain[this.idx(x, y)] !== WATER || this.res[this.idx(x, y)] !== 0) continue;
      const bank = [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => this.inMap(x + dx, y + dy) && reach[this.idx(x + dx, y + dy)]));
      if (!bank || (last && Math.abs(last[0] - x) + Math.abs(last[1] - y) < 5)) continue;
      if (this.rnd() < 0.7) { this.res[this.idx(x, y)] = FISH; last = [x, y]; }
    }
    this.write(file);
  }
  private write(file: string): void {
    const { W, H } = this;
    const gid = (id: number) => id + 1;
    const prop = (name: string, type: string, value: string | number) => ({ name, type, value });
    const tile = (id: number, props: ReturnType<typeof prop>[]) => ({ id, properties: props });
    const tiles = [
      tile(GRASS, [prop('terrain', 'string', 'grass')]),
      tile(WATER, [prop('terrain', 'string', 'water')]),
      ...([[TREE, 'tree'], [STONE, 'stone'], [GOLD, 'gold'], [BERRIES, 'berries'], [FISH, 'fish']] as const).map(([id, k]) => tile(id, [prop('amount', 'int', RESOURCE_KINDS[k].defaultAmount), prop('resource', 'string', k)])),
    ];
    const map = {
      compressionlevel: -1, width: W, height: H, tilewidth: T, tileheight: T, infinite: false, orientation: 'orthogonal', renderorder: 'right-down', type: 'map', version: '1.10', tiledversion: '1.11.0',
      nextlayerid: 4, nextobjectid: this.spawns.length + 1,
      tilesets: [{ firstgid: 1, name: 'tiles', image: 'tiles.png', imagewidth: T * TILE_COUNT, imageheight: T, tilewidth: T, tileheight: T, columns: TILE_COUNT, tilecount: TILE_COUNT, margin: 0, spacing: 0, tiles }],
      layers: [
        { id: 1, name: 'terrain', type: 'tilelayer', width: W, height: H, x: 0, y: 0, opacity: 1, visible: true, data: this.terrain.map(gid) },
        { id: 2, name: 'resources', type: 'tilelayer', width: W, height: H, x: 0, y: 0, opacity: 1, visible: true, data: this.res.map((t) => (t === 0 ? 0 : gid(t))) },
        {
          id: 3, name: 'spawns', type: 'objectgroup', draworder: 'topdown', opacity: 1, visible: true, x: 0, y: 0,
          objects: this.spawns.map((s, i) => ({ id: i + 1, name: `townhall-team-${i}`, type: '', point: true, rotation: 0, visible: true, x: s.x * T + T / 2, y: s.y * T + T / 2, width: 0, height: 0, properties: [prop('team', 'int', i)] })),
        },
      ],
    };
    writeFileSync(resolve(OUT, file), JSON.stringify(map));
    const count = (k: number) => this.res.filter((r) => r === k).length;
    console.log(`${this.name}: ${file}  ${W}x${H}  trees ${count(TREE)} gold ${count(GOLD)} stone ${count(STONE)} berries ${count(BERRIES)} fish ${count(FISH)}`);
  }
}

/** The ore, berries and a small grove every start gets (written for the first start; the mirror images follow). */
function startKit(b: Builder, s: { x: number; y: number }, dir: { x: number; y: number }): void {
  const at = (dx: number, dy: number) => [s.x + dir.x * dx, s.y + dir.y * dy] as const;
  b.cluster(BERRIES, ...at(7, 2), 1, 1);
  for (const [dx, dy] of [[-2, 7], [-1, 7], [-2, 8], [-1, 8]]) b.put(GOLD, ...at(dx, dy));
  for (const [dx, dy] of [[8, 7], [9, 7], [8, 8]]) b.put(STONE, ...at(dx, dy));
}

// ───────────── Open Plains: small, open, few trees; a lake in the middle ─────────────
{
  const b = new Builder('Open Plains', 48, 48, 20261201);
  b.setSpawn(9, 9);
  b.lake(23, 23, 4, 3);
  startKit(b, b.spawns[0], { x: 1, y: 1 });
  b.cluster(TREE, 16, 7, 3, 0.55);
  b.cluster(TREE, 5, 18, 3, 0.55);
  b.cluster(TREE, 14, 16, 2, 0.6);
  for (let i = 0; i < 16; i++) b.cluster(TREE, 3 + Math.floor(b.rnd() * 18), 3 + Math.floor(b.rnd() * 18), 1, 0.5);
  b.cluster(GOLD, 23, 11, 1, 0.8); // contested ore on the middle lines between starts
  b.cluster(STONE, 11, 23, 1, 0.8);
  b.cluster(BERRIES, 23, 7, 1, 1);
  b.finish('level2.json');
}

// ───────────── River Fords: a river down the middle with two crossings ─────────────
{
  const b = new Builder('River Fords', 64, 64, 20261202);
  b.setSpawn(10, 12);
  for (let y = 0; y < 64; y++) {
    const bend = Math.round(Math.sin(y / 5) * 1);
    for (const dx of [0, 1, 2, 3]) { // the river and its mirror image join up into one stream
      const x = 30 + bend + dx;
      if (!(y >= 14 && y <= 17)) b.water(x, y); // the fords
    }
  }
  for (let y = 0; y < 64; y++) for (const x of [30, 31, 32, 33]) if (y >= 13 && y <= 18) b.land(x, y); // make the ford banks land across the whole river
  b.lake(18, 30, 4, 3);
  startKit(b, b.spawns[0], { x: 1, y: 1 });
  b.cluster(TREE, 17, 8, 4, 0.8);
  b.cluster(TREE, 6, 26, 5, 0.8);
  b.cluster(TREE, 22, 22, 4, 0.7);
  b.cluster(TREE, 12, 40, 5, 0.8);
  for (let i = 0; i < 14; i++) b.cluster(TREE, 3 + Math.floor(b.rnd() * 24), 3 + Math.floor(b.rnd() * 56), 1, 0.5);
  b.cluster(GOLD, 27, 15, 1, 0.9); // at the fords: worth fighting for
  b.cluster(STONE, 26, 20, 1, 0.8);
  b.cluster(BERRIES, 20, 14, 1, 1);
  b.finish('level3.json');
}

// ───────────── Deep Forest: thick woods with a clearing for each start and a rich glade in the middle ─────────────
{
  const b = new Builder('Deep Forest', 64, 64, 20261203);
  b.setSpawn(11, 11);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (b.rnd() < 0.82) b.quad((px, py) => { b.res[b.idx(px, py)] = TREE; }, x, y);
  b.lake(20, 30, 3, 2);
  b.lake(31, 10, 2, 2);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (b.terrain[b.idx(x, y)] === WATER) b.res[b.idx(x, y)] = 0;
  // roads: a lane from every start towards the middle (one along each axis) so nothing is walled in
  for (let i = 0; i < 64; i++) for (let w = 0; w < 3; w++) { b.clearTrees(i, 10 + w); b.clearTrees(10 + w, i); }
  // a clearing round each start (the mirrors follow) and the middle glade
  const clear = (cx: number, cy: number, r: number) => { for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) b.clearTrees(x, y); };
  clear(14, 14, 10);
  clear(31, 31, 7);
  startKit(b, b.spawns[0], { x: 1, y: 1 });
  b.cluster(GOLD, 28, 28, 2, 0.8);
  b.cluster(STONE, 24, 31, 1, 0.8);
  b.cluster(BERRIES, 31, 25, 1, 1);
  b.finish('level4.json');
}
