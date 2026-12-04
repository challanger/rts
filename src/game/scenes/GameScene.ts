import { giveTestBase } from '../../core/testBase';
import { addDebugBox, stockLine } from '../debugBox';
import { addGameOverBanner } from '../gameOver';
import { addSpeedButtons } from '../speedButtons';
import { addToolbar } from '../toolbar';
import { AttackHorn } from '../attackAlert';
import Phaser from 'phaser';
import { ARROW_FLIGHT, BUILDINGS, POPULATION_HARD_CAP, SOLDIERS, buildingSize, isSoldier, unitTrainTime, type SoldierMode } from '../../core/config';
import { EconomyController } from '../../core/ai';
import { assignStartPoints } from '../../core/spawns';
import { teamIdsFor, teamName, validPlayers } from '../players';
import { isComplete, type Building, type Villager } from '../../core/entities';
import { lineTiles, rectContains } from '../../core/geometry';
import { parseTiledMap, type TiledMap } from '../../core/tiled';
import { World } from '../../core/World';
import type { BuildingType, EntityId, TeamId } from '../../core/types';
import { nextIdle } from '../idle';
import { SHOULDER, armFrame, carryIcon, nextFacing, villagerPose, type Pose } from '../animation';
import { fishJump } from '../fishJump';
import { unitDestination } from '../../core/destination';
import { HALF_H, OVERLAY_DEPTH, buildingDepth, depthOf, tileToWorld, unitDepth, worldSize, worldToTile } from '../iso';
import { bakeGround, buildingSprite, treeKindFor } from '../isoArt';
import { addSpriteTexture, armTexture, originOf } from '../svgTextures';
import { InputController } from '../InputController';
import { buildingPictures, ghostName, pictureName } from '../buildingKeys';
import { MAX_ZOOM, MIN_ZOOM, RESOURCE_COLOR, TEAM_COLORS } from '../config';
import { DEBUG_BOX, REVEAL_MAP, SHOW_FPS, SPEED_BUTTONS, TEST_BLUE_BASE } from '../flags';
import { Hud } from '../hud';
import { hideLoading } from '../loading';
import { nextInRow } from '../../core/rowPlacement';
import { NO_FPS_METER, addFpsMeter } from '../fpsMeter';

export type Pick =
  | { kind: 'villager'; id: EntityId }
  | { kind: 'building'; id: EntityId }
  | { kind: 'resource'; id: EntityId }
  | { kind: 'ground'; tx: number; ty: number };

export interface PlacementState {
  /** The villager who will build it once the player confirms. */
  builderId: EntityId;
  type: BuildingType;
  /** Top-left tile of the footprint. */
  x: number;
  y: number;
  /** A gate turned to run along y instead of x. */
  rotated: boolean;
  /** Walls: the tile where a drag began (a row of walls is being laid out from here to the ghost), or null. */
  dragFrom: { x: number; y: number } | null;
  /** Walls: a row that has been dragged out and waits for the tick (✓ builds it, ✕ drops it). */
  row: { x: number; y: number }[] | null;
  /** Set once one has been placed: where it went, so the next suggestion carries the row on. */
  previous?: { x: number; y: number };
  /** The ghost is a suggested spot: it stays put under a moving mouse until the map is clicked, so ✓ can be reached. */
  pinned?: boolean;
}

/** Fog image pixels per world pixel: small is cheap, and the smoothing softens its edges. */
const FOG_SCALE = 0.25;

/** A finished wall or gate can't be clicked: a click goes through to whatever is behind it (demolish mode aims at them by tile). An unfinished one can, so a villager can be sent back to finish it. */
const isUnclickable = (b: { type: BuildingType; progress: number }): boolean => (b.type === 'wall' || b.type === 'gate') && isComplete(b);
/** Can a click at this much lower on screen (`dy`, 0 = the tile clicked) pick this building? An enemy wall or gate can be picked (to be attacked) but only on its own tile or the one just behind it; ours never can. */
const clickableAt = (b: { type: BuildingType; progress: number; teamId: number }, human: number, dy: number): boolean => !isUnclickable(b) || (b.teamId !== human && dy <= 20);

/** The load icon above a hauling villager is drawn at this fraction of its size. */
const CARRY_ICON_SCALE = 0.6;

/** A villager is drawn as a body, a working arm (arm + tool swung as one piece) and an optional cast net, animated from villagerPose(). */
interface VillagerView {
  body: Phaser.GameObjects.Image;
  arm: Phaser.GameObjects.Image;
  net: Phaser.GameObjects.Image;
  icon: Phaser.GameObjects.Image;
  idle: Phaser.GameObjects.Image;
  facing: 1 | -1;
  lastX: number;
  pose: Pose | null;
  px: number;
  py: number;
}

/**
 * Renders the World (core simulation) and turns player input into World commands.
 * All game rules live in src/core; this class only draws and translates.
 */
export class GameScene extends Phaser.Scene {
  world!: World;
  /** The human player's team. Other teams are driven by controllers. */
  readonly humanTeam: TeamId = 0;
  private fogTex!: Phaser.Textures.CanvasTexture;
  private fogKey = -1; // the visionStamp the fog image shows
  private fogTiles!: ImageData; // one pixel per tile; only its alpha changes
  private readonly fogTileCanvas = document.createElement('canvas');
  /** The jumping fish and its two ripple rings, one set per fish pod. */
  private readonly fishFx = new Map<EntityId, { fish: Phaser.GameObjects.Image; rings: Phaser.GameObjects.Image[] }>();

  readonly selectedVillagers = new Set<EntityId>();
  selectedBuilding: EntityId | null = null;
  placement: PlacementState | null = null;
  /** Demolish mode: click or drag over your buildings to have the selected villagers pull them down. */
  demolishing = false;
  /** Rally mode: the next tap or click on the map sets where the selected building's new units go. */
  rallying = false;
  /** The HTML HUD over the canvas (resource bar, action panel, minimap, help, toasts). */
  hud: Hud | null = null;
  /** The tile rectangle being dragged over in demolish mode, and the world point where the press began. */
  demolishDrag: { x0: number; y0: number; x1: number; y1: number; wx: number; wy: number } | null = null;
  private lineGhosts: Phaser.GameObjects.Image[] = [];
  /** Rubber-band selection rectangle in world pixels (mouse only). Screen-aligned, so it is a diamond on the ground. */
  boxRect: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** Last known mouse position in screen px, for starting placement under the cursor. */
  lastMouse: { x: number; y: number } | null = null;

  private views = new Map<EntityId, Phaser.GameObjects.Image>();
  private villagerViews = new Map<EntityId, VillagerView>();
  private overlay!: Phaser.GameObjects.Graphics;
  private ghost!: Phaser.GameObjects.Image;
  private input_!: InputController;
  private hallPos = { x: 0, y: 0 };

  constructor() {
    super('Game');
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  private horn!: AttackHorn;
  private level = 'level1';
  /** How many players (you and the computer players) are in this game: 2 to 4. */
  private players = 2;

  init(data: { level?: string; players?: number }): void {
    if (data?.level) this.level = data.level;
    this.players = validPlayers(data?.players);
  }

  create(): void {
    if (SPEED_BUTTONS) addSpeedButtons((n) => (this.speed = n));
    const json = this.cache.tilemap.get(this.level).data as TiledMap;
    const map = parseTiledMap(json);
    this.world = new World(map);

    // Every team gets a different starting point of the map, picked at random.
    const teamIds = teamIdsFor(this.players);
    const starts = assignStartPoints(map.spawns, teamIds);
    for (const teamId of teamIds) {
      const spawn = starts.get(teamId)!;
      const human = teamId === this.humanTeam;
      this.world.addTeam({
        id: teamId,
        name: teamName(teamId, this.players),
        color: TEAM_COLORS[teamId % TEAM_COLORS.length],
        isHuman: human,
      });
      for (const pic of buildingPictures()) addSpriteTexture(this, `${pic.name}-${teamId}`, buildingSprite(pic.type as 'house', TEAM_COLORS[teamId % TEAM_COLORS.length], pic.open, pic.variant));
      const hall = this.world.spawnStartingBase(teamId, spawn);
      if (!human) {
        const ai = new EconomyController();
        this.world.setController(teamId, ai);
        if (DEBUG_BOX && !this.debugShown) {
          this.debugShown = true;
          addDebugBox(() => ({ stock: stockLine(this.world, teamId), lines: ai.explain(this.world, teamId) }));
        }
      }
      if (human) this.hallPos = { x: hall.x + hall.w / 2, y: hall.y + hall.h / 2 };
    }

    // Terrain comes from the Tiled "terrain" layer (via the parsed map) and is baked into a few big images.
    bakeGround(map).forEach((chunk, i) => {
      const key = `ground-${i}`;
      this.textures.addCanvas(key, chunk.canvas);
      this.add.image(chunk.x, chunk.y, key).setOrigin(0, 0).setDepth(0);
    });

    if (TEST_BLUE_BASE) giveTestBase(this.world, this.humanTeam);
    this.world.enableVictory();
    addGameOverBanner(this.world, this.humanTeam, this.level, this.players);
    this.world.enableFog(); // from here on each side only knows what it has seen
    if (REVEAL_MAP) this.world.revealMapFor = this.humanTeam;
    this.createFog();
    this.overlay = this.add.graphics().setDepth(OVERLAY_DEPTH);
    this.ghost = this.add.image(0, 0, `house-${this.humanTeam}`).setDepth(OVERLAY_DEPTH - 1).setAlpha(0.65).setVisible(false);

    const cam = this.cameras.main;
    const size = worldSize(map.width, map.height);
    cam.setBounds(0, 0, size.width, size.height);
    cam.setBackgroundColor(0x2f4a22);
    cam.setZoom(1);
    this.centerOnTile(this.hallPos.x, this.hallPos.y);

    this.input.mouse?.disableContextMenu();
    this.input_ = new InputController(this);
    this.input_.attach();
    this.scale.on('resize', () => this.clampZoom());

    this.hud = new Hud(this);
    // The loading cover comes off once the first complete frame has been drawn.
    this.events.once('postupdate', () => this.game.events.once('postrender', hideLoading));
    this.fps = SHOW_FPS ? addFpsMeter() : NO_FPS_METER;
    // Phaser's own drawing of the scene is timed from just before it to just after.
    const beforeDraw = (): void => this.fps.start();
    const afterDraw = (): void => {
      this.fps.mark('draw');
      this.fps.frame(this.game.loop.actualFps);
    };
    this.game.events.on('prerender', beforeDraw);
    this.game.events.on('postrender', afterDraw);
    this.events.once('shutdown', () => {
      this.game.events.off('prerender', beforeDraw);
      this.game.events.off('postrender', afterDraw);
      this.fps.destroy();
    });
    this.events.once('shutdown', () => this.hud?.destroy());

    // menu (resume / surrender / quit) and control groups, in the top left
    const removeToolbar = addToolbar({
      world: this.world,
      humanTeam: this.humanTeam,
      selection: () => [...this.selectedVillagers],
      select: (ids) => this.selectVillagers(ids),
      centerOn: (ids) => {
        const us = ids.map((id) => this.world.villagers.get(id)).filter((v): v is Villager => !!v);
        if (us.length > 0) this.centerOnTile(us.reduce((n, v) => n + v.x, 0) / us.length, us.reduce((n, v) => n + v.y, 0) / us.length);
      },
      toast: (m) => this.toast(m),
    });
    this.events.once('shutdown', removeToolbar);
    this.horn = new AttackHorn(this.world, this.humanTeam); // a horn when you are attacked
  }

  /** Game speed for watching the computer player (key "\\"): 1, 2, 4 or 8 simulation steps per frame. */
  private speed = 1;
  private debugShown = false;
  cycleSpeed(): void {
    if (!SPEED_BUTTONS) return;
    this.speed = this.speed >= 16 ? 1 : this.speed * 2;
  }

  private fps!: ReturnType<typeof addFpsMeter>;

  override update(time: number, deltaMs: number): void {
    this.fps.start();
    const dt = Math.min(deltaMs, 100) / 1000;
    this.input_.update(dt);
    for (let i = 0; i < this.speed; i++) this.world.update(dt);
    this.horn.poll();
    this.pruneSelection();
    if (this.demolishing && this.selectedWorkers().length === 0) this.stopDemolish();
    this.fps.mark('logic');
    this.syncViews();
    this.fps.mark('sprites');
    this.drawFog();
    this.fps.mark('fog');
    this.drawOverlay();
    this.fps.mark('overlay');
    this.hud?.update(time);
    this.fps.mark('hud+minimap');
    this.applyCameraBounds();
  }

  /** Screen px the HTML HUD covers at the top and bottom of the view (set by the HUD as it lays out). */
  private viewInsets = { top: 0, bottom: 0 };
  private boundsKey = '';

  setViewInsets(top: number, bottom: number): void {
    this.viewInsets = { top, bottom };
  }

  /** The camera may scroll past the map's top and bottom edges by as much as the HUD covers there, so the ground under the
   *  resource bar, the action panel and the minimap can always be brought into the open part of the screen. */
  private applyCameraBounds(): void {
    const cam = this.cameras.main;
    const { top, bottom } = this.viewInsets;
    const key = `${top}|${bottom}|${cam.zoom}`;
    if (key === this.boundsKey) return;
    this.boundsKey = key;
    const size = worldSize(this.world.map.width, this.world.map.height);
    const t = top / cam.zoom, b = bottom / cam.zoom;
    cam.setBounds(0, -t, size.width, size.height + t + b);
  }

  /** The fog is one small image stretched over the map. Drawing it as thousands of vector diamonds every frame was far too slow. */
  private createFog(): void {
    const size = worldSize(this.world.map.width, this.world.map.height);
    if (this.textures.exists('fog')) this.textures.remove('fog');
    this.fogTex = this.textures.createCanvas('fog', Math.ceil(size.width * FOG_SCALE), Math.ceil(size.height * FOG_SCALE))!;
    this.fogTex.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.add.image(0, 0, 'fog').setOrigin(0, 0).setScale(1 / FOG_SCALE).setDepth(OVERLAY_DEPTH - 3);
    this.fogTileCanvas.width = this.world.map.width;
    this.fogTileCanvas.height = this.world.map.height;
    this.fogTiles = new ImageData(this.world.map.width, this.world.map.height);
    for (let i = 0; i < this.fogTiles.data.length; i += 4) this.fogTiles.data.set([5, 7, 12], i);
    this.fogKey = -1;
  }

  /** Black over ground never seen, a veil over ground seen before but not in sight now. Redrawn only when the vision changes. */
  private drawFog(): void {
    const w = this.world;
    if (w.visionStamp === this.fogKey) return;
    this.fogKey = w.visionStamp;
    const ctx = this.fogTex.context;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.fogTex.width, this.fogTex.height);
    const vis = w.visionForDisplay(this.humanTeam);
    if (vis) {
      const { width, height } = w.map;
      const data = this.fogTiles.data;
      for (let ty = 0; ty < height; ty++) {
        for (let tx = 0; tx < width; tx++) {
          data[(ty * width + tx) * 4 + 3] = !vis.isExplored(tx, ty) ? 255 : vis.isVisible(tx, ty) ? 0 : 128;
        }
      }
      this.fogTileCanvas.getContext('2d')!.putImageData(this.fogTiles, 0, 0);
      // Stretch the square tile image into the isometric diamond: where tile (0,0) goes, and where one step in x and in y go.
      const o = this.tileToWorldPos(0, 0), x = this.tileToWorldPos(1, 0), y = this.tileToWorldPos(0, 1);
      ctx.setTransform((x.x - o.x) * FOG_SCALE, (x.y - o.y) * FOG_SCALE, (y.x - o.x) * FOG_SCALE, (y.y - o.y) * FOG_SCALE, o.x * FOG_SCALE, o.y * FOG_SCALE);
      ctx.imageSmoothingEnabled = false; // keep tile edges where they are
      ctx.drawImage(this.fogTileCanvas, 0, 0);
    }
    this.fogTex.refresh();
  }

  // ───────────────────────────── camera helpers ─────────────────────────────

  /** World px of a (fractional) tile position. */
  /** World px -> screen px (the inverse of toWorld). */
  toScreen(wx: number, wy: number): { x: number; y: number } {
    const c = this.cameras.main;
    return { x: (wx - c.worldView.centerX) * c.zoom + c.width / 2, y: (wy - c.worldView.centerY) * c.zoom + c.height / 2 };
  }

  /** Where the placement ghost's centre is on screen (for the confirm / cancel buttons), or null when not placing. */
  placementScreenAnchor(): { x: number; y: number } | null {
    const p = this.placement;
    if (!p) return null;
    if (p.row) { // the tick and cross float over the middle of a row that is waiting to be approved
      const m = p.row[Math.floor(p.row.length / 2)];
      const c = this.tileToWorldPos(m.x + 0.5, m.y + 0.5);
      return this.toScreen(c.x, c.y - 36);
    }
    const s = buildingSize(p.type, p.rotated);
    const c = this.tileToWorldPos(p.x + s.w / 2, p.y + s.h / 2);
    return this.toScreen(c.x, c.y - 22 - 14 * s.h);
  }

  tileToWorldPos(tx: number, ty: number): { x: number; y: number } {
    return tileToWorld(tx, ty, this.world.map.height);
  }

  /** Fractional tile position under a world px point (floor it for the tile itself). */
  worldToTilePos(wx: number, wy: number): { x: number; y: number } {
    return worldToTile(wx, wy, this.world.map.height);
  }

  /** Screen px -> world px, using the camera's current scroll/zoom. */
  toWorld(sx: number, sy: number): { x: number; y: number } {
    const c = this.cameras.main;
    return { x: c.scrollX + c.width / 2 + (sx - c.width / 2) / c.zoom, y: c.scrollY + c.height / 2 + (sy - c.height / 2) / c.zoom };
  }

  get minZoom(): number {
    const c = this.cameras.main;
    const m = this.world.map;
    const size = worldSize(m.width, m.height);
    // Don't zoom out past the point where the map no longer fills the screen.
    return Math.max(MIN_ZOOM, c.width / size.width, c.height / size.height);
  }

  clampZoom(): void {
    const c = this.cameras.main;
    c.setZoom(Phaser.Math.Clamp(c.zoom, this.minZoom, MAX_ZOOM));
  }

  /** Zoom keeping the world point under screen position (sx, sy) fixed. */
  zoomAt(sx: number, sy: number, zoom: number): void {
    const c = this.cameras.main;
    const before = this.toWorld(sx, sy);
    c.setZoom(Phaser.Math.Clamp(zoom, this.minZoom, MAX_ZOOM));
    const after = this.toWorld(sx, sy);
    c.scrollX += before.x - after.x;
    c.scrollY += before.y - after.y;
  }

  panByScreen(dx: number, dy: number): void {
    const c = this.cameras.main;
    c.scrollX -= dx / c.zoom;
    c.scrollY -= dy / c.zoom;
  }

  centerOnTile(tx: number, ty: number): void {
    const w = this.tileToWorldPos(tx, ty);
    this.cameras.main.centerOn(w.x, w.y - 14);
  }

  centerOnSelectionOrHall(): void {
    const v = [...this.selectedVillagers].map((id) => this.world.villagers.get(id)).find(Boolean);
    const b = this.selectedBuilding !== null ? this.world.buildings.get(this.selectedBuilding) : undefined;
    if (v) this.centerOnTile(v.x, v.y);
    else if (b) this.centerOnTile(b.x + b.w / 2, b.y + b.h / 2);
    else this.centerOnTile(this.hallPos.x, this.hallPos.y);
  }

  // ───────────────────────────── picking & selection ─────────────────────────────

  /** What is under a world-px point. Sprites are tall, so a click on a roof or treetop counts for the thing below it. */
  pickAt(wx: number, wy: number, generous = false): Pick {
    // Villagers: compare on screen, aiming at the body (about 14px above the feet).
    const reach = generous ? 26 : 15;
    let best: Villager | undefined;
    let bestD = reach;
    for (const v of this.world.villagers.values()) {
      if (!this.world.viewPerson(this.humanTeam, v)) continue;
      const f = this.tileToWorldPos(v.x, v.y);
      const d = Math.hypot(f.x - wx, f.y - 14 - wy);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    if (best) return { kind: 'villager', id: best.id };

    // Buildings and resources: try the clicked ground tile first, then tiles lower on screen (their sprites reach up).
    const reachUp = (kind: 'building' | 'resource', dy: number): Pick | null => {
      const t = this.worldToTilePos(wx, wy + dy);
      const ix = Math.floor(t.x);
      const iy = Math.floor(t.y);
      if (kind === 'building') {
        for (const b of this.world.buildings.values()) if (clickableAt(b, this.humanTeam, dy) && this.world.viewBuilding(this.humanTeam, b) && rectContains(b, ix, iy)) return { kind: 'building', id: b.id };
      } else {
        for (const r of this.world.resources.values()) if (r.x === ix && r.y === iy && this.world.viewExplored(this.humanTeam, r.x, r.y)) return { kind: 'resource', id: r.id };
      }
      return null;
    };
    for (const dy of [0, HALF_H, 2 * HALF_H, 3 * HALF_H]) {
      const hit = reachUp('resource', dy);
      if (hit && (dy === 0 || this.world.resources.get((hit as { id: EntityId }).id)?.kind === 'tree')) return hit;
    }
    for (const dy of [0, 20, 40, 60, 80, 100]) {
      const hit = reachUp('building', dy);
      if (hit) return hit;
    }
    const t = this.worldToTilePos(wx, wy);
    return { kind: 'ground', tx: Math.floor(t.x), ty: Math.floor(t.y) };
  }

  isOwnVillager(id: EntityId): boolean {
    return this.world.villagers.get(id)?.teamId === this.humanTeam;
  }

  isOwnBuilding(id: EntityId): boolean {
    return this.world.buildings.get(id)?.teamId === this.humanTeam;
  }

  clearSelection(): void {
    this.selectedVillagers.clear();
    this.selectedBuilding = null;
    this.rallying = false;
  }

  /** The selected building if it trains units: the town hall, or a finished archery range or armory. */
  trainerSelected(): Building | undefined {
    const b = this.selectedBuilding !== null ? this.world.buildings.get(this.selectedBuilding) : undefined;
    return b && (b.type === 'townhall' || ((b.type === 'archery' || b.type === 'armory') && isComplete(b))) ? b : undefined;
  }

  toggleRally(): void {
    if (!this.trainerSelected()) return;
    this.rallying = !this.rallying;
    if (this.rallying) this.toast('Tap where new units should go (a resource to work it)');
  }

  clearRally(): void {
    const b = this.trainerSelected();
    if (!b) return;
    this.world.commandSetRally(this.humanTeam, b.id, null);
    this.toast('Rally point cleared');
  }

  /** Set the selected building's rally point to what is at this world-px point: a resource or farm to work, or the ground. */
  setRallyAt(wx: number, wy: number): void {
    const b = this.trainerSelected();
    this.rallying = false;
    if (!b) return;
    const pick = this.pickAt(wx, wy, true);
    const farm = pick.kind === 'building' ? this.world.buildings.get(pick.id) : undefined;
    let r;
    if (pick.kind === 'resource') r = this.world.commandSetRally(this.humanTeam, b.id, { resourceId: pick.id });
    else if (farm && farm.teamId === this.humanTeam && farm.farm) r = this.world.commandSetRally(this.humanTeam, b.id, { resourceId: farm.id });
    else {
      const t = this.worldToTilePos(wx, wy);
      r = this.world.commandSetRally(this.humanTeam, b.id, { x: Math.floor(t.x) + 0.5, y: Math.floor(t.y) + 0.5 });
    }
    this.toast(r.ok ? 'Rally point set' : r.reason);
  }

  selectVillagers(ids: Iterable<EntityId>, additive = false): void {
    if (!additive) this.clearSelection();
    this.selectedBuilding = null;
    for (const id of ids) if (this.isOwnVillager(id)) this.selectedVillagers.add(id);
  }

  /** Double tap: every unit of the same kind on your team that is on screen. They can then be given a command together. */
  selectSimilarOnScreen(id: EntityId): void {
    const u = this.world.villagers.get(id);
    if (!u || u.teamId !== this.humanTeam) return;
    const view = this.cameras.main.worldView;
    const ids = this.world
      .teamUnits(this.humanTeam)
      .filter((v) => {
        if (v.role !== u.role) return false;
        const f = this.tileToWorldPos(v.x, v.y);
        return f.x >= view.x && f.x <= view.right && f.y - 14 >= view.y && f.y - 14 <= view.bottom;
      })
      .map((v) => v.id);
    this.selectVillagers(ids);
  }

  selectBuilding(id: EntityId): void {
    if (!this.isOwnBuilding(id)) return;
    this.clearSelection();
    this.selectedBuilding = id;
  }

  /** Villagers whose body lies inside the (screen-aligned) world-pixel rectangle. */
  selectInRect(x0: number, y0: number, x1: number, y1: number): void {
    const [minX, maxX] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [minY, maxY] = [Math.min(y0, y1), Math.max(y0, y1)];
    const ids = this.world
      .teamUnits(this.humanTeam)
      .filter((v) => {
        const f = this.tileToWorldPos(v.x, v.y);
        return f.x >= minX && f.x <= maxX && f.y - 14 >= minY && f.y - 14 <= maxY;
      })
      .map((v) => v.id);
    if (ids.length > 0) this.selectVillagers(ids);
    else this.clearSelection();
  }

  private lastIdleId: number | null = null;

  /** Clicking the idle counter: select the next idle villager and centre the view on them, wrapping round. */
  centerOnNextIdle(): void {
    const idle = this.world.teamVillagers(this.humanTeam).filter((v) => v.state === 'idle');
    const id = nextIdle(idle.map((v) => v.id), this.lastIdleId);
    if (id === null) return this.toast('No idle villagers');
    this.lastIdleId = id;
    const v = idle.find((x) => x.id === id)!;
    this.selectVillagers([id]);
    this.centerOnTile(v.x, v.y);
  }

  /** Keyboard: step through villagers one at a time. */
  cycleVillager(dir: 1 | -1): void {
    const all = this.world.teamVillagers(this.humanTeam).sort((a, b) => a.id - b.id);
    if (all.length === 0) return;
    const cur = this.selectedVillagers.size === 1 ? [...this.selectedVillagers][0] : null;
    const i = cur === null ? -1 : all.findIndex((v) => v.id === cur);
    const next = all[(i + dir + all.length) % all.length];
    this.selectVillagers([next.id]);
    this.centerOnTile(next.x, next.y);
  }

  private pruneSelection(): void {
    for (const id of [...this.selectedVillagers]) if (!this.world.villagers.has(id)) this.selectedVillagers.delete(id);
    if (this.selectedBuilding !== null && !this.world.buildings.has(this.selectedBuilding)) this.selectedBuilding = null;
  }

  // ───────────────────────────── commands ─────────────────────────────

  /** True if a pick is something of another team (a person or a building) that spearmen can attack. */
  isEnemyPick(pick: Pick): boolean {
    if (pick.kind === 'villager') {
      const t = this.world.villagers.get(pick.id)?.teamId;
      return t !== undefined && t !== this.humanTeam;
    }
    if (pick.kind === 'building') {
      const t = this.world.buildings.get(pick.id)?.teamId;
      return t !== undefined && t !== this.humanTeam;
    }
    return false;
  }

  selectedSoldiers(): Villager[] {
    return [...this.selectedVillagers].map((id) => this.world.villagers.get(id)).filter((v): v is Villager => !!v && isSoldier(v.role));
  }

  selectedWorkers(): Villager[] {
    return [...this.selectedVillagers].map((id) => this.world.villagers.get(id)).filter((v): v is Villager => !!v && v.role === 'villager');
  }

  /** Right-click / tap on the map with people selected: attack, gather, farm, build or move. */
  commandAt(pick: Pick): boolean {
    const all = [...this.selectedVillagers];
    if (all.length === 0) return false;
    const team = this.humanTeam;
    const workers = this.selectedWorkers().map((v) => v.id);
    const spearmen = this.selectedSoldiers().map((v) => v.id);

    // An enemy person or building: the selected spearmen go into attack mode and attack it.
    if (this.isEnemyPick(pick)) {
      if (spearmen.length === 0) return false;
      const id = (pick as { id: EntityId }).id;
      const r = this.world.commandAttack(team, spearmen, id);
      if (!r.ok) this.toast(r.reason);
      else {
        const p = this.world.villagers.get(id) ?? this.world.buildings.get(id);
        if (p) this.marker('w' in p ? p.x + p.w / 2 : p.x, 'w' in p ? p.y + p.h / 2 : p.y, 0xff5a4a);
      }
      return r.ok;
    }

    // An unfinished site of ours: the selected villagers carry on building it.
    if (pick.kind === 'building' && workers.length > 0) {
      const site = this.world.buildings.get(pick.id);
      if (site && site.teamId === team && !isComplete(site)) {
        const r = this.world.commandContinueBuild(team, workers, site.id);
        if (!r.ok) this.toast(r.reason);
        else this.marker(site.x + site.w / 2, site.y + site.h / 2, 0xffc94a);
        return r.ok;
      }
    }

    let target: EntityId | null = null;
    if (pick.kind === 'resource') target = pick.id;
    else if (pick.kind === 'building' && this.world.buildings.get(pick.id)?.farm) target = pick.id;

    if (target !== null) {
      if (workers.length === 0) return false;
      const g = this.world.getGatherable(target)!;
      const r = this.world.commandGather(team, workers, target);
      if (!r.ok) this.toast(r.reason);
      else this.marker(g.x + g.w / 2, g.y + g.h / 2, RESOURCE_COLOR[g.type]);
      return r.ok;
    }
    if (pick.kind === 'ground') {
      const r = this.world.commandMove(team, all, { x: pick.tx, y: pick.ty });
      if (!r.ok) this.toast(r.reason);
      else this.marker(pick.tx + 0.5, pick.ty + 0.5, 0xffffff);
      return r.ok;
    }
    return false;
  }

  /** Train a spearman at the selected town hall. */
  requestTrainSpearman(): void {
    const hall = this.selectedBuilding !== null ? this.world.buildings.get(this.selectedBuilding) : undefined;
    if (!hall || hall.type !== 'townhall') return this.toast('Select the town hall to train spearmen');
    const r = this.world.trainSpearman(this.humanTeam, hall.id);
    if (!r.ok) this.toast(r.reason);
  }

  /** Train an archer at the selected archery range. */
  requestTrainArcher(): void {
    const range = this.selectedBuilding !== null ? this.world.buildings.get(this.selectedBuilding) : undefined;
    if (!range || range.type !== 'archery') return this.toast('Select an archery range to train archers');
    const r = this.world.trainArcher(this.humanTeam, range.id);
    if (!r.ok) this.toast(r.reason);
  }

  /** Train a swordsman at the selected armory. */
  requestTrainSwordsman(): void {
    const armory = this.selectedBuilding !== null ? this.world.buildings.get(this.selectedBuilding) : undefined;
    if (!armory || armory.type !== 'armory') return this.toast('Select an armory to train swordsmen');
    const r = this.world.trainSwordsman(this.humanTeam, armory.id);
    if (!r.ok) this.toast(r.reason);
  }

  /** Cancel place `index` of the selected building's training queue (the cost comes back). */
  requestCancelTraining(index: number): void {
    if (this.selectedBuilding === null) return;
    const r = this.world.cancelTraining(this.humanTeam, this.selectedBuilding, index);
    if (!r.ok) this.toast(r.reason);
  }

  /** Switch the selected spearmen between guard and attack. */
  requestSetMode(mode: SoldierMode): void {
    const r = this.world.commandSetMode(this.humanTeam, this.selectedSoldiers().map((v) => v.id), mode);
    if (!r.ok) this.toast(r.reason);
  }

  /** The mode all selected spearmen share, or null if they differ (or none is selected). */
  selectedMode(): SoldierMode | null {
    const modes = new Set(this.selectedSoldiers().map((v) => v.mode));
    return modes.size === 1 ? [...modes][0] : null;
  }

  /** Train a villager at the selected town hall (the town hall's only job). */
  requestTrain(): void {
    const hall = this.selectedBuilding !== null ? this.world.buildings.get(this.selectedBuilding) : undefined;
    if (!hall || hall.type !== 'townhall') return this.toast('Select the town hall to train villagers');
    const r = this.world.trainVillager(this.humanTeam, hall.id);
    if (!r.ok) this.toast(r.reason);
  }

  // ───────────────────────────── building placement ─────────────────────────────

  /** Buildings are put up by villagers: the first selected villager will be the builder. */
  beginPlacement(type: BuildingType): void {
    const builderId = [...this.selectedVillagers].find((id) => this.world.villagers.has(id));
    if (builderId === undefined) return this.toast('Select a villager to build');
    const team = this.world.getTeam(this.humanTeam);
    const spec = BUILDINGS[type];
    const short = team.resources.firstShortfall(spec.cost);
    if (short) return this.toast(`Not enough ${short}`);
    if (spec.population > 0 && this.world.populationCap(this.humanTeam) + spec.population > POPULATION_HARD_CAP) {
      return this.toast(`Population limit (${POPULATION_HARD_CAP}) reached`);
    }
    const start = this.lastMouse ? this.toWorld(this.lastMouse.x, this.lastMouse.y) : this.toWorld(this.cameras.main.width / 2, this.cameras.main.height / 2);
    this.stopDemolish();
    this.placement = { type, x: 0, y: 0, builderId, rotated: false, dragFrom: null, row: null };
    this.placeGhostAtWorld(start.x, start.y);
  }

  /** Centre the footprint on a world-pixel position. */
  placeGhostAtWorld(wx: number, wy: number): void {
    if (!this.placement) return;
    const spec = buildingSize(this.placement.type, this.placement.rotated);
    const t = this.worldToTilePos(wx, wy);
    this.placement.x = Math.round(t.x - spec.w / 2);
    this.placement.y = Math.round(t.y - spec.h / 2);
  }

  /** The map was clicked or tapped while placing: the ghost goes there (and follows the mouse again). */
  movePlacement(wx: number, wy: number): void {
    if (this.placement) this.placement.pinned = false;
    this.placeGhostAtWorld(wx, wy);
  }

  /** Turn a gate being placed a quarter round (it runs along x or along y). */
  rotatePlacement(): void {
    const p = this.placement;
    if (!p || p.type !== 'gate') return;
    p.rotated = !p.rotated;
  }

  nudgePlacement(dx: number, dy: number): void {
    if (!this.placement) return;
    this.placement.x += dx;
    this.placement.y += dy;
  }

  /** Why the ghost can't be placed right now, or null if it can. */
  placementProblem(): string | null {
    if (!this.placement) return null;
    if (this.placement.row) return this.wallRow().some((t) => t.ok) ? null : "Can't build there";
    const r = this.world.canPlaceBuilding(this.humanTeam, this.placement.type, this.placement.x, this.placement.y, this.placement.rotated);
    return r.ok ? null : r.reason;
  }

  confirmPlacement(): void {
    const p = this.placement;
    if (!p) return;
    if (p.row) return this.buildRow(p.row);
    const r = this.world.commandBuild(this.humanTeam, p.builderId, p.type, p.x, p.y, p.rotated, p.previous !== undefined);
    if (!r.ok) return this.toast(r.reason);
    this.selectVillagers([p.builderId]); // keep the builder selected so you can watch the progress
    // Walls are put up one tile at a time: stay in placement mode (✕ or Esc stops) and the builder carries on from wall to wall.
    if (p.type === 'wall' && this.world.getTeam(this.humanTeam).resources.canAfford(BUILDINGS.wall.cost)) return;
    // Offer the same building again right beside this one, to make rows easy (✕ or Esc stops).
    const at = { x: p.x, y: p.y };
    const next = nextInRow(this.world, this.humanTeam, p.type, at, p.rotated, p.previous);
    if (!next) this.placement = null;
    else Object.assign(p, next, { previous: at, pinned: true });
  }

  /** ✕ / Esc / right-click: first drops a row that is waiting for approval, then ends placement. */
  cancelPlacement(): void {
    if (this.placement?.row) this.placement.row = null;
    else this.placement = null;
  }

  // ───────────────────────────── dragging a row of walls ─────────────────────────────

  get wallDragging(): boolean {
    return this.placement?.dragFrom != null;
  }

  /** A press while placing walls: the row starts at the ghost's tile. */
  startWallDrag(): void {
    const p = this.placement;
    if (p && p.type === 'wall') {
      p.dragFrom = { x: p.x, y: p.y };
      p.row = null;
    }
  }

  cancelDrags(): void {
    if (this.placement) this.placement.dragFrom = null;
    this.demolishDrag = null;
  }

  /** The row of walls the ghost stands for (just its own tile when not dragging), each tile with whether it can be put up and paid for. */
  wallRow(): { x: number; y: number; ok: boolean }[] {
    const p = this.placement;
    if (!p || p.type !== 'wall') return [];
    const from = p.dragFrom ?? { x: p.x, y: p.y };
    const res = this.world.getTeam(this.humanTeam).resources;
    const cost = BUILDINGS.wall.cost;
    let n = 0;
    return (p.row ?? lineTiles(from.x, from.y, p.x, p.y)).map((t) => {
      const free = this.world.canPlaceBuilding(this.humanTeam, 'wall', t.x, t.y).ok;
      const paid = (Object.keys(cost) as (keyof typeof cost)[]).every((k) => res.get(k) >= (n + 1) * (cost[k] ?? 0));
      const ok = free && paid;
      if (ok) n++;
      return { x: t.x, y: t.y, ok };
    });
  }

  /** The press was released: a drag over more than one tile leaves the row waiting for the tick (or the cross). */
  endWallDrag(): void {
    const p = this.placement;
    if (!p || !p.dragFrom) return;
    const row = lineTiles(p.dragFrom.x, p.dragFrom.y, p.x, p.y);
    p.dragFrom = null;
    if (row.length >= 2) p.row = row; // a plain click: the ghost moves, the tick builds that one tile
  }

  /** The tick was pressed on a row: put up every tile that can be built. */
  private buildRow(row: { x: number; y: number }[]): void {
    const p = this.placement!;
    const team = this.humanTeam;
    const r = this.world.commandBuildLine(team, p.builderId, 'wall', row);
    if (r.placed.length === 0) return this.toast(r.reason ?? "Can't build there");
    p.row = null;
    // The other selected villagers each take a share, spread along the row; everyone carries on from wall to wall.
    const helpers = this.selectedWorkers().map((v) => v.id).filter((id) => id !== p.builderId);
    helpers.forEach((id, i) => this.world.commandContinueBuild(team, [id], r.placed[Math.floor(((i + 1) * r.placed.length) / (helpers.length + 1))].id));
    if (r.skipped > 0) this.toast(`Put up ${r.placed.length} of ${row.length} walls${r.reason ? ` (${r.reason})` : ''}`);
    if (!this.world.getTeam(team).resources.canAfford(BUILDINGS.wall.cost)) this.placement = null;
  }

  // ───────────────────────────── demolishing ─────────────────────────────

  toggleDemolish(): void {
    if (this.demolishing) return this.stopDemolish();
    if (this.selectedWorkers().length === 0) return this.toast('Select a villager to demolish');
    this.placement = null;
    this.demolishing = true;
    this.toast('Click or drag over your buildings to pull them down. Esc stops.');
  }

  stopDemolish(): void {
    this.demolishing = false;
    this.demolishDrag = null;
  }

  private tileUnder(wx: number, wy: number): { x: number; y: number } {
    const t = this.worldToTilePos(wx, wy);
    return { x: Math.floor(t.x), y: Math.floor(t.y) };
  }

  startDemolishDrag(wx: number, wy: number): void {
    if (!this.demolishing) return;
    const t = this.tileUnder(wx, wy);
    this.demolishDrag = { x0: t.x, y0: t.y, x1: t.x, y1: t.y, wx, wy };
  }

  moveDemolishDrag(wx: number, wy: number): void {
    const d = this.demolishDrag;
    if (!d) return;
    const t = this.tileUnder(wx, wy);
    d.x1 = t.x;
    d.y1 = t.y;
  }

  /** The building of yours under a world point that can be pulled down: its own tile first (walls and gates only that way), then tall sprites by their roofs. */
  pickDemolishable(wx: number, wy: number): Building | undefined {
    for (const dy of [0, 20, 40, 60, 80, 100]) {
      const t = this.tileUnder(wx, wy + dy);
      const b = this.world.buildingAtTile(t.x, t.y);
      if (b && b.teamId === this.humanTeam && b.type !== 'townhall' && (dy === 0 || !isUnclickable(b))) return b;
    }
    return undefined;
  }

  /** What would be pulled down now: the buildings in the dragged rectangle, or the one under the pointer (`hover`, a world point). */
  demolishTargets(hover?: { x: number; y: number } | null): Building[] {
    const d = this.demolishDrag;
    if (d) {
      if (d.x0 === d.x1 && d.y0 === d.y1) {
        const b = this.pickDemolishable(d.wx, d.wy);
        return b ? [b] : [];
      }
      return this.world.demolishableIn(this.humanTeam, d.x0, d.y0, d.x1, d.y1);
    }
    const b = hover ? this.pickDemolishable(hover.x, hover.y) : undefined;
    return b ? [b] : [];
  }

  endDemolishDrag(): void {
    const targets = this.demolishTargets();
    this.demolishDrag = null;
    if (targets.length === 0) return this.toast('Nothing there to demolish');
    const r = this.world.commandDemolish(this.humanTeam, this.selectedWorkers().map((v) => v.id), targets.map((b) => b.id), true);
    if (!r.ok) return this.toast(r.reason);
    for (const b of targets.slice(0, 40)) this.marker(b.x + b.w / 2, b.y + b.h / 2, 0xff5a4a);
  }

  isPlacementTile(tx: number, ty: number): boolean {
    const p = this.placement;
    if (!p) return false;
    const s = buildingSize(p.type, p.rotated);
    return rectContains({ x: p.x, y: p.y, w: s.w, h: s.h }, tx, ty);
  }

  // ───────────────────────────── UI-facing info ─────────────────────────────

  toast(message: string): void {
    this.hud?.showMessage(message);
  }

  // ───────────────────────────── rendering ─────────────────────────────

  private marker(tx: number, ty: number, color: number): void {
    const p = this.tileToWorldPos(tx, ty);
    const c = this.add.ellipse(p.x, p.y, 28, 14, color, 0).setStrokeStyle(2, color).setDepth(OVERLAY_DEPTH - 2);
    this.tweens.add({ targets: c, scale: 2, alpha: 0, duration: 450, onComplete: () => c.destroy() });
  }

  /** Fish pods: now and then a fish leaps out of the water in an arc, with ripples where it leaves and lands. Only where you can see. */
  private syncFish(): void {
    const w = this.world;
    const live = new Set<EntityId>();
    for (const r of w.resources.values()) {
      if (r.kind !== 'fish') continue;
      live.add(r.id);
      let fx = this.fishFx.get(r.id);
      if (!fx) {
        const o = originOf('fish-leap'), ro = originOf('fish-splash');
        fx = {
          fish: this.add.image(0, 0, 'fish-leap').setOrigin(o.x, o.y).setVisible(false),
          rings: [0, 1].map(() => this.add.image(0, 0, 'fish-splash').setOrigin(ro.x, ro.y).setVisible(false)),
        };
        this.fishFx.set(r.id, fx);
      }
      const j = w.viewVisible(this.humanTeam, r.x, r.y) ? fishJump(w.time, r.id) : null;
      const p = this.tileToWorldPos(r.x + 0.5, r.y + 0.5);
      const depth = depthOf(r.x + 0.5, r.y + 0.5) + 0.01;
      if (j) fx.fish.setPosition(p.x + j.dx, p.y + j.dy).setRotation(j.angle).setDepth(depth).setVisible(true);
      else fx.fish.setVisible(false);
      fx.rings.forEach((ring, i) => {
        const s = j?.splashes[i];
        if (s) ring.setPosition(p.x + s.dx, p.y - 3).setScale(0.5 + 0.9 * s.progress).setAlpha(1 - s.progress).setDepth(depth - 0.005).setVisible(true);
        else ring.setVisible(false);
      });
    }
    for (const [id, fx] of this.fishFx) {
      if (live.has(id)) continue;
      fx.fish.destroy();
      fx.rings.forEach((ring) => ring.destroy());
      this.fishFx.delete(id);
    }
  }

  private syncViews(): void {
    this.syncFish();
    const seen = new Set<EntityId>();
    const w = this.world;

    for (const r of w.resources.values()) {
      seen.add(r.id);
      if (!this.views.has(r.id)) {
        const key = r.kind === 'tree' ? `tree-${treeKindFor(r.x, r.y)}` : r.kind === 'stone' ? 'rocks-stone' : r.kind === 'gold' ? 'rocks-gold' : r.kind === 'berries' ? 'bush' : 'fishpod';
        const p = this.tileToWorldPos(r.x + 0.5, r.y + 0.5);
        const o = originOf(key);
        this.views.set(r.id, this.add.image(p.x, p.y, key).setOrigin(o.x, o.y).setDepth(depthOf(r.x + 0.5, r.y + 0.5)));
      }
      this.views.get(r.id)!.setVisible(w.viewExplored(this.humanTeam, r.x, r.y)); // tall sprites would poke out of the fog
    }
    for (const b of w.buildings.values()) {
      seen.add(b.id);
      if (!this.views.has(b.id)) {
        const key = `${pictureName(w, b)}-${b.teamId}`;
        const p = this.tileToWorldPos(b.x, b.y);
        const o = originOf(key);
        this.views.set(b.id, this.add.image(p.x, p.y, key).setOrigin(o.x, o.y).setDepth(buildingDepth(b)));
      }
      this.views.get(b.id)!.setVisible(w.viewBuilding(this.humanTeam, b));
      // A site under construction is see-through and solidifies as it is built.
      this.views.get(b.id)!.setAlpha((isComplete(b) ? 1 : 0.3 + 0.5 * b.progress) * (1 - 0.55 * b.demolish));
      if (b.demolish > 0) this.views.get(b.id)!.setTint(0xff9a8a);
      else this.views.get(b.id)!.clearTint();
      if (b.type === 'gate' || b.type === 'wall' || b.type === 'tower') (this.views.get(b.id) as Phaser.GameObjects.Image).setTexture(`${pictureName(w, b)}-${b.teamId}`); // a shut gate is drawn shut; a wall joins its neighbours
    }
    const seenVillagers = new Set<EntityId>();
    for (const v of w.villagers.values()) {
      seenVillagers.add(v.id);
      let vv = this.villagerViews.get(v.id);
      if (!vv) {
        const bodyKey = `${v.role}-${v.teamId}`;
        const o = originOf(bodyKey);
        vv = {
          body: this.add.image(0, 0, bodyKey).setOrigin(o.x, o.y),
          arm: this.add.image(0, 0, armTexture(this, v.teamId, TEAM_COLORS[v.teamId % TEAM_COLORS.length], null, 0)).setOrigin(0.5, 0.5),
          net: this.add.image(0, 0, 'net').setVisible(false),
          icon: this.add.image(0, 0, 'carry-wood').setScale(CARRY_ICON_SCALE).setVisible(false),
          idle: this.add.image(0, 0, 'idle-marker').setScale(0.75).setVisible(false),
          facing: 1,
          lastX: v.x,
          pose: null,
          px: 0,
          py: 0,
        };
        this.villagerViews.set(v.id, vv);
      }

      // Face the thing being worked, otherwise the way we're walking.
      const aim = v.state === 'attacking' ? v.facing : null;
      const g = v.state === 'gathering' ? w.getGatherable(v.targetId) : (v.state === 'building' || v.state === 'demolishing') && v.buildId !== null ? w.buildings.get(v.buildId) : undefined;
      // Direction on screen (isometric): +x tile = down-right, +y tile = down-left.
      const gx = g ? g.x + g.w / 2 - v.x : 0;
      const gy = g ? g.y + g.h / 2 - v.y : 0;
      const tdx = aim ? (aim.x - aim.y) * 32 : g ? (gx - gy) * 32 : undefined;
      const tdy = aim ? (aim.x + aim.y) * 16 : g ? (gx + gy) * 16 : undefined;
      vv.facing = nextFacing(vv.facing, tdx ?? (v.x - v.y - vv.lastX) * 32);
      vv.lastX = v.x - v.y;

      const pose = villagerPose({ state: v.state, targetKind: v.targetKind, time: w.time, id: v.id, facing: vv.facing, role: v.role, swing: isSoldier(v.role) ? v.attackTimer / SOLDIERS[v.role].attackInterval : 0, targetDx: tdx, targetDy: tdy });
      const feet = this.tileToWorldPos(v.x, v.y);
      const px = feet.x;
      const py = feet.y + pose.bobY;
      const depth = unitDepth(v.x, v.y, w.buildings.values()); // in front of a fort when inside or beside it
      vv.pose = pose;
      vv.px = px;
      vv.py = py;

      vv.body.setPosition(px, py).setFlipX(pose.flip < 0).setDepth(depth);
      // The arm and its tool swing together from the shoulder; a mirrored villager mirrors the arm about it.
      const armKey = armTexture(this, v.teamId, TEAM_COLORS[v.teamId % TEAM_COLORS.length], pose.arm.tool, armFrame(pose.arm.angle));
      vv.arm.setTexture(armKey).setPosition(px + SHOULDER.x * pose.flip + pose.armShift.x, py + SHOULDER.y + pose.armShift.y).setScale(pose.flip, 1).setDepth(depth + 0.0005);
      const ic = v.carrying.amount > 0 ? carryIcon(v.carrying.type, v.carrying.source) : null;
      if (ic && v.state !== 'gathering') {
        // Hauling a load home: show what it is above the head, bobbing with the walk.
        vv.icon.setTexture(`carry-${ic}`).setPosition(px, py - 34).setDepth(depth + 0.001).setVisible(true);
      } else {
        vv.icon.setVisible(false);
      }
      // A waiting villager of ours shows a bobbing "!" so idle workers are easy to spot.
      if (v.state === 'idle' && v.teamId === this.humanTeam && v.role === 'villager') {
        vv.idle.setPosition(px, py - 36 + Math.sin(w.time * 4 + v.id) * 1.5).setDepth(depth + 0.002).setVisible(true);
      } else {
        vv.idle.setVisible(false);
      }
      if (pose.net) {
        vv.net.setPosition(px + pose.net.x, py + pose.net.y).setScale(pose.net.scale).setAlpha(pose.net.alpha).setRotation(pose.net.angle).setDepth(depth + 0.0006).setVisible(true);
      } else {
        vv.net.setVisible(false);
      }
      const shown = w.viewPerson(this.humanTeam, v);
      vv.body.setVisible(shown);
      vv.arm.setVisible(shown);
      if (!shown) { vv.net.setVisible(false); vv.icon.setVisible(false); vv.idle.setVisible(false); }
    }
    for (const [id, vv] of this.villagerViews) {
      if (!seenVillagers.has(id)) {
        vv.body.destroy();
        vv.arm.destroy();
        vv.net.destroy();
        vv.icon.destroy();
        vv.idle.destroy();
        this.villagerViews.delete(id);
      }
    }

    for (const [id, img] of this.views) {
      if (!seen.has(id)) {
        img.destroy();
        this.views.delete(id);
      }
    }
  }

  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();
    const w = this.world;
    // progress bars of an enemy building only show while it is in sight (never in the fog)
    const barShown = (b: Building): boolean => b.teamId === this.humanTeam || w.viewVisible(this.humanTeam, b.x + b.w / 2, b.y + b.h / 2);

    // selection markers: an ellipse on the ground under each selected villager
    for (const id of this.selectedVillagers) {
      const v = w.villagers.get(id);
      if (!v) continue;
      const f = this.tileToWorldPos(v.x, v.y);
      g.lineStyle(2, 0xffffff, 0.95).strokeEllipse(f.x, f.y + 1, 26, 12);
    }
    // where each selected unit is heading or working: a line to the spot and a pulsing ring on it
    const COLORS = { move: 0xffffff, gather: 0x7bd36b, build: 0xffc94a, demolish: 0xff5a4a, attack: 0xff4a3a } as const;
    const pulse = 1 + 0.12 * Math.sin(w.time * 6);
    for (const id of this.selectedVillagers) {
      const v = w.villagers.get(id);
      const d = v ? unitDestination(w, v) : null;
      if (!v || !d) continue;
      const a = this.tileToWorldPos(v.x, v.y);
      const b = this.tileToWorldPos(d.x, d.y);
      const c = COLORS[d.kind];
      g.lineStyle(2, c, 0.55).lineBetween(a.x, a.y - 4, b.x, b.y);
      g.lineStyle(3, c, 0.95).strokeEllipse(b.x, b.y, 34 * pulse, 17 * pulse);
      g.fillStyle(c, 0.9).fillCircle(b.x, b.y, 3);
    }
    const sb = this.selectedBuilding !== null ? w.buildings.get(this.selectedBuilding) : undefined;
    if (sb) this.footprint(g, sb.x, sb.y, sb.w, sb.h, 0xffffff, 0.95, 3);
    if (sb?.rally) { // a line from the building to its rally point and a flag on it
      const a = this.tileToWorldPos(sb.x + sb.w / 2, sb.y + sb.h / 2);
      const r = this.tileToWorldPos(sb.rally.x, sb.rally.y);
      g.lineStyle(2, 0xffe678, 0.8).lineBetween(a.x, a.y, r.x, r.y);
      g.lineStyle(2, 0xffffff, 1).lineBetween(r.x, r.y, r.x, r.y - 26);
      g.fillStyle(0xffd23a, 1).fillTriangle(r.x, r.y - 26, r.x + 16, r.y - 20, r.x, r.y - 14);
    }

    // rope from the hand to a cast net
    for (const vv of this.villagerViews.values()) {
      const n = vv.pose?.net;
      if (n && vv.pose) g.lineStyle(2, 0xe2d3a8, 0.9).lineBetween(vv.px + vv.pose.hand.x, vv.py + vv.pose.hand.y, vv.px + n.x, vv.py + n.y);
    }

    // training progress bar above town halls
    for (const b of w.buildings.values()) {
      const item = b.trainQueue[0];
      if (!item || !barShown(b)) continue;
      const frac = 1 - item.remaining / unitTrainTime(item.unit);
      const c = this.tileToWorldPos(b.x + b.w / 2, b.y + b.h / 2);
      const x = c.x - 32;
      const y = b.type === 'townhall' ? c.y - 128 : c.y - 82;
      g.fillStyle(0x000000, 0.6).fillRect(x, y, 64, 7);
      g.fillStyle(0x6bdc6b).fillRect(x + 1, y + 1, 62 * Phaser.Math.Clamp(frac, 0, 1), 5);
    }

    // construction progress above sites that are being built
    for (const b of w.buildings.values()) {
      if (isComplete(b) || !barShown(b)) continue;
      const c = this.tileToWorldPos(b.x + b.w / 2, b.y + b.h / 2);
      const x = c.x - 24;
      const y = c.y - 22 - 14 * b.h;
      g.fillStyle(0x000000, 0.65).fillRect(x, y, 48, 7);
      g.fillStyle(0xffc94a).fillRect(x + 1, y + 1, 46 * Phaser.Math.Clamp(b.progress, 0, 1), 5);
    }

    // how far a building has been pulled down
    for (const b of w.buildings.values()) {
      if (b.demolish <= 0 || !barShown(b)) continue;
      const c = this.tileToWorldPos(b.x + b.w / 2, b.y + b.h / 2);
      const x = c.x - 24;
      const y = c.y - 22 - 14 * b.h;
      g.fillStyle(0x000000, 0.65).fillRect(x, y, 48, 7);
      g.fillStyle(0xe5493a).fillRect(x + 1, y + 1, 46 * Phaser.Math.Clamp(b.demolish, 0, 1), 5);
    }

    // health bars: only shown once something is hurt
    const bar = (cx: number, y: number, width: number, hp: number, max: number): void => {
      const f = Phaser.Math.Clamp(hp / max, 0, 1);
      g.fillStyle(0x000000, 0.7).fillRect(cx - width / 2 - 1, y - 1, width + 2, 6);
      g.fillStyle(f > 0.5 ? 0x55d46a : f > 0.25 ? 0xf0c43a : 0xe5493a).fillRect(cx - width / 2, y, width * f, 4);
    };
    for (const b of w.buildings.values()) {
      if (b.hp >= b.maxHp * b.progress - 0.01 || (b.teamId !== this.humanTeam && !w.viewVisible(this.humanTeam, b.x + b.w / 2, b.y + b.h / 2))) continue;
      const c = this.tileToWorldPos(b.x + b.w / 2, b.y + b.h / 2);
      bar(c.x, b.type === 'townhall' ? c.y - 112 : c.y - 30 - 14 * b.h, b.type === 'townhall' ? 56 : 36, b.hp, b.maxHp);
    }
    for (const v of w.villagers.values()) {
      if (v.hp >= v.maxHp - 0.01 || !w.viewPerson(this.humanTeam, v)) continue;
      const f = this.tileToWorldPos(v.x, v.y);
      bar(f.x, f.y - 46, 24, v.hp, v.maxHp);
    }

    // arrows in the air
    for (const a of w.arrows) {
      if (!w.viewVisible(this.humanTeam, a.fromX, a.fromY) && !w.viewVisible(this.humanTeam, a.toX, a.toY)) continue;
      const t = Phaser.Math.Clamp(a.age / ARROW_FLIGHT, 0, 1);
      const p0 = this.tileToWorldPos(a.fromX, a.fromY);
      const p1 = this.tileToWorldPos(a.toX, a.toY);
      const lift = Math.sin(t * Math.PI) * 10; // a little arc
      const hx = p0.x + (p1.x - p0.x) * t;
      const hy = p0.y - 14 + (p1.y - p0.y) * t - lift;
      const len = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
      const dx = (p1.x - p0.x) / len, dy = (p1.y - p0.y) / len;
      g.lineStyle(2, 0xe8e2c8, 1).lineBetween(hx - dx * 12, hy - dy * 12, hx, hy);
      g.fillStyle(0xd6dce1).fillCircle(hx, hy, 1.6);
    }

    // demolish mode: the dragged rectangle and the buildings it would pull down
    if (this.demolishing) {
      const d = this.demolishDrag;
      if (d && !(d.x0 === d.x1 && d.y0 === d.y1)) {
        const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
        this.footprint(g, x, y, Math.abs(d.x1 - d.x0) + 1, Math.abs(d.y1 - d.y0) + 1, 0xff5a4a, 0.9, 2, 0.12);
      }
      const hover = this.lastMouse && !d ? this.toWorld(this.lastMouse.x, this.lastMouse.y) : null;
      for (const b of this.world.demolishQueued(this.selectedWorkers().map((v) => v.id))) this.footprint(g, b.x, b.y, b.w, b.h, 0xff9a3a, 0.8, 2, 0.15);
      for (const b of this.demolishTargets(hover)) this.footprint(g, b.x, b.y, b.w, b.h, 0xff5a4a, 0.95, 3, 0.3);
    }

    // placement ghost: the building sprite plus a coloured footprint on the ground
    const p = this.placement;
    const row = p && p.type === 'wall' ? this.wallRow() : [];
    this.lineGhosts.forEach((im, i) => im.setVisible(i < row.length && row.length > 1));
    if (row.length > 1) {
      // a row being dragged out: every wall of it
      const horizontal = row[0].y === row[row.length - 1].y;
      const key = `wall-${horizontal ? 10 : 5}-${this.humanTeam}`;
      const o = originOf(key);
      row.forEach((t, i) => {
        while (this.lineGhosts.length <= i) this.lineGhosts.push(this.add.image(0, 0, key).setAlpha(0.6).setVisible(false));
        const at = this.tileToWorldPos(t.x, t.y);
        this.lineGhosts[i].setTexture(key).setOrigin(o.x, o.y).setPosition(at.x, at.y).setDepth(buildingDepth({ x: t.x, y: t.y, w: 1, h: 1 }) + 0.01).setTint(t.ok ? 0xffffff : 0xff6a6a).setVisible(true);
        this.footprint(g, t.x, t.y, 1, 1, t.ok ? 0x44ff44 : 0xff4444, 0.9, 2, 0.22);
      });
      this.ghost.setVisible(false);
    } else if (p) {
      const ok = this.placementProblem() === null;
      const key = `${ghostName(p.type, p.rotated)}-${this.humanTeam}`;
      const o = originOf(key);
      const at = this.tileToWorldPos(p.x, p.y);
      this.ghost.setTexture(key).setOrigin(o.x, o.y).setPosition(at.x, at.y).setTint(ok ? 0xffffff : 0xff6a6a).setVisible(true);
      const s = buildingSize(p.type, p.rotated);
      this.footprint(g, p.x, p.y, s.w, s.h, ok ? 0x44ff44 : 0xff4444, 0.9, 2, 0.22);
    } else {
      this.ghost.setVisible(false);
    }

    // rubber-band box
    if (this.boxRect) {
      const { x0, y0, x1, y1 } = this.boxRect;
      g.fillStyle(0xffffff, 0.12).fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      g.lineStyle(1, 0xffffff, 0.9).strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
  }

  /** Outline (and optional fill) of a tile rectangle drawn as a ground diamond. */
  private footprint(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, color: number, alpha: number, width: number, fillAlpha = 0): void {
    const pts = [this.tileToWorldPos(x, y), this.tileToWorldPos(x + w, y), this.tileToWorldPos(x + w, y + h), this.tileToWorldPos(x, y + h)];
    if (fillAlpha > 0) g.fillStyle(color, fillAlpha).fillPoints(pts, true);
    g.lineStyle(width, color, alpha).strokePoints(pts, true, true);
  }
}
