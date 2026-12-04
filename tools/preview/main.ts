/**
 * Single-file canvas preview of the game. It runs the REAL simulation from src/core (same World,
 * villager AI, Tiled parser, level1.json) but draws with Canvas 2D instead of Phaser, so it can be
 * opened anywhere without a build. Controls: click/tap to select and command, drag to pan,
 * wheel/pinch to zoom, WASD to pan, V/H/F/1-6/X hotkeys.
 */
import { giveTestBase } from '../../src/core/testBase';
import { addGameOverBanner } from '../../src/game/gameOver';
import { addDebugBox, stockLine } from '../../src/game/debugBox';
import { addSpeedButtons } from '../../src/game/speedButtons';
import level1 from '../../public/assets/maps/level1.json';
import level2 from '../../public/assets/maps/level2.json';
import level3 from '../../public/assets/maps/level3.json';
import level4 from '../../public/assets/maps/level4.json';
import { MAPS, mapById } from '../../src/game/maps';
import { showMenus, takeStartMap } from '../../src/game/menus';
import { hideLoading } from '../../src/game/loading';
import { teamIdsFor, teamName } from '../../src/game/players';
import { AttackHorn, flashing } from '../../src/game/attackAlert';
import { addToolbar } from '../../src/game/toolbar';
import { buildingPictures, ghostName, pictureName } from '../../src/game/buildingKeys';
import { ARCHER, ARROW_FLIGHT, BUILDINGS, buildingSize, POPULATION_HARD_CAP, SOLDIERS, SWORDSMAN, VILLAGER, isSoldier, unitTrainTime } from '../../src/core/config';
import { lineTiles, rectContains } from '../../src/core/geometry';
import { parseTiledMap, type TiledMap } from '../../src/core/tiled';
import { EconomyController } from '../../src/core/ai';
import { assignStartPoints } from '../../src/core/spawns';
import { isComplete, type Building, type Villager } from '../../src/core/entities';
import { unitDestination } from '../../src/core/destination';
import { World } from '../../src/core/World';
import type { BuildingType, EntityId } from '../../src/core/types';
import { nextIdle } from '../../src/game/idle';
import { SHOULDER, armFrame, carryIcon, nextFacing, villagerPose, type HeldTool } from '../../src/game/animation';
import { CARRY_ICONS, HUD_ICONS, armSprite, carryIconSprite, hudIconSprite, idleMarkerSprite, netSprite, villagerBodySprite, queueIconSprite, buildingIcon, demolishIcon, hammerIcon, hourglassIcon } from '../../src/game/villagerArt';
import { HALF_H, HALF_W, buildingDepth, depthOf, tileToWorld, unitDepth, worldSize, worldToTile } from '../../src/game/iso';
import { fishJump } from '../../src/game/fishJump';
import { TREE_KINDS, bakeGround, buildingSprite, bushSprite, fishLeapSprite, fishPodSprite, fishSplashSprite, rocksSprite, treeKindFor, treeSprite, type Sprite } from '../../src/game/isoArt';

const LEVELS: Record<string, TiledMap> = { level1: level1 as unknown as TiledMap, level2: level2 as unknown as TiledMap, level3: level3 as unknown as TiledMap, level4: level4 as unknown as TiledMap };

/** The game itself, started once a map has been picked on the title / map screens. */
function startGame(levelJson: TiledMap, mapId: string, players = 2): void {
const TEAM_COLORS = ['#3a7bd5', '#d53a3a', '#3ab56a', '#e0b030'];
const TEAM_NUM = [0x3a7bd5, 0xd53a3a, 0x3ab56a, 0xe0b030];
const MM = { grass: '#4f8a38', water: '#2f73b8', tree: '#1f5a28', stone: '#a0a4aa', gold: '#ffd23a', berries: '#d8264a', fish: '#dfe9f3' };

const map = parseTiledMap(levelJson);
const world = new World(map);
(window as unknown as { __rts: unknown }).__rts = { world }; // for scripted browser checks
// ───────── debug / testing aids: all OFF for normal play (the game itself uses environment variables, src/game/flags.ts) ─────────
const TEST_BLUE_BASE = false; // blue starts with a ready-made base
const REVEAL_MAP = false; // draw no fog and show everything, to watch the computer player
const SPEED_BUTTONS = false; // 1x-16x speed buttons and the \ key
const DEBUG_BOX = false; // the computer player's decisions along the bottom of the screen
// four starting points: each team is dealt a different one at random
const starts = assignStartPoints(map.spawns, teamIdsFor(players));
for (const [teamId, s] of starts) {
  world.addTeam({ id: teamId, name: teamName(teamId, players), color: 0, isHuman: teamId === 0 });
  world.spawnStartingBase(teamId, s);
  if (teamId !== 0) {
    const ai = new EconomyController();
    world.setController(teamId, ai);
    if (DEBUG_BOX) addDebugBox(() => ({ stock: stockLine(world, teamId), lines: ai.explain(world, teamId) }));
  }
}
if (TEST_BLUE_BASE) giveTestBase(world, 0);
world.enableVictory();
addGameOverBanner(world, 0, mapId, players);
world.enableFog(); // each side only knows what it has seen
if (REVEAL_MAP) world.revealMapFor = 0;
const ME = 0;
const horn = new AttackHorn(world, ME);
const hall = world.teamBuildings(ME, 'townhall')[0];

// ───────── DOM ─────────
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const canvas = $<HTMLCanvasElement>('c');
const ctx = canvas.getContext('2d')!;

// Villager art, drawn by src/game/villagerArt.ts (the same code the Phaser game uses).
const vart: Record<string, Sprite> = {};
TEAM_NUM.forEach((c, t) => { vart[`villager-${t}`] = villagerBodySprite(c); vart[`spearman-${t}`] = villagerBodySprite(c, 'spearman'); vart[`archer-${t}`] = villagerBodySprite(c, 'archer'); vart[`swordsman-${t}`] = villagerBodySprite(c, 'swordsman'); });
for (const i of CARRY_ICONS) vart[`carry-${i}`] = carryIconSprite(i);
vart.net = netSprite();
vart.idle = idleMarkerSprite();
const CARRY_ICON_SCALE = 0.6; // load icon above a hauling villager, relative to its drawn size

const arms = new Map<string, Sprite>();
const armFor = (team: number, tool: HeldTool | null, frame: number): Sprite => {
  const key = `${team}-${tool ?? 'hand'}-${frame}`;
  let a = arms.get(key);
  if (!a) arms.set(key, (a = armSprite(TEAM_NUM[team], tool, frame)));
  return a;
};
const put = (sp: Sprite, x: number, y: number, sx: number, sy: number) => {
  ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy);
  ctx.drawImage(sp.canvas, -sp.ox, -sp.oy);
  ctx.restore();
};
// Isometric sprites, drawn by src/game/isoArt.ts (the same code the Phaser game uses).
const iso: Record<string, Sprite> = {};
TEAM_NUM.forEach((c, t) => { for (const pic of buildingPictures()) iso[`${pic.name}-${t}`] = buildingSprite(pic.type as 'house', c, pic.open, pic.variant); });
for (let k = 0; k < TREE_KINDS; k++) iso[`tree-${k}`] = treeSprite(k);
iso['rocks-stone'] = rocksSprite(false);
iso['rocks-gold'] = rocksSprite(true);
iso.bush = bushSprite();
iso.fishpod = fishPodSprite();
iso['fish-leap'] = fishLeapSprite();
iso['fish-splash'] = fishSplashSprite();
const ground = bakeGround(map);
const WORLD = worldSize(map.width, map.height);
const tw = (tx: number, ty: number) => tileToWorld(tx, ty, map.height);
const wt = (wx: number, wy: number) => worldToTile(wx, wy, map.height);
const facing = new Map<EntityId, { f: 1 | -1; lastX: number }>();

const sel = new Set<EntityId>();
let selBuilding: EntityId | null = null;
let placing: { type: BuildingType; x: number; y: number; builderId: EntityId; rotated: boolean; dragFrom: { x: number; y: number } | null; row: { x: number; y: number }[] | null } | null = null;
/** Demolish mode: click or drag over your buildings to have the selected villagers pull them down. */
let demolishing = false;
/** Rally mode: the next tap or click on the map sets where the selected building's new units go. */
let rallying = false;
let demoDrag: { x0: number; y0: number; x1: number; y1: number; wx: number; wy: number } | null = null;
let hoverW: { x: number; y: number } | null = null;
const cam = { ...tw(hall.x + hall.w / 2, hall.y + hall.h / 2), zoom: 1.3 }; // x,y = world px at screen centre

function toast(msg: string) {
  const el = $('msg');
  el.textContent = msg;
  el.style.opacity = '1';
  clearTimeout((toast as any).t);
  (toast as any).t = setTimeout(() => (el.style.opacity = '0'), 2000);
}

// ───────── geometry helpers ─────────
let W = 0, H = 0, dpr = 1;
const toWorld = (sx: number, sy: number) => ({ x: cam.x + (sx - W / 2) / cam.zoom, y: cam.y + (sy - H / 2) / cam.zoom });
const toScreen = (wx: number, wy: number) => ({ x: (wx - cam.x) * cam.zoom + W / 2, y: (wy - cam.y) * cam.zoom + H / 2 });
const minZoom = () => Math.max(0.3, W / WORLD.width, H / WORLD.height);
function zoomAt(sx: number, sy: number, z: number) {
  const b = toWorld(sx, sy);
  cam.zoom = Math.min(3, Math.max(minZoom(), z));
  const a = toWorld(sx, sy);
  cam.x += b.x - a.x;
  cam.y += b.y - a.y;
}
function clampCam() {
  const hw = W / 2 / cam.zoom, hh = H / 2 / cam.zoom;
  cam.x = Math.min(WORLD.width - hw, Math.max(hw, cam.x));
  cam.y = Math.min(WORLD.height - hh, Math.max(hh, cam.y));
}
function resize() {
  dpr = window.devicePixelRatio || 1;
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  cam.zoom = Math.max(cam.zoom, minZoom());
  clampCam();
}
const mmSize = () => Math.round(Math.min(160, Math.max(90, Math.min(W, H) * 0.3)));
const mmRect = () => {
  const s = mmSize();
  return { x: W - s - 8, y: H - s - 8, s };
};

// ───────── picking & commands ─────────
type Pick = { kind: 'villager' | 'building' | 'resource'; id: EntityId } | { kind: 'ground'; tx: number; ty: number };
/** Walls and gates can't be clicked: a click goes through to whatever is behind them (demolish mode aims at them by tile). */
const unclickable = (b: Building) => (b.type === 'wall' || b.type === 'gate') && isComplete(b);
/** An enemy wall or gate can be picked (to attack it), but only on its own tile or the one just behind it; ours never can. */
const clickableAt = (b: Building, dy: number) => !unclickable(b) || (b.teamId !== ME && dy <= 20);
function pickAt(wx: number, wy: number, generous = false): Pick {
  const reach = generous ? 26 : 15;
  let best: EntityId | null = null, bd = reach;
  for (const v of world.villagers.values()) {
    if (!world.viewPerson(ME, v)) continue;
    const f = tw(v.x, v.y);
    const d = Math.hypot(f.x - wx, f.y - 14 - wy);
    if (d < bd) { bd = d; best = v.id; }
  }
  if (best !== null) return { kind: 'villager', id: best };
  // sprites are tall: also test the tiles lower on screen so a click on a roof or treetop counts
  for (const dy of [0, HALF_H, 2 * HALF_H, 3 * HALF_H]) {
    const t = wt(wx, wy + dy), ix = Math.floor(t.x), iy = Math.floor(t.y);
    for (const r of world.resources.values()) if (r.x === ix && r.y === iy && world.viewExplored(ME, r.x, r.y) && (dy === 0 || r.kind === 'tree')) return { kind: 'resource', id: r.id };
  }
  for (const dy of [0, 20, 40, 60, 80, 100]) {
    const t = wt(wx, wy + dy), ix = Math.floor(t.x), iy = Math.floor(t.y);
    for (const b of world.buildings.values()) if (clickableAt(b, dy) && world.viewBuilding(ME, b) && rectContains(b, ix, iy)) return { kind: 'building', id: b.id };
  }
  const g = wt(wx, wy);
  return { kind: 'ground', tx: Math.floor(g.x), ty: Math.floor(g.y) };
}
const own = (id: EntityId) => world.villagers.get(id)?.teamId === ME || world.buildings.get(id)?.teamId === ME;

const workersSel = () => [...sel].filter((id) => world.villagers.get(id)?.role === 'villager');
const spearSel = () => [...sel].filter((id) => { const r = world.villagers.get(id)?.role; return r !== undefined && isSoldier(r); });
const isEnemy = (p: Pick) => p.kind === 'villager' ? (world.villagers.get(p.id)?.teamId ?? ME) !== ME : p.kind === 'building' ? (world.buildings.get(p.id)?.teamId ?? ME) !== ME : false;

function commandAt(p: Pick): boolean {
  const ids = [...sel];
  if (!ids.length) return false;
  let r;
  if (isEnemy(p)) {
    const sp = spearSel(); // an enemy person or building: spearmen attack it (and go into attack mode)
    if (!sp.length) return false;
    r = world.commandAttack(ME, sp, (p as { id: EntityId }).id);
    if (!r.ok) toast(r.reason);
    return r.ok;
  }
  const workers = workersSel();
  const site = p.kind === 'building' ? world.buildings.get(p.id) : undefined;
  if (site && site.teamId === ME && !isComplete(site)) { if (!workers.length) return false; r = world.commandContinueBuild(ME, workers, site.id); } // keep building an unfinished site
  else if (p.kind === 'resource' || (p.kind === 'building' && world.buildings.get(p.id)?.farm)) { if (!workers.length) return false; r = world.commandGather(ME, workers, p.id); }
  else if (p.kind === 'ground') r = world.commandMove(ME, ids, { x: p.tx, y: p.ty });
  else return false;
  if (!r.ok) toast(r.reason);
  return r.ok;
}
function trainSpear() {
  const hall = selBuilding !== null ? world.buildings.get(selBuilding) : undefined;
  if (!hall || hall.type !== 'townhall') return toast('Select the town hall to train spearmen');
  const r = world.trainSpearman(ME, hall.id);
  if (!r.ok) toast(r.reason);
}
function trainArcher() {
  const range = selBuilding !== null ? world.buildings.get(selBuilding) : undefined;
  if (!range || range.type !== 'archery') return toast('Select an archery range to train archers');
  const r = world.trainArcher(ME, range.id);
  if (!r.ok) toast(r.reason);
}
function trainSword() {
  const armory = selBuilding !== null ? world.buildings.get(selBuilding) : undefined;
  if (!armory || armory.type !== 'armory') return toast('Select an armory to train swordsmen');
  const r = world.trainSwordsman(ME, armory.id);
  if (!r.ok) toast(r.reason);
}
function cancelQueued(i: number) {
  if (selBuilding === null) return;
  const r = world.cancelTraining(ME, selBuilding, i);
  if (!r.ok) toast(r.reason);
}
/** The selected building if it trains units (the town hall, or a finished archery range or armory). */
function trainer() {
  const b = selBuilding !== null ? world.buildings.get(selBuilding) : undefined;
  return b && (b.type === 'townhall' || ((b.type === 'archery' || b.type === 'armory') && isComplete(b))) ? b : undefined;
}
/** Set the rally point of the selected building to whatever is at this world point: a resource or farm to work, or the ground. */
function setRallyAt(wx: number, wy: number) {
  const b = trainer();
  rallying = false;
  if (!b) return;
  const p = pickAt(wx, wy, true);
  const farm = p.kind === 'building' ? world.buildings.get(p.id) : undefined;
  const r = p.kind === 'resource' ? world.commandSetRally(ME, b.id, { resourceId: p.id })
    : farm && farm.teamId === ME && farm.farm ? world.commandSetRally(ME, b.id, { resourceId: farm.id })
    : (() => { const g = wt(wx, wy); return world.commandSetRally(ME, b.id, { x: Math.floor(g.x) + 0.5, y: Math.floor(g.y) + 0.5 }); })();
  toast(r.ok ? 'Rally point set' : r.reason);
}
function setMode(mode: 'guard' | 'attack') {
  const r = world.commandSetMode(ME, spearSel(), mode);
  if (!r.ok) toast(r.reason);
}
function train() {
  const hall = selBuilding !== null ? world.buildings.get(selBuilding) : undefined;
  if (!hall || hall.type !== 'townhall') return toast('Select the town hall to train villagers');
  const r = world.trainVillager(ME, hall.id);
  if (!r.ok) toast(r.reason);
}
function beginPlace(type: BuildingType) {
  const builderId = workersSel()[0];
  if (builderId === undefined) return toast('Select a villager to build');
  const spec = BUILDINGS[type];
  const short = world.getTeam(ME).resources.firstShortfall(spec.cost);
  if (short) return toast(`Not enough ${short}`);
  if (spec.population && world.populationCap(ME) + spec.population > POPULATION_HARD_CAP) return toast(`Population limit (${POPULATION_HARD_CAP}) reached`);
  const c = toWorld(W / 2, H / 2);
  stopDemolish();
  placing = { type, x: 0, y: 0, builderId, rotated: false, dragFrom: null, row: null };
  ghostTo(c.x, c.y);
}
function ghostTo(wx: number, wy: number) {
  if (!placing) return;
  const s = BUILDINGS[placing.type];
  const t = wt(wx, wy);
  placing.x = Math.round(t.x - s.w / 2);
  placing.y = Math.round(t.y - s.h / 2);
}
const ghostOK = () => !!placing && (placing.row ? wallRow().some((t) => t.ok) : world.canPlaceBuilding(ME, placing.type, placing.x, placing.y, placing.rotated).ok);
function confirmPlace() {
  if (!placing) return;
  if (placing.row) return buildRow();
  const r = world.commandBuild(ME, placing.builderId, placing.type, placing.x, placing.y, placing.rotated);
  if (!r.ok) return toast(r.reason);
  sel.clear();
  sel.add(placing.builderId); // keep the builder selected to watch the progress
  if (placing.type === 'wall' && world.getTeam(ME).resources.canAfford(BUILDINGS.wall.cost)) return; // walls: keep placing, one tile after another
  placing = null;
}
// ───────── dragging a row of walls, and demolishing ─────────
const tileUnder = (wx: number, wy: number) => { const t = wt(wx, wy); return { x: Math.floor(t.x), y: Math.floor(t.y) }; };
/** The row of walls the ghost stands for (its own tile when not dragging), each tile with whether it can be put up and paid for. */
function wallRow() {
  if (!placing || placing.type !== 'wall') return [];
  const from = placing.dragFrom ?? { x: placing.x, y: placing.y }, res = world.getTeam(ME).resources, cost = BUILDINGS.wall.cost;
  let n = 0;
  return (placing.row ?? lineTiles(from.x, from.y, placing.x, placing.y)).map((t) => {
    const ok = world.canPlaceBuilding(ME, 'wall', t.x, t.y).ok && (Object.keys(cost) as (keyof typeof cost)[]).every((k) => res.get(k) >= (n + 1) * (cost[k] ?? 0));
    if (ok) n++;
    return { ...t, ok };
  });
}
function endWallDrag() {
  if (!placing || !placing.dragFrom) return;
  const row = lineTiles(placing.dragFrom.x, placing.dragFrom.y, placing.x, placing.y);
  placing.dragFrom = null;
  if (row.length >= 2) placing.row = row; // waits for the tick; a plain click just moves the ghost
}
function buildRow() {
  if (!placing?.row) return;
  const row = placing.row;
  const r = world.commandBuildLine(ME, placing.builderId, 'wall', row);
  if (r.placed.length === 0) return toast(r.reason ?? "Can't build there");
  placing.row = null;
  const helpers = workersSel().filter((id) => id !== placing!.builderId);
  helpers.forEach((id, i) => world.commandContinueBuild(ME, [id], r.placed[Math.floor(((i + 1) * r.placed.length) / (helpers.length + 1))].id));
  if (r.skipped > 0) toast(`Put up ${r.placed.length} of ${row.length} walls${r.reason ? ` (${r.reason})` : ''}`);
  if (!world.getTeam(ME).resources.canAfford(BUILDINGS.wall.cost)) placing = null;
}
/** ✕ / Esc / right-click: first drops a row waiting for approval, then ends placement. */
function cancelPlace() { if (placing?.row) placing.row = null; else placing = null; }
function toggleDemolish() {
  if (demolishing) return stopDemolish();
  if (!workersSel().length) return toast('Select a villager to demolish');
  placing = null;
  demolishing = true;
  toast('Click or drag over your buildings to pull them down. Esc stops.');
}
function stopDemolish() { demolishing = false; demoDrag = null; }
function pickDemolishable(wx: number, wy: number): Building | undefined {
  for (const dy of [0, 20, 40, 60, 80, 100]) {
    const t = tileUnder(wx, wy + dy), b = world.buildingAtTile(t.x, t.y);
    if (b && b.teamId === ME && b.type !== 'townhall' && (dy === 0 || !unclickable(b))) return b;
  }
  return undefined;
}
function demolishTargets(): Building[] {
  const d = demoDrag;
  if (d) {
    if (d.x0 === d.x1 && d.y0 === d.y1) { const b = pickDemolishable(d.wx, d.wy); return b ? [b] : []; }
    return world.demolishableIn(ME, d.x0, d.y0, d.x1, d.y1);
  }
  const b = hoverW ? pickDemolishable(hoverW.x, hoverW.y) : undefined;
  return b ? [b] : [];
}
function endDemolishDrag() {
  const targets = demolishTargets();
  demoDrag = null;
  if (!targets.length) return toast('Nothing there to demolish');
  const r = world.commandDemolish(ME, workersSel(), targets.map((b) => b.id), true);
  if (!r.ok) toast(r.reason);
}
let lastIdleId: number | null = null;
/** Clicking the idle counter in the header: select the next idle villager and centre on them, wrapping round. */
function nextIdleVillager() {
  const idle = world.teamVillagers(ME).filter((v) => v.state === 'idle');
  const id = nextIdle(idle.map((v) => v.id), lastIdleId);
  if (id === null) return toast('No idle villagers');
  lastIdleId = id;
  const v = idle.find((x) => x.id === id)!;
  sel.clear();
  sel.add(id);
  selBuilding = null;
  Object.assign(cam, tw(v.x, v.y));
  clampCam();
}

let lastSel: { id: number; t: number } | null = null;
function tap(sx: number, sy: number, isMouse: boolean) {
  const m = mmRect();
  if (sx >= m.x && sx <= m.x + m.s && sy >= m.y && sy <= m.y + m.s) {
    Object.assign(cam, tw(((sx - m.x) / m.s) * map.width, ((sy - m.y) / m.s) * map.height));
    return clampCam();
  }
  const w = toWorld(sx, sy);
  if (rallying) return setRallyAt(w.x, w.y);
  if (placing) {
    return ghostTo(w.x, w.y); // confirm with the tick over the site
  }
  const p = pickAt(w.x, w.y, !isMouse);
  if (p.kind === 'villager' && own(p.id)) {
    const now = performance.now();
    selBuilding = null;
    if (lastSel && lastSel.id === p.id && now - lastSel.t < 400) { // double tap: every unit of its kind on screen
      lastSel = null;
      const u = world.villagers.get(p.id)!, a = toWorld(0, 0), z = toWorld(W, H);
      sel.clear();
      for (const v of world.teamUnits(ME)) { const f = tw(v.x, v.y); if (v.role === u.role && f.x >= a.x && f.x <= z.x && f.y - 14 >= a.y && f.y - 14 <= z.y) sel.add(v.id); }
      return;
    }
    lastSel = { id: p.id, t: now };
    sel.clear(); sel.add(p.id); return;
  }
  const hb = p.kind === 'building' ? world.buildings.get(p.id) : undefined;
  if (p.kind === 'building' && own(p.id) && !(sel.size && (hb?.farm || (hb && !isComplete(hb))))) { sel.clear(); selBuilding = p.id; return; }
  if (!commandAt(p) && !sel.size) selBuilding = null;
}

// ───────── input: pointer (mouse + touch), wheel, keyboard ─────────
const ptrs = new Map<number, { x: number; y: number; x0: number; y0: number; moved: boolean; t0: number; mouse: boolean }>();
let lastPinch = 0;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  if (e.pointerType === 'mouse' && e.button === 2) {
    if (placing) cancelPlace();
    else if (demolishing) stopDemolish();
    else if (trainer() && !sel.size) setRallyAt(toWorld(x, y).x, toWorld(x, y).y); // right-click with a training building selected: its rally point
    else commandAt(pickAt(toWorld(x, y).x, toWorld(x, y).y));
    return;
  }
  ptrs.set(e.pointerId, { x, y, x0: x, y0: y, moved: false, t0: performance.now(), mouse: e.pointerType === 'mouse' });
  lastPinch = 0;
  if (ptrs.size === 1) { // one pointer laying a row of walls or sweeping over buildings; a second one (pinch) cancels it
    const w = toWorld(x, y);
    if (placing?.type === 'wall') { ghostTo(w.x, w.y); placing.dragFrom = { x: placing.x, y: placing.y }; placing.row = null; }
    else if (demolishing) { const t = tileUnder(w.x, w.y); demoDrag = { x0: t.x, y0: t.y, x1: t.x, y1: t.y, wx: w.x, wy: w.y }; }
  }
});
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  if (e.pointerType === 'mouse' && placing) ghostTo(toWorld(x, y).x, toWorld(x, y).y);
  hoverW = e.pointerType === 'mouse' ? toWorld(x, y) : null;
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  if (ptrs.size === 1 && (placing?.dragFrom || demoDrag)) { // dragging: the row / rectangle follows the pointer instead of the camera
    const w = toWorld(x, y);
    if (placing?.dragFrom) ghostTo(w.x, w.y);
    else if (demoDrag) { const t = tileUnder(w.x, w.y); demoDrag.x1 = t.x; demoDrag.y1 = t.y; }
    p.x = x; p.y = y;
    if (Math.hypot(x - p.x0, y - p.y0) > 8) p.moved = true;
    return;
  }
  const dx = x - p.x, dy = y - p.y;
  p.x = x; p.y = y;
  if (Math.hypot(x - p.x0, y - p.y0) > 8) p.moved = true;
  if (ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (lastPinch) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, cam.zoom * (d / lastPinch));
    lastPinch = d;
    a.moved = b.moved = true;
    if (placing) placing.dragFrom = null;
    demoDrag = null;
  } else if (p.moved) {
    cam.x -= dx / cam.zoom;
    cam.y -= dy / cam.zoom;
  }
  clampCam();
});
const up = (e: PointerEvent) => {
  const p = ptrs.get(e.pointerId);
  ptrs.delete(e.pointerId);
  if (placing?.dragFrom || demoDrag) {
    if (lastPinch) { if (placing) placing.dragFrom = null; demoDrag = null; return; }
    if (placing?.dragFrom) { if (p?.moved) return endWallDrag(); placing.dragFrom = null; } // a drag lays the row; a tap just moves the ghost
    else if (demoDrag) return endDemolishDrag();
  }
  if (p && !p.moved && performance.now() - p.t0 < 600) tap(p.x, p.y, p.mouse);
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', (e) => ptrs.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, cam.zoom * (e.deltaY > 0 ? 0.9 : 1.1));
  clampCam();
}, { passive: false });

let speed = 1; // press "\\" to watch the computer player faster
const speedLabel = document.createElement('div');
speedLabel.style.cssText = 'position:fixed;top:6px;left:50%;transform:translateX(-50%);color:#fff;font:bold 13px sans-serif;text-shadow:0 1px 2px #000;pointer-events:none;z-index:9';
document.body.appendChild(speedLabel);
if (SPEED_BUTTONS) addSpeedButtons((n) => { speed = n; speedLabel.textContent = ''; });
const held = new Set<string>();
window.addEventListener('keydown', (e) => {
  held.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyV') train();
  else if (e.code === 'KeyP') trainSpear();
  else if (e.code === 'KeyB') trainArcher();
  else if (e.code === 'KeyR') beginPlace('archery');
  else if (e.code === 'KeyY') trainSword();
  else if (e.code === 'KeyM') beginPlace('armory');
  else if (e.code === 'KeyZ') beginPlace('wall');
  else if (e.code === 'KeyN') { if (placing?.type === 'gate') placing.rotated = !placing.rotated; else beginPlace('gate'); }
  else if (e.code === 'KeyK') beginPlace('tower');
  else if (e.code === 'KeyX' || e.code === 'Delete') toggleDemolish();
  else if (e.code === 'KeyG') setMode('guard');
  else if (e.code === 'KeyT') setMode('attack');
  else if (e.code === 'KeyH') beginPlace('house');
  else if (SPEED_BUTTONS && e.code === 'Backslash') { speed = speed >= 16 ? 1 : speed * 2; speedLabel.textContent = speed > 1 ? `${speed}x speed` : ''; }
  else if (e.code === 'KeyF') beginPlace('farm');
  else if (e.code === 'Period') nextIdleVillager();
  else if (e.code === 'Escape') { if (placing) cancelPlace(); else if (rallying) rallying = false; else if (demolishing) stopDemolish(); else { sel.clear(); selBuilding = null; } }
  else if (e.code === 'Enter' || e.code === 'Space') confirmPlace();
});
window.addEventListener('keyup', (e) => held.delete(e.code));
// The panel below the canvas changes height with mode, so track the canvas box itself, not the window.
new ResizeObserver(resize).observe(canvas);

// buttons
const bind = (id: string, fn: () => void) => $(id).addEventListener('click', fn);
bind('b-train', train);
bind('b-spear', trainSpear);
bind('b-archer', trainArcher);
bind('b-range', () => beginPlace('archery'));
bind('b-sword', trainSword);
bind('b-armory', () => beginPlace('armory'));
bind('b-wall', () => beginPlace('wall'));
bind('b-gate', () => beginPlace('gate'));
bind('b-tower', () => beginPlace('tower'));
bind('b-hall', () => beginPlace('townhall'));
bind('b-demolish', toggleDemolish);
bind('b-rally', () => { rallying = !rallying; if (rallying) toast('Tap where new units should go (a resource to work it)'); });
bind('b-rally-clear', () => { const b = trainer(); if (b) { world.commandSetRally(ME, b.id, null); toast('Rally point cleared'); } });
bind('b-guard', () => setMode('guard'));
bind('b-attack', () => setMode('attack'));
bind('b-house', () => beginPlace('house'));
bind('b-farm', () => beginPlace('farm'));
$('top-idle').addEventListener('click', nextIdleVillager);
$('pl-ok').addEventListener('click', confirmPlace);
$('pl-rot').addEventListener('click', () => { if (placing?.type === 'gate') placing.rotated = !placing.rotated; });
$('pl-no').addEventListener('click', cancelPlace);

// ───────── drawing ─────────
const spr = (sp: Sprite, wx: number, wy: number, alpha = 1) => {
  const p = toScreen(wx, wy);
  ctx.globalAlpha = alpha;
  ctx.drawImage(sp.canvas, Math.round(p.x - sp.ox * cam.zoom), Math.round(p.y - sp.oy * cam.zoom), Math.ceil(sp.canvas.width * cam.zoom), Math.ceil(sp.canvas.height * cam.zoom));
  ctx.globalAlpha = 1;
};
function footprint(x: number, y: number, w: number, h: number, stroke: string, lw: number, fill?: string) {
  const pts = [tw(x, y), tw(x + w, y), tw(x + w, y + h), tw(x, y + h)].map((q) => toScreen(q.x, q.y));
  ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke();
}

/** Black over ground never seen, a veil over ground seen before but out of sight now. */
function drawFog() {
  const vis = world.visionForDisplay(ME);
  if (!vis) return;
  const a = wt(toWorld(0, 0).x, toWorld(0, 0).y), b = wt(toWorld(W, 0).x, toWorld(W, 0).y), c = wt(toWorld(0, H).x, toWorld(0, H).y), d = wt(toWorld(W, H).x, toWorld(W, H).y);
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x, d.x)) - 2), x1 = Math.min(map.width - 1, Math.ceil(Math.max(a.x, b.x, c.x, d.x)) + 2);
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y, d.y)) - 2), y1 = Math.min(map.height - 1, Math.ceil(Math.max(a.y, b.y, c.y, d.y)) + 2);
  const z = cam.zoom;
  for (const pass of [0, 1]) {
    ctx.fillStyle = pass === 0 ? '#05070c' : 'rgba(5,7,12,.5)';
    ctx.beginPath();
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const ex = vis.isExplored(tx, ty);
      if (pass === 0 ? ex : !ex || vis.isVisible(tx, ty)) continue;
      const w = tw(tx, ty), p = toScreen(w.x, w.y), e = pass === 0 ? 2 : 0.5;
      ctx.moveTo(p.x, p.y - e); ctx.lineTo(p.x + (HALF_W + e) * z, p.y + HALF_H * z); ctx.lineTo(p.x, p.y + (2 * HALF_H + e) * z); ctx.lineTo(p.x - (HALF_W + e) * z, p.y + HALF_H * z); ctx.closePath();
    }
    ctx.fill();
  }
}
const DEST_COLOR = { move: '#ffffff', gather: '#7bd36b', build: '#ffc94a', demolish: '#ff5a4a', attack: '#ff4a3a' } as const;
/** A line from a selected unit to where it is heading or working, and a pulsing ring on the spot. */
function drawDestination(v: Villager) {
  const d = unitDestination(world, v);
  if (!d) return;
  const a = tw(v.x, v.y), b = tw(d.x, d.y), pa = toScreen(a.x, a.y - 4), pb = toScreen(b.x, b.y), c = DEST_COLOR[d.kind], pulse = 1 + 0.12 * Math.sin(world.time * 6), z = cam.zoom;
  ctx.save(); ctx.strokeStyle = c; ctx.fillStyle = c;
  ctx.globalAlpha = 0.55; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
  ctx.globalAlpha = 0.95; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(pb.x, pb.y, 17 * pulse * z, 8.5 * pulse * z, 0, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.arc(pb.x, pb.y, 3 * z, 0, 7); ctx.fill(); ctx.restore();
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#2f4a22'; ctx.fillRect(0, 0, W, H);
  const z1 = cam.zoom;
  const tl = toWorld(0, 0), br = toWorld(W, H);
  for (const c of ground) {
    const p = toScreen(c.x, c.y);
    if (p.x > W || p.y > H || p.x + c.canvas.width * z1 < 0 || p.y + c.canvas.height * z1 < 0) continue;
    ctx.drawImage(c.canvas, Math.round(p.x), Math.round(p.y), Math.ceil(c.canvas.width * z1), Math.ceil(c.canvas.height * z1));
  }

  // everything that stands on the ground, back to front
  const items: { d: number; f: () => void }[] = [];
  const ropes: [number, number, number, number][] = [];
  const onScreen = (tx: number, ty: number) => { const p = toScreen(tw(tx, ty).x, tw(tx, ty).y); return p.x > -160 && p.x < W + 160 && p.y > -80 && p.y < H + 220; };
  for (const r of world.resources.values()) {
    if (!onScreen(r.x + 0.5, r.y + 0.5) || !world.viewExplored(ME, r.x, r.y)) continue;
    const key = r.kind === 'tree' ? `tree-${treeKindFor(r.x, r.y)}` : r.kind === 'stone' ? 'rocks-stone' : r.kind === 'gold' ? 'rocks-gold' : r.kind === 'berries' ? 'bush' : 'fishpod';
    items.push({ d: depthOf(r.x + 0.5, r.y + 0.5), f: () => {
      const p = tw(r.x + 0.5, r.y + 0.5);
      spr(iso[key], p.x, p.y);
      const j = r.kind === 'fish' && world.viewVisible(ME, r.x, r.y) ? fishJump(world.time, r.id) : null;
      if (!j) return;
      for (const s of j.splashes) { // ripples where the fish leaves and lands
        const q = toScreen(p.x + s.dx, p.y - 3), sp = iso['fish-splash'], k = (0.5 + 0.9 * s.progress) * cam.zoom;
        ctx.globalAlpha = 1 - s.progress; ctx.drawImage(sp.canvas, Math.round(q.x - sp.ox * k), Math.round(q.y - sp.oy * k), Math.ceil(sp.canvas.width * k), Math.ceil(sp.canvas.height * k)); ctx.globalAlpha = 1;
      }
      const q = toScreen(p.x + j.dx, p.y + j.dy), fs = iso['fish-leap'], z = cam.zoom;
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(j.angle); ctx.drawImage(fs.canvas, -fs.ox * z, -fs.oy * z, fs.canvas.width * z, fs.canvas.height * z); ctx.restore();
    } });
  }
  for (const b of world.buildings.values()) {
    if (!world.viewBuilding(ME, b)) continue;
    items.push({ d: buildingDepth(b), f: () => { const p = tw(b.x, b.y); spr(iso[`${pictureName(world, b)}-${b.teamId % TEAM_NUM.length}`], p.x, p.y, (isComplete(b) ? 1 : 0.3 + 0.5 * b.progress) * (1 - 0.55 * b.demolish)); if (b.demolish > 0) { ctx.save(); ctx.globalAlpha = 0.25; ctx.fillStyle = '#e5493a'; const q = toScreen(p.x, p.y); ctx.beginPath(); ctx.arc(q.x, q.y - 22 * cam.zoom * b.h, 10 * cam.zoom * Math.max(b.w, b.h), 0, 7); ctx.fill(); ctx.restore(); } } });
  }
  for (const v of world.villagers.values()) {
    if (!world.viewPerson(ME, v)) continue;
    items.push({ d: unitDepth(v.x, v.y, world.buildings.values()), f: () => {
      const fs = facing.get(v.id) ?? { f: 1 as 1 | -1, lastX: v.x - v.y };
      facing.set(v.id, fs);
      const aim = v.state === 'attacking' ? v.facing : null;
      const tg = v.state === 'gathering' ? world.getGatherable(v.targetId) : v.state === 'building' && v.buildId !== null ? world.buildings.get(v.buildId) : undefined;
      const gx = tg ? tg.x + tg.w / 2 - v.x : 0, gy = tg ? tg.y + tg.h / 2 - v.y : 0;
      const tdx = aim ? (aim.x - aim.y) * 32 : tg ? (gx - gy) * 32 : undefined, tdy = aim ? (aim.x + aim.y) * 16 : tg ? (gx + gy) * 16 : undefined;
      fs.f = nextFacing(fs.f, tdx ?? (v.x - v.y - fs.lastX) * 32);
      fs.lastX = v.x - v.y;
      const pose = villagerPose({ state: v.state, targetKind: v.targetKind, time: world.time, id: v.id, facing: fs.f, role: v.role, swing: isSoldier(v.role) ? v.attackTimer / SOLDIERS[v.role].attackInterval : 0, targetDx: tdx, targetDy: tdy });
      const fw = tw(v.x, v.y), feet = toScreen(fw.x, fw.y);
      const base = { x: feet.x, y: feet.y + pose.bobY * z1 };
      if (sel.has(v.id)) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(feet.x, feet.y + z1, 13 * z1, 6 * z1, 0, 0, 7); ctx.stroke(); }
      put(vart[`${v.role}-${v.teamId % TEAM_NUM.length}`], base.x, base.y, z1 * pose.flip, z1);
      // the arm and its tool are one piece, swung from the shoulder
      put(armFor(v.teamId % TEAM_NUM.length, pose.arm.tool, armFrame(pose.arm.angle)), base.x + (SHOULDER.x * pose.flip + pose.armShift.x) * z1, base.y + (SHOULDER.y + pose.armShift.y) * z1, z1 * pose.flip, z1);
      if (pose.net) {
        const n = pose.net;
        ropes.push([base.x + pose.hand.x * z1, base.y + pose.hand.y * z1, base.x + n.x * z1, base.y + n.y * z1]);
        ctx.strokeStyle = 'rgba(226,211,168,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(base.x + pose.hand.x * z1, base.y + pose.hand.y * z1); ctx.lineTo(base.x + n.x * z1, base.y + n.y * z1); ctx.stroke();
        ctx.save(); ctx.globalAlpha = n.alpha; ctx.translate(base.x + n.x * z1, base.y + n.y * z1); ctx.rotate(n.angle); ctx.scale(z1 * n.scale, z1 * n.scale);
        ctx.drawImage(vart.net.canvas, -16, -16);
        ctx.restore();
      }
      const ic = v.carrying.amount > 0 ? carryIcon(v.carrying.type, v.carrying.source) : null;
      if (ic && v.state !== 'gathering') put(vart[`carry-${ic}`], base.x, base.y - 34 * z1, z1 * CARRY_ICON_SCALE, z1 * CARRY_ICON_SCALE);
      if (v.state === 'idle' && v.teamId === ME && v.role === 'villager') put(vart.idle, base.x, base.y - 36 * z1 + Math.sin(world.time * 4 + v.id) * 1.5 * z1, z1 * 0.75, z1 * 0.75);
    } });
  }
  items.sort((a, b) => a.d - b.d).forEach((i) => i.f());
  drawFog();
  for (const id of sel) { const v = world.villagers.get(id); if (v) drawDestination(v); } // over the fog, so a target in unexplored ground still shows

  // health bars, only shown once something is hurt
  const hpBar = (cx: number, y: number, width: number, hp: number, max: number) => {
    const f = Math.max(0, Math.min(1, hp / max));
    ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(cx - (width / 2 + 1) * z1, y - z1, (width + 2) * z1, 6 * z1);
    ctx.fillStyle = f > 0.5 ? '#55d46a' : f > 0.25 ? '#f0c43a' : '#e5493a'; ctx.fillRect(cx - (width / 2) * z1, y, width * z1 * f, 4 * z1);
  };
  for (const b of world.buildings.values()) {
    if (b.hp >= b.maxHp * b.progress - 0.01 || (b.teamId !== ME && !world.viewVisible(ME, b.x + b.w / 2, b.y + b.h / 2))) continue;
    const c = tw(b.x + b.w / 2, b.y + b.h / 2), p = toScreen(c.x, c.y - (b.type === 'townhall' ? 112 : 30 + 14 * b.h));
    hpBar(p.x, p.y, b.type === 'townhall' ? 56 : 36, b.hp, b.maxHp);
  }
  for (const a of world.arrows) {
    if (!world.viewVisible(ME, a.fromX, a.fromY) && !world.viewVisible(ME, a.toX, a.toY)) continue;
    const t = Math.max(0, Math.min(1, a.age / ARROW_FLIGHT));
    const p0 = tw(a.fromX, a.fromY), p1 = tw(a.toX, a.toY);
    const lift = Math.sin(t * Math.PI) * 10;
    const head = toScreen(p0.x + (p1.x - p0.x) * t, p0.y - 14 + (p1.y - p0.y) * t - lift);
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1, dx = (p1.x - p0.x) / len, dy = (p1.y - p0.y) / len;
    ctx.strokeStyle = '#e8e2c8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(head.x - dx * 12 * z1, head.y - dy * 12 * z1); ctx.lineTo(head.x, head.y); ctx.stroke();
    ctx.fillStyle = '#d6dce1'; ctx.beginPath(); ctx.arc(head.x, head.y, 1.6 * z1, 0, 7); ctx.fill();
  }
  for (const v of world.villagers.values()) {
    if (v.hp >= v.maxHp - 0.01 || !world.viewPerson(ME, v)) continue;
    const f = tw(v.x, v.y), p = toScreen(f.x, f.y - 46);
    hpBar(p.x, p.y, 24, v.hp, v.maxHp);
  }

  for (const b of world.buildings.values()) {
    if (selBuilding === b.id) {
      footprint(b.x, b.y, b.w, b.h, '#fff', 3);
      if (b.rally) { // a line to the rally point and a flag on it
        const a = tw(b.x + b.w / 2, b.y + b.h / 2), r = tw(b.rally.x, b.rally.y), pa = toScreen(a.x, a.y), pr = toScreen(r.x, r.y);
        ctx.strokeStyle = 'rgba(255,230,120,.8)'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pr.x, pr.y); ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(pr.x, pr.y); ctx.lineTo(pr.x, pr.y - 26 * z1); ctx.stroke();
        ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.moveTo(pr.x, pr.y - 26 * z1); ctx.lineTo(pr.x + 16 * z1, pr.y - 20 * z1); ctx.lineTo(pr.x, pr.y - 14 * z1); ctx.closePath(); ctx.fill();
      }
    }
    if (b.teamId !== ME && !world.viewVisible(ME, b.x + b.w / 2, b.y + b.h / 2)) continue; // an enemy's progress bars never show in the fog
    if (!isComplete(b)) { // construction progress bar
      const c = tw(b.x + b.w / 2, b.y + b.h / 2), p = toScreen(c.x, c.y - 22 - 14 * b.h);
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(p.x - 24 * z1, p.y, 48 * z1, 7 * z1);
      ctx.fillStyle = '#ffc94a'; ctx.fillRect(p.x - 23 * z1, p.y + z1, 46 * z1 * b.progress, 5 * z1);
    }
    if (b.demolish > 0) { // how far it has been pulled down
      const c = tw(b.x + b.w / 2, b.y + b.h / 2), p = toScreen(c.x, c.y - 22 - 14 * b.h);
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(p.x - 24 * z1, p.y, 48 * z1, 7 * z1);
      ctx.fillStyle = '#e5493a'; ctx.fillRect(p.x - 23 * z1, p.y + z1, 46 * z1 * b.demolish, 5 * z1);
    }
    const item = b.trainQueue[0];
    if (item) {
      const c = tw(b.x + b.w / 2, b.y + b.h / 2), p = toScreen(c.x, c.y - (b.type === 'townhall' ? 128 : 82));
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(p.x - 32 * z1, p.y, 64 * z1, 7 * z1);
      ctx.fillStyle = '#6bdc6b'; ctx.fillRect(p.x - 31 * z1, p.y + z1, 62 * z1 * (1 - item.remaining / unitTrainTime(item.unit)), 5 * z1);
    }
  }
  if (demolishing) { // the dragged rectangle and the buildings it would pull down
    const d = demoDrag;
    if (d && !(d.x0 === d.x1 && d.y0 === d.y1)) footprint(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0) + 1, Math.abs(d.y1 - d.y0) + 1, '#ff5a4a', 2, 'rgba(255,90,74,.12)');
    for (const b of world.demolishQueued(workersSel())) footprint(b.x, b.y, b.w, b.h, '#ff9a3a', 2, 'rgba(255,154,58,.15)');
    for (const b of demolishTargets()) footprint(b.x, b.y, b.w, b.h, '#ff5a4a', 3, 'rgba(255,90,74,.3)');
  }
  const row = placing ? wallRow() : [];
  if (row.length > 1) { // a row being dragged out: every wall of it
    const key = `wall-${row[0].y === row[row.length - 1].y ? 10 : 5}-${ME}`;
    for (const t of row) { const p = tw(t.x, t.y); spr(iso[key], p.x, p.y, t.ok ? 0.6 : 0.35); footprint(t.x, t.y, 1, 1, t.ok ? '#4f4' : '#f44', 2, t.ok ? 'rgba(68,255,68,.22)' : 'rgba(255,68,68,.25)'); }
  } else if (placing) {
    const s = buildingSize(placing.type, placing.rotated), ok = ghostOK(), p = tw(placing.x, placing.y);
    spr(iso[`${ghostName(placing.type, placing.rotated)}-${ME}`], p.x, p.y, 0.65);
    footprint(placing.x, placing.y, s.w, s.h, ok ? '#4f4' : '#f44', 2, ok ? 'rgba(68,255,68,.22)' : 'rgba(255,68,68,.25)');
  }

  // minimap (top-down: it shows the land layout, with the camera's diamond on top)
  const m = mmRect(), sx = m.s / map.width, sy = m.s / map.height;
  ctx.fillStyle = '#000'; ctx.fillRect(m.x - 2, m.y - 2, m.s + 4, m.s + 4);
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) { ctx.fillStyle = map.terrainAt(x, y) === 'water' ? MM.water : MM.grass; ctx.fillRect(m.x + x * sx, m.y + y * sy, Math.ceil(sx), Math.ceil(sy)); }
  const mv = world.visionForDisplay(ME);
  if (mv) for (const [lvl, col] of [[0, '#05070c'], [1, 'rgba(5,7,12,.45)']] as const) { ctx.fillStyle = col; for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) { const ex = mv.isExplored(x, y); if (lvl === 0 ? !ex : ex && !mv.isVisible(x, y)) ctx.fillRect(m.x + x * sx, m.y + y * sy, Math.ceil(sx), Math.ceil(sy)); } }
  if (mv) { // a light outline round the ground you know
    ctx.strokeStyle = 'rgba(230,226,196,.95)'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
      if (!mv.isExplored(x, y)) continue;
      const x0 = m.x + x * sx, y0 = m.y + y * sy, x1 = x0 + sx, y1 = y0 + sy;
      if (!mv.isExplored(x, y - 1)) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); }
      if (!mv.isExplored(x, y + 1)) { ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); }
      if (!mv.isExplored(x - 1, y)) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); }
      if (!mv.isExplored(x + 1, y)) { ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); }
    }
    ctx.stroke();
  }
  for (const r of world.resources.values()) { if (!world.viewExplored(ME, r.x, r.y)) continue; ctx.fillStyle = MM[r.kind]; ctx.fillRect(m.x + r.x * sx, m.y + r.y * sy, Math.max(1.5, sx), Math.max(1.5, sy)); }
  for (const b of world.buildings.values()) { if (!world.viewBuilding(ME, b)) continue; const hit = flashing(world, b.id); ctx.fillStyle = hit ? '#fff' : TEAM_COLORS[b.teamId % TEAM_NUM.length]; ctx.fillRect(m.x + b.x * sx, m.y + b.y * sy, b.w * sx, b.h * sy); if (hit) { ctx.strokeStyle = '#ff2020'; ctx.lineWidth = 2; ctx.strokeRect(m.x + b.x * sx, m.y + b.y * sy, b.w * sx, b.h * sy); } }
  for (const v of world.villagers.values()) { if (!world.viewPerson(ME, v)) continue; const mine = v.teamId === ME; const hit = flashing(world, v.id); ctx.fillStyle = hit ? '#fff' : TEAM_COLORS[v.teamId % TEAM_NUM.length]; ctx.beginPath(); ctx.arc(m.x + v.x * sx, m.y + v.y * sy, hit ? 3.6 : mine ? 2.2 : 1.6, 0, 7); ctx.fill(); if (hit) { ctx.strokeStyle = '#ff2020'; ctx.lineWidth = 2; ctx.stroke(); } }
  ctx.save(); ctx.beginPath(); ctx.rect(m.x, m.y, m.s, m.s); ctx.clip();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath();
  [[tl.x, tl.y], [br.x, tl.y], [br.x, br.y], [tl.x, br.y]].forEach(([wx, wy], i) => { const t = wt(wx, wy); const px = m.x + t.x * sx, py = m.y + t.y * sy; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
  ctx.closePath(); ctx.stroke(); ctx.restore();
  // the frame, so the minimap stands out from the black of unexplored ground
  ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeRect(m.x - 1.5, m.y - 1.5, m.s + 3, m.s + 3);
  ctx.strokeStyle = '#e6e2c4'; ctx.lineWidth = 2; ctx.strokeRect(m.x - 4, m.y - 4, m.s + 8, m.s + 8);
}

const qicons = { villager: queueIconSprite('villager').canvas.toDataURL(), spearman: queueIconSprite('spearman').canvas.toDataURL(), archer: queueIconSprite('archer').canvas.toDataURL(), swordsman: queueIconSprite('swordsman').canvas.toDataURL() };
for (const el of document.querySelectorAll<HTMLImageElement>('[data-res]')) el.src = hudIconSprite(el.dataset.res as 'wood').canvas.toDataURL();
for (const el of document.querySelectorAll<HTMLImageElement>('[data-b]')) el.src = el.dataset.b === 'demolish' ? demolishIcon(56, 38).toDataURL() : buildingIcon(el.dataset.b as 'house', TEAM_NUM[ME], 56, 38).toDataURL();
for (const el of document.querySelectorAll<HTMLImageElement>('[data-u]')) el.src = qicons[el.dataset.u as 'villager'];
for (const el of document.querySelectorAll<HTMLImageElement>('[data-glass]')) el.src = hourglassIcon().toDataURL();
for (const el of document.querySelectorAll<HTMLImageElement>('[data-hammer]')) el.src = hammerIcon().toDataURL();
for (const n of HUD_ICONS) $<HTMLImageElement>(`ic-${n}`).src = hudIconSprite(n).canvas.toDataURL();

function hud() {
  const r = world.getTeam(ME).resources;
  const used = world.populationUsed(ME), q = world.populationQueued(ME), cap = world.populationCap(ME);
  $('r-wood').textContent = String(r.wood);
  $('r-gold').textContent = String(r.gold);
  $('r-stone').textContent = String(r.stone);
  $('r-food').textContent = String(r.food);
  $('r-idle').textContent = String(world.teamVillagers(ME).filter((v) => v.state === 'idle').length);
  $('r-idle').style.color = $('r-idle').textContent !== '0' ? '#ffd23a' : '#fff';
  $('r-pop').textContent = `${used - q}${q ? `+${q}` : ''}/${cap}`;
  $('r-pop').style.color = used >= cap ? '#ff8a80' : '#fff';
  const hallSel = selBuilding !== null && world.buildings.get(selBuilding)?.type === 'townhall';
  $('grp-build').style.display = workersSel().length && !placing ? 'flex' : 'none';
  $('grp-mode').style.display = spearSel().length && !placing ? 'flex' : 'none';
  const selB = selBuilding !== null ? world.buildings.get(selBuilding) : undefined;
  const rangeSel = selB?.type === 'archery' && isComplete(selB);
  const armorySel = selB?.type === 'armory' && isComplete(selB);
  $('grp-train').style.display = hallSel && !sel.size && !placing ? 'flex' : 'none';
  $('grp-range').style.display = rangeSel && !sel.size && !placing ? 'flex' : 'none';
  $('grp-armory').style.display = armorySel && !sel.size && !placing ? 'flex' : 'none';
  const trainSel = trainer();
  $('grp-rally').style.display = trainSel && !sel.size && !placing ? 'flex' : 'none';
  $('b-rally').classList.toggle('on', rallying);
  $('b-rally-clear').style.display = trainSel?.rally ? '' : 'none';
  if (rallying && (!trainSel || sel.size)) rallying = false;
  // the training queue (5 places, the first shows its progress)
  const showQ = (hallSel || rangeSel || armorySel) && !sel.size && !placing;
  $('queue').style.display = showQ ? 'flex' : 'none';
  if (showQ) {
    const hq = world.buildings.get(selBuilding!)!.trainQueue;
    $('queue').querySelectorAll<HTMLElement>('.q').forEach((el, i) => {
      const it = hq[i];
      el.classList.toggle('full', !!it);
      el.classList.toggle('first', i === 0);
      if (!it) return;
      el.querySelector('img')!.src = qicons[it.unit];
      (el as HTMLElement).onclick = () => cancelQueued(i);
      const total = unitTrainTime(it.unit);
      (el.querySelector('b') as HTMLElement).style.width = `calc(${Math.max(0, Math.min(1, 1 - it.remaining / total)) * 100}% - 2px)`;
    });
  }
  const modes = new Set(spearSel().map((id) => world.villagers.get(id)!.mode));
  $('b-guard').classList.toggle('on', modes.size === 1 && modes.has('guard'));
  $('b-attack').classList.toggle('on', modes.size === 1 && modes.has('attack'));
  $('b-demolish').classList.toggle('on', demolishing);
  if (demolishing && !workersSel().length) stopDemolish();
  const ok = $('pl-ok') as HTMLButtonElement, no = $('pl-no');
  if (placing) {
    const sp = buildingSize(placing.type, placing.rotated), rm = placing.row ? placing.row[Math.floor(placing.row.length / 2)] : null, c = rm ? tw(rm.x + 0.5, rm.y + 0.5) : tw(placing.x + sp.w / 2, placing.y + sp.h / 2), q = toScreen(c.x, c.y - (rm ? 36 : 22 + 14 * sp.h));
    const r = canvas.getBoundingClientRect(), st = canvas.parentElement!.getBoundingClientRect();
    const px = q.x + (r.left - st.left), py = q.y + (r.top - st.top) - 4;
    ok.style.cssText = `display:block;left:${px - 26}px;top:${py}px`;
    no.style.cssText = `display:block;left:${px + 26}px;top:${py}px`;
    $('pl-rot').style.cssText = placing.type === 'gate' ? `display:block;left:${px + 78}px;top:${py}px` : 'display:none';
    ok.disabled = !ghostOK();
  } else { ok.style.display = 'none'; no.style.display = 'none'; $('pl-rot').style.display = 'none'; }
  $('b-hall').style.display = world.teamBuildings(ME, 'townhall').length > 0 ? 'none' : ''; // only while you have no town hall
  for (const id of ['b-train', 'b-spear', 'b-archer', 'b-sword', 'b-hall', 'b-house', 'b-farm', 'b-range', 'b-armory', 'b-wall', 'b-gate', 'b-tower']) {
    const cost = id === 'b-train' ? VILLAGER.cost : id === 'b-spear' ? SOLDIERS.spearman.cost : id === 'b-archer' ? ARCHER.cost : id === 'b-sword' ? SWORDSMAN.cost : BUILDINGS[({ 'b-house': 'house', 'b-range': 'archery', 'b-armory': 'armory', 'b-wall': 'wall', 'b-gate': 'gate', 'b-tower': 'tower', 'b-hall': 'townhall' } as Record<string, 'townhall' | 'house' | 'archery' | 'armory' | 'wall' | 'gate' | 'tower'>)[id] ?? 'farm'].cost;
    $(id).style.opacity = world.getTeam(ME).resources.canAfford(cost) ? '1' : '0.5';
  }
}

// prune selection, pan with keys, main loop
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(now - last, 100) / 1000;
  last = now;
  for (let i = 0; i < speed; i++) world.update(dt);
  horn.poll();
  for (const id of [...sel]) if (!world.villagers.has(id)) sel.delete(id);
  if (selBuilding !== null && !world.buildings.has(selBuilding)) selBuilding = null;
  const k = (...c: string[]) => c.some((x) => held.has(x));
  const dx = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0);
  const dy = (k('KeyS', 'ArrowDown') ? 1 : 0) - (k('KeyW', 'ArrowUp') ? 1 : 0);
  if (dx || dy) { cam.x += (dx * 700 * dt) / cam.zoom; cam.y += (dy * 700 * dt) / cam.zoom; clampCam(); }
  draw();
  hud();
  requestAnimationFrame(frame);
}

addToolbar({
  world,
  humanTeam: ME,
  selection: () => [...sel],
  select: (ids) => { sel.clear(); selBuilding = null; for (const id of ids) sel.add(id); },
  centerOn: (ids) => {
    const us = ids.map((id) => world.villagers.get(id)).filter((v): v is Villager => !!v);
    if (!us.length) return;
    Object.assign(cam, tw(us.reduce((n, v) => n + v.x, 0) / us.length, us.reduce((n, v) => n + v.y, 0) / us.length));
    clampCam();
  },
  toast,
});
requestAnimationFrame(frame);

// Handle for automated checks of the preview (screenshots / scripted clicks).
(window as unknown as { __rts: unknown }).__rts = { world, ME, tw, toScreen, canvas, cam, sel: () => [...sel], qicons };
}

// Title screen -> map screen -> game ("Play again" reloads straight into the same map).
const again = takeStartMap();
if (again && mapById(again.mapId) && LEVELS[again.mapId]) startGame(LEVELS[again.mapId], again.mapId, again.players);
else showMenus(MAPS.map((m) => ({ ...m, map: parseTiledMap(LEVELS[m.id]) })), (id, players) => {
  startGame(LEVELS[id], id, players);
  requestAnimationFrame(hideLoading); // takes the menus off once the game is drawing
});
