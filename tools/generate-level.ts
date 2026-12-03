/**
 * Generates the starter assets:
 *   public/assets/maps/tiles.png   (32x32 medieval tileset, 7 tiles in a row, drawn by src/game/art.ts)
 *   public/assets/maps/level1.json (Tiled map: layers terrain / resources / spawns)
 *
 * You don't need to re-run this once you start editing level1.json in Tiled; it exists so the
 * assets are reproducible. Run with:  npm run gen:level
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { TILE_COUNT, TILE_IDS, tilesheetSvg } from '../src/game/art';
import { RESOURCE_KINDS } from '../src/core/config';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../public/assets/maps');
mkdirSync(OUT, { recursive: true });

const T = 32;

// Tile ids inside the tileset (Tiled gid = id + 1); the artwork lives in src/game/art.ts
const { grass: GRASS, water: WATER, tree: TREE, stone: STONE, gold: GOLD, berries: BERRIES, fish: FISH } = TILE_IDS;

// ───────────────────────────── level layout ─────────────────────────────
const W = 64;
const H = 64;
const rot = (x: number, y: number): [number, number] => [W - 1 - x, H - 1 - y]; // 180° rotation => fair 2-player map

let seed = 20261122;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x100000000;
};

const terrain = new Array<number>(W * H).fill(GRASS);
const resources = new Array<number>(W * H).fill(0);
const idx = (x: number, y: number) => y * W + x;
const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;

// Four starting points, one in each corner (the numbers are only labels: the game deals them out to the teams at random).
const SPAWNS = [
  { team: 0, x: 11, y: 52 },
  { team: 1, ...(() => { const [x, y] = rot(11, 52); return { x, y }; })() },
  { team: 2, x: 11, y: H - 1 - 52 },
  { team: 3, x: W - 1 - 11, y: 52 },
];
const nearSpawn = (x: number, y: number, r: number) => SPAWNS.some((s) => Math.abs(s.x - x) <= r && Math.abs(s.y - y) <= r);

/** Applies a terrain edit and its 180° rotated twin. */
function both(fn: (x: number, y: number) => void, x: number, y: number) {
  fn(x, y);
  const [rx, ry] = rot(x, y);
  fn(rx, ry);
}

function lake(cx: number, cy: number, rx: number, ry: number) {
  for (let y = cy - ry - 1; y <= cy + ry + 1; y++)
    for (let x = cx - rx - 1; x <= cx + rx + 1; x++) {
      const wobble = (rnd() - 0.5) * 0.25;
      if (inMap(x, y) && ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + wobble < 1) both((px, py) => inMap(px, py) && (terrain[idx(px, py)] = WATER), x, y);
    }
}

// A river runs in from the top edge (and, rotated, the bottom edge) and stops short of the centre.
for (let y = 0; y <= 24; y++) {
  const cx = 31 + Math.round(Math.sin(y / 3) * 1.5);
  for (const dx of [0, 1]) both((px, py) => (terrain[idx(px, py)] = WATER), cx + dx, y);
}
lake(46, 30, 9, 6);
lake(15, 41, 3, 2); // little pond; rotated twin lands near team 1

const isGrass = (x: number, y: number) => inMap(x, y) && terrain[idx(x, y)] === GRASS && resources[idx(x, y)] === 0;

function put(tile: number, x: number, y: number) {
  both((px, py) => {
    if (isGrass(px, py) && !nearSpawn(px, py, 3)) resources[idx(px, py)] = tile;
  }, x, y);
}

function cluster(tile: number, cx: number, cy: number, r: number, density: number) {
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && rnd() < density) put(tile, x, y);
}

const s0 = SPAWNS[0];
// Starting resources around team 0 (team 1 gets the rotated copy)
cluster(BERRIES, s0.x + 7, s0.y - 4, 1, 1);          // berry patch
put(GOLD, s0.x - 7, s0.y - 5); put(GOLD, s0.x - 6, s0.y - 5); put(GOLD, s0.x - 7, s0.y - 4); put(GOLD, s0.x - 6, s0.y - 4);
put(STONE, s0.x + 6, s0.y + 6); put(STONE, s0.x + 7, s0.y + 6); put(STONE, s0.x + 6, s0.y + 7);
// Two dense groves per team (a large one north and a small one south-west), each cut by a cross of
// walkable lanes so villagers can reach the trees inside. The rest of the map stays open.
function grove(cx: number, cy: number, r: number) {
  cluster(TREE, cx, cy, r, 0.92);
  for (let i = -r; i <= r; i++) for (const [x, y] of [[cx + i, cy], [cx, cy + i]]) both((px, py) => { if (resources[idx(px, py)] === TREE) resources[idx(px, py)] = 0; }, x, y);
}
grove(s0.x + 3, s0.y - 12, 6);
grove(s0.x - 7, s0.y + 3, 3);
// Contested middle + extras
cluster(GOLD, 46, 50, 2, 0.7);   // mid-field deposits, away from the centre (mirrored for the other team)
cluster(STONE, 14, 22, 2, 0.7);
cluster(BERRIES, 24, 20, 1, 1);
// Several large forests across the map (5x the area of the first version) (each mirrored for the other team), with lanes cut through them
for (const [x, y, r] of [[8, 30, 16], [22, 8, 13], [20, 28, 13], [4, 8, 11], [36, 52, 13], [26, 46, 11]] as const) grove(x, y, r);
for (let i = 0; i < 12; i++) cluster(TREE, 4 + Math.floor(rnd() * 56), 4 + Math.floor(rnd() * 56), 1, 0.5); // a few stray trees

// Open ground in the middle of the map (the contested centre): no trees within 11 tiles of it.
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - 31.5, y - 31.5) <= 11 && resources[idx(x, y)] === TREE) resources[idx(x, y)] = 0;

// Forest roads: a grid of open lanes (3 wide; one runs through each spawn, mirrored for the other team) so big forests never
// wall anything off and villagers always have a way in.
const ROAD_WIDTH = 3; // tiles
for (let i = 0; i < W; i++) for (const k of [11]) for (let w = 0; w < ROAD_WIDTH; w++) {
  for (const [x, y] of [[i, k + w], [k + w, i]]) both((px, py) => { if (resources[idx(px, py)] === TREE) resources[idx(px, py)] = 0; }, x, y);
}

// Keep a clear ring around every berry bush and ore deposit so a forest can't bury it.
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const t = resources[idx(x, y)];
  if (t !== STONE && t !== GOLD && t !== BERRIES) continue;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (inMap(x + dx, y + dy) && resources[idx(x + dx, y + dy)] === TREE) resources[idx(x + dx, y + dy)] = 0;
}

// The two extra starting points get a copy of the layout round a corner start, flipped, so all four are equally well off
// (water, ore, berries and groves within 13 tiles). Start 2 copies start 0 flipped top to bottom, start 3 copies start 1 likewise.
{
  const R = 13;
  const [rx, ry] = rot(s0.x, s0.y);
  for (const [sx, sy] of [[s0.x, s0.y], [rx, ry]] as const) {
    const copy: [number, number, number, number][] = [];
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = sx + dx, y = sy + dy;
      if (inMap(x, y)) copy.push([x, y, terrain[idx(x, y)], resources[idx(x, y)]]);
    }
    for (const [x, y, t, r] of copy) {
      const fy = H - 1 - y;
      if (!inMap(x, fy)) continue;
      terrain[idx(x, fy)] = t;
      resources[idx(x, fy)] = r;
    }
  }
}

// Anything still walled in (the other spawn, or ore/berries buried in a forest) gets one narrow path cut
// to the open ground reachable from team 0's spawn. Trees only: water is never crossed.
function walkable(): Uint8Array {
  const seen = new Uint8Array(W * H);
  const stack: [number, number][] = [[s0.x + 2, s0.y + 2]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (!isGrass(x, y) || seen[idx(x, y)]) continue;
    seen[idx(x, y)] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}
function connect(tx: number, ty: number) {
  const seen = walkable();
  if (seen[idx(tx, ty)]) return;
  const prev = new Map<number, number>();
  const queue: number[] = [idx(tx, ty)];
  prev.set(idx(tx, ty), -1);
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head], cx = cur % W, cy = Math.floor(cur / W);
    if (seen[cur]) {
      for (let at = cur; at !== -1; at = prev.get(at)!) {
        const ax = at % W, ay = Math.floor(at / W);
        for (const [x, y] of [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [ax + dx, ay + dy] as const))) both((px, py) => { if (inMap(px, py) && resources[idx(px, py)] === TREE) resources[idx(px, py)] = 0; }, x, y);
      }
      return;
    }
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      if (!inMap(nx, ny) || terrain[idx(nx, ny)] !== GRASS || prev.has(idx(nx, ny))) continue;
      const r = resources[idx(nx, ny)];
      if (r !== 0 && r !== TREE) continue;
      prev.set(idx(nx, ny), cur);
      queue.push(idx(nx, ny));
    }
  }
  // nothing to connect to: leave it (the tests will flag it)
}
{
  for (const sp of SPAWNS.slice(1)) connect(sp.x + 2, sp.y + 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (([STONE, GOLD, BERRIES] as number[]).includes(resources[idx(x, y)])) {
    // stand on a free tile next to the deposit
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (inMap(nx, ny) && terrain[idx(nx, ny)] === GRASS && [0, TREE].includes(resources[idx(nx, ny)])) { connect(nx, ny); break; }
  }
}

// Land a villager can actually walk on, flood-filled from team 0's spawn (4-way = conservative).
const reachable = new Uint8Array(W * H);
{
  const stack: [number, number][] = [[s0.x + 2, s0.y + 2]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (!isGrass(x, y) || reachable[idx(x, y)]) continue;
    reachable[idx(x, y)] = 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
}

// Fish on shoreline water tiles
const shore: [number, number][] = [];
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    if (terrain[idx(x, y)] !== WATER || resources[idx(x, y)] !== 0) continue;
    // Needs a bank tile that's reachable on foot (not walled in by trees) to stand on while fishing.
    const freeBank = [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => inMap(x + dx, y + dy) && reachable[idx(x + dx, y + dy)]));
    if (freeBank) shore.push([x, y]);
  }
let lastFish: [number, number] | null = null;
for (const [x, y] of shore) {
  if (lastFish && Math.abs(lastFish[0] - x) + Math.abs(lastFish[1] - y) < 5) continue;
  if (rnd() < 0.7) { resources[idx(x, y)] = FISH; lastFish = [x, y]; }
}

// ───────────────────────────── write Tiled JSON ─────────────────────────────
const gid = (id: number) => id + 1;
const prop = (name: string, type: string, value: string | number) => ({ name, type, value });

const tiles = [
  { id: GRASS, properties: [prop('terrain', 'string', 'grass')] },
  { id: WATER, properties: [prop('terrain', 'string', 'water')] },
  { id: TREE, properties: [prop('amount', 'int', RESOURCE_KINDS.tree.defaultAmount), prop('resource', 'string', 'tree')] },
  { id: STONE, properties: [prop('amount', 'int', RESOURCE_KINDS.stone.defaultAmount), prop('resource', 'string', 'stone')] },
  { id: GOLD, properties: [prop('amount', 'int', RESOURCE_KINDS.gold.defaultAmount), prop('resource', 'string', 'gold')] },
  { id: BERRIES, properties: [prop('amount', 'int', RESOURCE_KINDS.berries.defaultAmount), prop('resource', 'string', 'berries')] },
  { id: FISH, properties: [prop('amount', 'int', RESOURCE_KINDS.fish.defaultAmount), prop('resource', 'string', 'fish')] },
];

const map = {
  compressionlevel: -1,
  width: W,
  height: H,
  tilewidth: T,
  tileheight: T,
  infinite: false,
  orientation: 'orthogonal',
  renderorder: 'right-down',
  type: 'map',
  version: '1.10',
  tiledversion: '1.11.0',
  nextlayerid: 4,
  nextobjectid: SPAWNS.length + 1,
  tilesets: [
    {
      firstgid: 1,
      name: 'tiles',
      image: 'tiles.png',
      imagewidth: T * TILE_COUNT,
      imageheight: T,
      tilewidth: T,
      tileheight: T,
      columns: TILE_COUNT,
      tilecount: TILE_COUNT,
      margin: 0,
      spacing: 0,
      tiles,
    },
  ],
  layers: [
    { id: 1, name: 'terrain', type: 'tilelayer', width: W, height: H, x: 0, y: 0, opacity: 1, visible: true, data: terrain.map(gid) },
    { id: 2, name: 'resources', type: 'tilelayer', width: W, height: H, x: 0, y: 0, opacity: 1, visible: true, data: [] as number[] },
    {
      id: 3,
      name: 'spawns',
      type: 'objectgroup',
      draworder: 'topdown',
      opacity: 1,
      visible: true,
      x: 0,
      y: 0,
      objects: SPAWNS.map((s, i) => ({
        id: i + 1,
        name: `townhall-team-${s.team}`,
        type: '',
        point: true,
        rotation: 0,
        visible: true,
        x: s.x * T + T / 2,
        y: s.y * T + T / 2,
        width: 0,
        height: 0,
        properties: [prop('team', 'int', s.team)],
      })),
    },
  ],
};

// Resource layer: cells without a resource must be gid 0 (empty), not gid(0) which is grass.
map.layers[1].data = resources.map((t) => (t === 0 ? 0 : gid(t)));

writeFileSync(resolve(OUT, 'level1.json'), JSON.stringify(map));
await sharp(Buffer.from(tilesheetSvg())).png().toFile(resolve(OUT, 'tiles.png'));
console.log(`Wrote ${OUT}/level1.json and tiles.png`);
