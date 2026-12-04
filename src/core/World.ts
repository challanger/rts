import { TeamVision, VISION } from './vision';
import { reachableFrom } from './reach';
import { BUILDINGS, FARM_SPEC, GATHER_SPECS, POPULATION_HARD_CAP, RESOURCE_KINDS, SEPARATION, START_RESOURCES, START_VILLAGERS, TRAINED_AT, VILLAGER, ARROW_FLIGHT, CHAIN_BUILD_RADIUS, ANY_BUILD_RADIUS, buildingSize, demolishRefund, demolishTime, GATE, TOWER, isDefence, isSoldier, unitCost, unitTrainTime, type SoldierMode, type UnitRole } from './config';
import { isComplete, type AfterBreach, type Building, type Gatherable, type ResourceNode, type Team, type Villager } from './entities';
import { distToRect, isAdjacentToRect, rectContains, rectsOverlap, tileOf } from './geometry';
import type { GameMap, SpawnPoint } from './GameMap';
import { findPath, type PathGrid } from './pathfinding';
import { Stockpile } from './Stockpile';
import type { TeamController } from './controller';
import { assignBuild, assignGather, command, createVillager, nextDemolition, releaseTarget, retreat, updateVillager } from './villagers';
import { fail, OK, type BuildingType, type EntityId, type GatherKind, type Result, type TeamId, type Vec2 } from './types';

const isStationary = (v: Villager): boolean =>
  v.state === 'idle' || v.state === 'gathering' || v.state === 'building' || v.state === 'demolishing' || v.state === 'attacking' ||
  (v.path.length === 0 && (v.state === 'moving' || v.state === 'chasing' || v.state === 'toPost')); // arrived, or waiting for a way to open

/** Counters for the end-of-game screens. */
export interface TeamStats {
  unitsProduced: number;
  unitsKilled: number;
  unitsLost: number;
  buildingsBuilt: number;
  buildingsLost: number;
  buildingsDestroyed: number;
}

export interface TeamDef {
  id: TeamId;
  name: string;
  color: number;
  isHuman?: boolean;
}

/**
 * The whole simulation: pure TypeScript, no Phaser. Phaser only renders it and feeds it commands.
 * Every command takes a teamId and is rejected for entities that team doesn't own,
 * which is what lets computer-controlled teams use exactly the same API as the player.
 */
export class World {
  readonly teams = new Map<TeamId, Team>();
  readonly resources = new Map<EntityId, ResourceNode>();
  readonly buildings = new Map<EntityId, Building>();
  readonly villagers = new Map<EntityId, Villager>();
  /** Simulation time in seconds. */
  time = 0;

  private nextId = 1;
  /** Entity id occupying each tile (0 = free). Blocks movement. */
  private readonly occupant: Int32Array;
  private readonly controllers = new Map<TeamId, TeamController>();
  /** Fog of war: off unless `enableFog()` is called (then every team only knows what it has seen). */
  private readonly fog = new Map<TeamId, TeamVision>();
  private fogOn = false;
  private sinceVision = Infinity;
  /** Goes up every time what the teams can see is recomputed (renderers redraw the fog when it changes). */
  visionStamp = 0;
  private readonly grid: PathGrid;

  constructor(
    readonly map: GameMap,
    private readonly rng: () => number = Math.random,
  ) {
    this.occupant = new Int32Array(map.width * map.height);
    this.grid = { width: map.width, height: map.height, isWalkable: (x, y) => this.isPassable(x, y), canStop: (x, y) => this.isWalkable(x, y) };
    for (const p of map.resources) {
      const spec = RESOURCE_KINDS[p.kind];
      const node: ResourceNode = {
        id: this.nextId++,
        kind: p.kind,
        type: spec.type,
        x: p.x,
        y: p.y,
        w: 1,
        h: 1,
        amount: p.amount ?? spec.defaultAmount,
        gatherRate: spec.gatherRate,
        maxGatherers: spec.maxGatherers,
        gatherers: new Set(),
      };
      this.resources.set(node.id, node);
      this.occupant[p.y * map.width + p.x] = node.id;
    }
  }

  // ───────────────────────── fog of war ─────────────────────────

  get fogEnabled(): boolean {
    return this.fogOn;
  }

  /** Turn the fog on: from now on each team sees only what its people and buildings have been near. */
  enableFog(): void {
    this.fogOn = true;
    this.sinceVision = Infinity;
    this.updateVision();
  }

  // ── defeat and victory (switched on by the game with enableVictory(); tests that don't ask never see it) ──
  private victoryOn = false;
  private readonly defeated = new Set<TeamId>();

  enableVictory(): void {
    this.victoryOn = true;
  }

  /** Counters per team for the end-of-game screens. */
  private readonly statTable = new Map<TeamId, TeamStats>();
  private readonly defeatedAt = new Map<TeamId, number>();
  private readonly surrendered = new Set<TeamId>();

  teamStats(teamId: TeamId): TeamStats {
    let s = this.statTable.get(teamId);
    if (!s) this.statTable.set(teamId, (s = { unitsProduced: 0, unitsKilled: 0, unitsLost: 0, buildingsBuilt: 0, buildingsLost: 0, buildingsDestroyed: 0 }));
    return s;
  }

  /** Everything the team has gathered and brought home, all four kinds together. */
  resourcesGathered(teamId: TeamId): number {
    const g = this.teams.get(teamId)?.gathered;
    return g ? g.wood + g.gold + g.stone + g.food : 0;
  }

  /** Percent (0-100, whole number) of the map's tiles the team has seen; 100 with the fog off. */
  exploredPercent(teamId: TeamId): number {
    const t = this.vision(teamId);
    if (!t) return 100;
    let n = 0;
    for (let i = 0; i < t.explored.length; i++) n += t.explored[i];
    return Math.round((100 * n) / t.explored.length);
  }

  /** Seconds the team played: until it was defeated or gave up, or the whole game for one still standing. */
  playTime(teamId: TeamId): number {
    return this.defeatedAt.get(teamId) ?? this.time;
  }

  hasSurrendered(teamId: TeamId): boolean {
    return this.surrendered.has(teamId);
  }

  private markDefeated(teamId: TeamId): void {
    if (this.defeated.has(teamId)) return;
    this.defeated.add(teamId);
    this.defeatedAt.set(teamId, this.time);
  }

  /** The team gives up: it is defeated at once (with two teams, the other one wins and everything stops). */
  surrender(teamId: TeamId): Result {
    if (!this.victoryOn) return fail('No game to give up');
    if (this.defeated.has(teamId)) return fail('Already over');
    this.surrendered.add(teamId);
    this.markDefeated(teamId);
    return OK;
  }

  /** A team is defeated when it has no finished town hall and none of its townspeople are left. */
  isDefeated(teamId: TeamId): boolean {
    return this.defeated.has(teamId);
  }

  /** The one team still standing once every other team is defeated, else null. */
  winner(): TeamId | null {
    if (!this.victoryOn || this.teams.size < 2) return null;
    const left = [...this.teams.keys()].filter((t) => !this.defeated.has(t));
    return left.length === 1 ? left[0] : null;
  }

  /** Some townsperson is in training, or the stock could pay for one (at a finished hall). */
  private canMakeTownsperson(teamId: TeamId): boolean {
    const halls = this.teamBuildings(teamId, 'townhall').filter((b) => b.progress >= 1);
    if (halls.some((h) => h.trainQueue.some((q) => q.unit === 'villager'))) return true;
    return halls.length > 0 && this.getTeam(teamId).resources.canAfford(VILLAGER.cost);
  }

  private checkDefeats(): void {
    for (const teamId of this.teams.keys()) {
      if (this.defeated.has(teamId)) continue;
      const hasHall = this.teamBuildings(teamId, 'townhall').some((b) => b.progress >= 1); // a site nobody is left to build does not count
      const hasPeople = this.teamVillagers(teamId).length > 0;
      if (!hasHall && !hasPeople) this.markDefeated(teamId);
      // a computer team with nobody left to work and nothing to train one with is finished: it can never recover
      else if (!hasPeople && !this.teams.get(teamId)!.isHuman && !this.canMakeTownsperson(teamId)) this.markDefeated(teamId);
    }
  }

  /** Debug: the team whose fog is not drawn and whose view shows everything (it still plays by the same rules otherwise). */
  revealMapFor: TeamId | null = null;

  /** The vision to DRAW for a team: undefined when its fog is switched off for watching. */
  visionForDisplay(teamId: TeamId): TeamVision | undefined {
    return this.revealMapFor === teamId ? undefined : this.vision(teamId);
  }

  /** Does the renderer show this person / building / tile to the team (everything, while `revealMapFor` is on)? */
  shows(teamId: TeamId): boolean {
    return this.revealMapFor === teamId;
  }

  // What the renderers ask: the same as the rules below, except everything is shown while the team's map is revealed.
  viewExplored = (t: TeamId, x: number, y: number): boolean => this.revealMapFor === t || this.isExplored(t, x, y);
  viewVisible = (t: TeamId, x: number, y: number): boolean => this.revealMapFor === t || this.isVisible(t, x, y);
  viewPerson = (t: TeamId, v: Villager): boolean => this.revealMapFor === t || this.canSeePerson(t, v);
  viewBuilding = (t: TeamId, b: Building): boolean => this.revealMapFor === t || this.canSeeBuilding(t, b);

  vision(teamId: TeamId): TeamVision | undefined {
    if (!this.fogOn) return undefined;
    let t = this.fog.get(teamId);
    if (!t) this.fog.set(teamId, (t = new TeamVision(this.map.width, this.map.height)));
    return t;
  }

  /** Recompute what every team can see right now (also called every VISION.every seconds by `update`). */
  updateVision(): void {
    if (!this.fogOn) return;
    this.visionStamp++;
    const ids = new Set<TeamId>([...this.teams.keys()]);
    for (const id of ids) {
      const t = this.vision(id)!;
      t.refresh([...this.villagers.values()].filter((v) => v.teamId === id), [...this.buildings.values()].filter((b) => b.teamId === id));
      for (const b of this.buildings.values()) {
        if (b.teamId !== id && !t.seenBuildings.has(b.id) && this.anyTileVisible(t, b)) t.seenBuildings.add(b.id);
      }
      for (const sid of t.seenBuildings) if (!this.buildings.has(sid)) t.seenBuildings.delete(sid);
    }
  }

  private anyTileVisible(t: TeamVision, b: Building): boolean {
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (t.isVisible(x, y)) return true;
    return false;
  }

  /** Has the team seen this tile? Always true with the fog off. */
  isExplored(teamId: TeamId, x: number, y: number): boolean {
    const t = this.vision(teamId);
    return !t || t.isExplored(Math.floor(x), Math.floor(y));
  }

  isVisible(teamId: TeamId, x: number, y: number): boolean {
    const t = this.vision(teamId);
    return !t || t.isVisible(Math.floor(x), Math.floor(y));
  }

  /** Can this team see that person right now? Its own people always. */
  canSeePerson(teamId: TeamId, v: Villager): boolean {
    return v.teamId === teamId || this.isVisible(teamId, v.x, v.y);
  }

  /** Is this building shown to the team: its own, one in sight now, or an enemy one it has seen before (remembered). */
  canSeeBuilding(teamId: TeamId, b: Building): boolean {
    if (b.teamId === teamId) return true;
    const t = this.vision(teamId);
    return !t || t.seenBuildings.has(b.id) || this.anyTileVisible(t, b);
  }

  // ───────────────────────── queries ─────────────────────────

  random(): number {
    return this.rng();
  }

  /** Farmland can be walked on (that is where the farmer stands); every other building and node blocks. */
  /** While set, finished walls and gates of other teams than this one count as open ground (planning a breach). */
  private passDefencesOf: TeamId | null = null;

  /**
   * A route to a tile that goes straight through the enemy's walls and gates as if they were not there; the first
   * wall or gate on it is where to break in. Null if even that is impossible.
   */
  /** Runs `fn` with other teams' finished walls and gates counted as open ground. */
  passingDefences<T>(teamId: TeamId, fn: () => T): T {
    this.passDefencesOf = teamId;
    try {
      return fn();
    } finally {
      this.passDefencesOf = null;
    }
  }

  findPathThroughDefences(teamId: TeamId, from: Vec2, to: Vec2): Vec2[] | null {
    this.passDefencesOf = teamId;
    try {
      return this.findPathToTile(from, to);
    } finally {
      this.passDefencesOf = null;
    }
  }

  /** Tiles that other teams' people stand on, set only while a route round them is being planned. */
  private unitBlocked: Set<number> | null = null;

  isWalkable(x: number, y: number): boolean {
    if (!this.map.isTerrainWalkable(x, y)) return false;
    if (this.unitBlocked?.has(y * this.map.width + x)) return false;
    const o = this.occupant[y * this.map.width + x];
    if (o === 0) return true;
    const b = this.buildings.get(o);
    if (b && this.passDefencesOf !== null && b.teamId !== this.passDefencesOf && (b.type === 'wall' || b.type === 'gate')) return true;
    if (!b || !isComplete(b)) return false;
    return b.type === 'farm' || (b.type === 'gate' && b.open); // a farm is only walkable once built; a gate while it stands open
  }

  /**
   * Can be walked through: everything walkable, plus ground under a structure that is still going up (it is only a
   * site, so people cross it). Nobody may stop there, see isWalkable (can stand) and `evictFromSites`.
   */
  isPassable(x: number, y: number): boolean {
    if (this.isWalkable(x, y)) return true;
    if (!this.map.isTerrainWalkable(x, y) || this.unitBlocked?.has(y * this.map.width + x)) return false;
    const o = this.occupant[y * this.map.width + x];
    const b = o === 0 ? undefined : this.buildings.get(o);
    return !!b && !isComplete(b);
  }

  /**
   * Somebody left standing on a building site (their walk ended there, or the building went up around them) is put
   * on the nearest tile where they can stand: walked there from an unfinished site, set down there from a finished one.
   */
  private evictFromSites(): void {
    for (const v of this.villagers.values()) {
      const tx = Math.floor(v.x), ty = Math.floor(v.y);
      if (!this.map.inBounds(tx, ty) || this.isWalkable(tx, ty)) continue;
      const b = this.buildingAtTile(tx, ty);
      if (!b) continue;
      const walking = v.path.length > 0 && v.state !== 'idle';
      if (!isComplete(b) && walking) continue; // passing through
      if (!isComplete(b) && v.state !== 'idle' && v.state !== 'moving') continue; // a builder or worker is busy; its own logic got it here
      let best: Vec2 | null = null;
      let bestD = Infinity;
      for (let r = 1; r <= 10 && !best; r++) {
        for (let y = ty - r; y <= ty + r; y++) {
          for (let x = tx - r; x <= tx + r; x++) {
            if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== r || !this.map.inBounds(x, y) || !this.isWalkable(x, y)) continue;
            const d = Math.hypot(x + 0.5 - v.x, y + 0.5 - v.y);
            if (d < bestD) { bestD = d; best = { x, y }; }
          }
        }
      }
      if (!best) continue;
      if (isComplete(b)) {
        v.x = best.x + 0.5;
        v.y = best.y + 0.5;
        v.path = [];
        if (v.state === 'moving') v.state = 'idle';
      } else {
        this.moveTo(v.teamId, [v.id], best);
      }
    }
  }

  /** The building covering a tile, if any. */
  buildingAtTile(x: number, y: number): Building | undefined {
    if (!this.map.inBounds(x, y)) return undefined;
    const o = this.occupant[y * this.map.width + x];
    return o === 0 ? undefined : this.buildings.get(o);
  }

  teamIds(): IterableIterator<TeamId> {
    return this.teams.keys();
  }

  teamIsHuman(id: TeamId): boolean {
    return this.teams.get(id)?.isHuman ?? false;
  }

  getTeam(id: TeamId): Team {
    const t = this.teams.get(id);
    if (!t) throw new Error(`Unknown team ${id}`);
    return t;
  }

  getGatherable(id: EntityId | null): Gatherable | undefined {
    if (id === null) return undefined;
    return this.resources.get(id) ?? this.buildings.get(id)?.farm;
  }

  teamBuildings(teamId: TeamId, type?: BuildingType): Building[] {
    return [...this.buildings.values()].filter((b) => b.teamId === teamId && (!type || b.type === type));
  }

  /** The team's villagers (workers). Spearmen are not included, see teamSpearmen / teamUnits. */
  teamVillagers(teamId: TeamId): Villager[] {
    return [...this.villagers.values()].filter((v) => v.teamId === teamId && v.role === 'villager');
  }

  teamSpearmen(teamId: TeamId): Villager[] {
    return [...this.villagers.values()].filter((v) => v.teamId === teamId && v.role === 'spearman');
  }

  teamArchers(teamId: TeamId): Villager[] {
    return [...this.villagers.values()].filter((v) => v.teamId === teamId && v.role === 'archer');
  }

  teamSwordsmen(teamId: TeamId): Villager[] {
    return [...this.villagers.values()].filter((v) => v.teamId === teamId && v.role === 'swordsman');
  }

  /** Spearmen, swordsmen and archers. */
  teamSoldiers(teamId: TeamId): Villager[] {
    return [...this.villagers.values()].filter((v) => v.teamId === teamId && isSoldier(v.role));
  }

  /** Everybody on the team: villagers and spearmen. */
  teamUnits(teamId: TeamId): Villager[] {
    return [...this.villagers.values()].filter((v) => v.teamId === teamId);
  }

  /** Villagers currently queued for training, which already count against the population cap. */
  populationQueued(teamId: TeamId): number {
    return this.teamBuildings(teamId).reduce((n, b) => n + b.trainQueue.length, 0);
  }

  populationUsed(teamId: TeamId): number {
    return this.teamUnits(teamId).length + this.populationQueued(teamId);
  }

  populationCap(teamId: TeamId): number {
    const provided = this.teamBuildings(teamId).reduce((n, b) => n + (isComplete(b) ? BUILDINGS[b.type].population : 0), 0);
    return Math.min(POPULATION_HARD_CAP, provided);
  }

  /** Capacity counting houses that are still being built, so you can't plan past the hard cap. */
  private populationCapPlanned(teamId: TeamId): number {
    return this.teamBuildings(teamId).reduce((n, b) => n + BUILDINGS[b.type].population, 0);
  }

  // ───────────────────────── pathing helpers (used by villager logic) ─────────────────────────

  findPathToRect(from: Vec2, r: { x: number; y: number; w: number; h: number }): Vec2[] | null {
    return findPath(
      this.grid,
      from,
      (x, y) => isAdjacentToRect(x, y, r),
      (x, y) => Math.max(0, distToRect(x, y, r) - 1.5),
    );
  }

  /**
   * Where a villager works from. A farmer stands on the farm itself; a berry picker stands to the side of the
   * bush (the two tiles that are left and right of it on screen) and only falls back to any neighbouring tile
   * when both sides are taken or walled in; everything else is worked from any touching tile.
   */
  findPathToGather(from: Vec2, g: Gatherable): Vec2[] | null {
    if (g.kind === 'farm') {
      return findPath(this.grid, from, (x, y) => rectContains(g, x, y), (x, y) => distToRect(x, y, g));
    }
    const sides = this.sideSpots(g);
    if (sides.length > 0) {
      const p = findPath(
        this.grid,
        from,
        (x, y) => sides.some((t) => t.x === x && t.y === y),
        (x, y) => Math.min(...sides.map((t) => Math.max(Math.abs(x - t.x), Math.abs(y - t.y)))),
      );
      if (p) return p;
    }
    return this.findPathToRect(from, g);
  }

  /** True if a villager standing on tile (x, y) is in the right place to work `g`. */
  isGatherSpot(x: number, y: number, g: Gatherable): boolean {
    return g.kind === 'farm' ? rectContains(g, x, y) : isAdjacentToRect(x, y, g);
  }

  /** Free tiles beside a berry bush on screen (left and right in the isometric view); none for other kinds. */
  private sideSpots(g: Gatherable): Vec2[] {
    if (g.kind !== 'berries') return [];
    return [{ x: g.x + 1, y: g.y - 1 }, { x: g.x - 1, y: g.y + 1 }].filter((t) => this.map.inBounds(t.x, t.y) && this.isWalkable(t.x, t.y));
  }

  /**
   * The exact spot (in tile units) a villager on tile (tx, ty) works from: beside a berry bush they stand a little
   * towards it so they are next to the bush, not a tile away from it. Null means "stay where you are".
   */
  workSpot(tx: number, ty: number, g: Gatherable): Vec2 | null {
    if (g.kind !== 'berries') return null;
    const dx = tx - g.x;
    const dy = ty - g.y;
    if (!((dx === 1 && dy === -1) || (dx === -1 && dy === 1))) return null;
    return { x: g.x + 0.5 + 0.7 * dx, y: g.y + 0.5 + 0.7 * dy };
  }

  /** A route to a tile that treats every tile an enemy person stands on as blocked (used when a person is stuck behind enemies). */
  findPathAroundEnemies(teamId: TeamId, from: Vec2, to: Vec2): Vec2[] | null {
    const blocked = new Set<number>();
    for (const o of this.villagers.values()) if (o.teamId !== teamId) blocked.add(Math.floor(o.y) * this.map.width + Math.floor(o.x));
    blocked.delete(to.y * this.map.width + to.x);
    this.unitBlocked = blocked;
    try {
      return this.findPathToTile(from, to);
    } finally {
      this.unitBlocked = null;
    }
  }

  findPathToTile(from: Vec2, to: Vec2, maxExpansions = Infinity): Vec2[] | null {
    return findPath(
      this.grid,
      from,
      (x, y) => x === to.x && y === to.y,
      (x, y) => {
        const dx = Math.abs(x - to.x);
        const dy = Math.abs(y - to.y);
        return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
      },
      maxExpansions,
    );
  }

  /** Closest drop-off building owned by the team, by straight-line distance. */
  nearestDropoff(teamId: TeamId, from: Vec2): Building | undefined {
    let best: Building | undefined;
    let bestD = Infinity;
    for (const b of this.buildings.values()) {
      if (b.teamId !== teamId || !BUILDINGS[b.type].dropoff) continue;
      const d = distToRect(Math.floor(from.x), Math.floor(from.y), b);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  /** Gatherables of a kind with remaining amount within maxDist tiles, nearest first. */
  gatherableCandidates(kind: GatherKind, from: Vec2, maxDist: number, limit = 8, teamId?: TeamId): Gatherable[] {
    // Farms belong to a team; never offer an opponent's farm when a team is given.
    const pool: Iterable<Gatherable> =
      kind === 'farm'
        ? [...this.buildings.values()].flatMap((b) => (b.farm && (teamId === undefined || b.teamId === teamId) ? [b.farm] : []))
        : this.resources.values();
    const out: { g: Gatherable; d: number }[] = [];
    for (const g of pool) {
      if (g.kind !== kind || g.amount <= 0) continue;
      const d = distToRect(Math.floor(from.x), Math.floor(from.y), g);
      if (d <= maxDist) out.push({ g, d });
    }
    out.sort((a, b) => a.d - b.d || a.g.id - b.g.id);
    return out.slice(0, limit).map((o) => o.g);
  }

  // ───────────────────────── setup ─────────────────────────

  addTeam(def: TeamDef): Team {
    if (this.teams.has(def.id)) throw new Error(`Team ${def.id} already exists`);
    const team: Team = {
      id: def.id,
      name: def.name,
      color: def.color,
      isHuman: def.isHuman ?? false,
      resources: new Stockpile(START_RESOURCES),
      gathered: new Stockpile(),
    };
    this.teams.set(def.id, team);
    return team;
  }

  /** Places the starting town hall (centred on the spawn tile) and the starting villagers. */
  spawnStartingBase(teamId: TeamId, spawn: SpawnPoint): Building {
    this.getTeam(teamId);
    const spec = BUILDINGS.townhall;
    const x = spawn.x - Math.floor(spec.w / 2);
    const y = spawn.y - Math.floor(spec.h / 2);
    const why = this.footprintProblem(x, y, spec.w, spec.h, true);
    if (why) throw new Error(`Cannot place town hall for team ${teamId} at (${spawn.x},${spawn.y}): ${why}`);
    const hall = this.addBuilding(teamId, 'townhall', x, y);
    for (let i = 0; i < START_VILLAGERS; i++) this.spawnVillagerNear(hall);
    return hall;
  }

  setController(teamId: TeamId, controller: TeamController): void {
    this.getTeam(teamId);
    this.controllers.set(teamId, controller);
  }

  // ───────────────────────── commands ─────────────────────────

  trainVillager(teamId: TeamId, hallId?: EntityId): Result {
    return this.trainUnit(teamId, 'villager', hallId);
  }

  trainSpearman(teamId: TeamId, hallId?: EntityId): Result {
    return this.trainUnit(teamId, 'spearman', hallId);
  }

  trainSwordsman(teamId: TeamId, armoryId?: EntityId): Result {
    return this.trainUnit(teamId, 'swordsman', armoryId);
  }

  trainArcher(teamId: TeamId, rangeId?: EntityId): Result {
    return this.trainUnit(teamId, 'archer', rangeId);
  }

  /**
   * Queue a person at the building that trains them (villagers and spearmen at the town hall, archers at the
   * archery range, swordsmen at the armory). The cost is paid now and the population cap counts queued people.
   */
  trainUnit(teamId: TeamId, role: UnitRole, buildingId?: EntityId): Result {
    const team = this.teams.get(teamId);
    if (!team) return fail('Unknown team');
    const type = TRAINED_AT[role];
    const places = this.teamBuildings(teamId, type).filter((h) => isComplete(h));
    const place = buildingId !== undefined ? places.find((h) => h.id === buildingId) : places.sort((a, b) => a.trainQueue.length - b.trainQueue.length)[0];
    if (!place) return fail(type === 'townhall' ? 'No town hall' : type === 'archery' ? 'Build an archery range first' : 'Build an armory first');
    if (place.trainQueue.length >= VILLAGER.maxQueue) return fail('Training queue is full');

    if (this.populationUsed(teamId) >= this.populationCap(teamId)) {
      return fail(
        this.populationCap(teamId) >= POPULATION_HARD_CAP
          ? `Population limit (${POPULATION_HARD_CAP}) reached`
          : 'Population full: build more houses',
      );
    }
    const cost = unitCost(role);
    const short = team.resources.firstShortfall(cost);
    if (short) return fail(`Not enough ${short}`);

    team.resources.spend(cost);
    place.trainQueue.push({ remaining: unitTrainTime(role), unit: role });
    return OK;
  }

  /** Take place `index` out of a building's training queue and give the whole cost back. The ones behind move up. */
  cancelTraining(teamId: TeamId, buildingId: EntityId, index: number): Result {
    const b = this.buildings.get(buildingId);
    if (!b || b.teamId !== teamId) return fail('Not your building');
    const item = b.trainQueue[index];
    if (!item) return fail('Nothing queued there');
    b.trainQueue.splice(index, 1);
    const cost = unitCost(item.unit);
    const res = this.getTeam(teamId).resources;
    for (const k of Object.keys(cost) as (keyof typeof cost)[]) res.add(k, cost[k] ?? 0);
    return OK;
  }

  /** Why a building can't go here, or OK. Used for the placement ghost and by placeBuilding. */
  canPlaceBuilding(teamId: TeamId, type: BuildingType, x: number, y: number, rotated = false): Result {
    const team = this.teams.get(teamId);
    if (!team) return fail('Unknown team');
    const spec = BUILDINGS[type];
    if (!spec.buildable) return fail(`${type} cannot be built`);
    if (type === 'townhall' && this.teamBuildings(teamId, 'townhall').length > 0) return fail('You already have a town hall'); // a new one only after the last is lost

    const size = buildingSize(type, rotated);
    const why = this.footprintProblem(x, y, size.w, size.h, false);
    if (why) return fail(why);

    if (spec.population > 0 && this.populationCapPlanned(teamId) + spec.population > POPULATION_HARD_CAP) {
      return fail(`Population limit (${POPULATION_HARD_CAP}) reached`);
    }
    const short = team.resources.firstShortfall(spec.cost);
    if (short) return fail(`Not enough ${short}`);
    return OK;
  }

  /** Puts a person on the map at once at a tile (scripted setup, tests). Training is the normal way. */
  addUnit(teamId: TeamId, role: UnitRole, x: number, y: number): Villager {
    this.getTeam(teamId);
    const v = createVillager(this.nextId++, teamId, x + 0.5, y + 0.5, role);
    this.villagers.set(v.id, v);
    return v;
  }

  /** Puts a finished building down at once (scripted setup, tests, computer teams). The player builds with commandBuild. */
  placeBuilding(teamId: TeamId, type: BuildingType, x: number, y: number, rotated = false): Result {
    const check = this.canPlaceBuilding(teamId, type, x, y, rotated);
    if (!check.ok) return check;
    this.getTeam(teamId).resources.spend(BUILDINGS[type].cost);
    this.addBuilding(teamId, type, x, y, true, rotated);
    return OK;
  }

  /**
   * A villager constructs a new building: the cost is paid now, a construction site appears, and the villager walks
   * over and builds it. A finished farm is worked by its builder straight away. With `queue`, a builder who is busy on
   * a site finishes that first and comes to this one afterwards.
   */
  commandBuild(teamId: TeamId, villagerId: EntityId, type: BuildingType, x: number, y: number, rotated = false, queue = false): Result {
    const v = this.villagers.get(villagerId);
    if (!v || v.teamId !== teamId || v.role !== 'villager') return fail('Select a villager to build');
    const check = this.canPlaceBuilding(teamId, type, x, y, rotated);
    if (!check.ok) return check;

    const cost = BUILDINGS[type].cost;
    const site = this.addBuilding(teamId, type, x, y, false, rotated);
    // A builder who is already putting up a wall, gate or tower just takes the next one when it is done (see finishedBuilding).
    const current = v.buildId === null ? undefined : this.buildings.get(v.buildId);
    const later = queue || (isDefence(type) && !!current && isDefence(current.type));
    if (later && current && !isComplete(current) && this.findPathToRect(tileOf(v), site)) {
      this.getTeam(teamId).resources.spend(cost);
      return OK;
    }
    if (!assignBuild(this, v, site)) {
      this.removeBuilding(site.id); // the builder can't get there: nothing is built or paid
      return fail("The villager can't reach that spot");
    }
    this.getTeam(teamId).resources.spend(cost);
    return OK;
  }

  /**
   * Builds a row of one kind of building (walls, normally) with one villager: every tile that can be placed is paid for
   * and becomes a site, and the villager works along them. Tiles that can't be used (blocked, or the money has run out)
   * are skipped. `placed` are the new sites, in order; `reason` is why the first skipped tile was skipped.
   */
  commandBuildLine(teamId: TeamId, villagerId: EntityId, type: BuildingType, tiles: Vec2[], rotated = false): { placed: Building[]; skipped: number; reason: string | null } {
    const placed: Building[] = [];
    let skipped = 0;
    let reason: string | null = null;
    for (const t of tiles) {
      const r = this.commandBuild(teamId, villagerId, type, t.x, t.y, rotated);
      const b = r.ok ? this.buildingAtTile(t.x, t.y) : undefined;
      if (b) placed.push(b);
      else {
        skipped++;
        if (!r.ok && reason === null) reason = r.reason;
      }
    }
    return { placed, skipped, reason };
  }

  /** The team's buildings that can be pulled down (everything but the town hall) that touch the tile rectangle x0..x1, y0..y1 (either order). */
  demolishableIn(teamId: TeamId, x0: number, y0: number, x1: number, y1: number): Building[] {
    const r = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0) + 1, h: Math.abs(y1 - y0) + 1 };
    return [...this.buildings.values()].filter((b) => b.teamId === teamId && b.type !== 'townhall' && rectsOverlap(b, r));
  }

  /**
   * Villagers pull buildings down. Each villager takes every n-th building (nearest to the first villager first) and
   * works through its share; with more villagers than buildings they share the buildings, and several on one building are proportionally faster. Two thirds of the cost comes back when a building is gone (see completeDemolition).
   */
  commandDemolish(teamId: TeamId, villagerIds: EntityId[], buildingIds: EntityId[], queue = false): Result {
    const workers = villagerIds.map((id) => this.villagers.get(id)).filter((v): v is Villager => !!v && v.teamId === teamId && v.role === 'villager');
    // Queueing: whatever a villager is already pulling down (or has listed) stays ahead of the new orders, and is not listed twice.
    const isBusy = (v: Villager) => v.state === 'toDemolish' || v.state === 'demolishing';
    const already = new Set<EntityId>();
    if (queue) for (const v of workers) if (isBusy(v)) { if (v.buildId !== null) already.add(v.buildId); v.demolishQueue.forEach((id) => already.add(id)); }
    const targets = buildingIds.map((id) => this.buildings.get(id)).filter((b): b is Building => !!b && b.teamId === teamId && b.type !== 'townhall' && !already.has(b.id));
    if (targets.length === 0) return fail(queue && buildingIds.length > 0 ? 'Already queued' : 'Nothing there to demolish');
    if (workers.length === 0) return fail('Select a villager to demolish');
    const o = tileOf(workers[0]);
    targets.sort((a, b) => distToRect(o.x, o.y, a) - distToRect(o.x, o.y, b) || a.id - b.id);
    let sent = 0;
    workers.forEach((v, i) => {
      const mine = targets.filter((_, j) => j % workers.length === i).map((b) => b.id);
      if (mine.length === 0) mine.push(targets[i % targets.length].id); // more villagers than buildings: the extra ones help, so it comes down faster
      if (queue && isBusy(v)) {
        v.demolishQueue = [...v.demolishQueue, ...mine.filter((id) => !v.demolishQueue.includes(id) && id !== v.buildId)];
        sent++;
        return;
      }
      nextDemolition(this, v, mine); // takes the first it can reach, the rest follow; idle if none can be reached
      if (isBusy(v)) sent++;
    });
    return sent > 0 ? OK : fail("The villagers can't reach it");
  }

  /** Buildings these villagers are pulling down or have lined up to pull down (for showing the queue). */
  demolishQueued(villagerIds: EntityId[]): Building[] {
    const ids = new Set<EntityId>();
    for (const id of villagerIds) {
      const v = this.villagers.get(id);
      if (!v) continue;
      if ((v.state === 'toDemolish' || v.state === 'demolishing') && v.buildId !== null) ids.add(v.buildId);
      v.demolishQueue.forEach((q) => ids.add(q));
    }
    return [...ids].map((i) => this.buildings.get(i)).filter((b): b is Building => !!b);
  }

  /** One demolisher's work for `dt` seconds; when it is down, the building is removed and its refund paid. */
  advanceDemolition(b: Building, dt: number): void {
    b.demolish = Math.min(1, b.demolish + dt / demolishTime(b.type));
    if (b.demolish >= 1) this.completeDemolition(b);
  }

  private completeDemolition(b: Building): void {
    const res = this.getTeam(b.teamId).resources;
    for (const [k, v] of Object.entries(demolishRefund(b.type))) res.add(k as 'wood', v as number);
    for (const item of b.trainQueue) for (const [k, v] of Object.entries(unitCost(item.unit))) res.add(k as 'wood', v as number); // people still queued are paid back in full
    // The demolishers move on to the rest of their list once the building has gone (removing it makes them idle).
    const crew = [...this.villagers.values()].filter((v) => v.buildId === b.id && (v.state === 'demolishing' || v.state === 'toDemolish')).map((v) => ({ v, queue: v.demolishQueue }));
    this.removeBuilding(b.id);
    for (const { v, queue } of crew) nextDemolition(this, v, queue);
  }

  /** The nearest unfinished building of the team (any kind) that nobody is working on, within `radius` of `from`. */
  nextBuildSite(teamId: TeamId, from: Vec2, radius = ANY_BUILD_RADIUS): Building | undefined {
    return this.nextDefenceSite(teamId, from, radius, true);
  }

  /** The nearest unfinished wall, gate or tower of the team that nobody is working on, within CHAIN_BUILD_RADIUS of `from`. */
  nextDefenceSite(teamId: TeamId, from: Vec2, radius = CHAIN_BUILD_RADIUS, anyKind = false): Building | undefined {
    const taken = new Set<EntityId>();
    for (const v of this.villagers.values()) if (v.buildId !== null) taken.add(v.buildId);
    let best: Building | undefined;
    let bestD = radius;
    for (const b of this.buildings.values()) {
      if (b.teamId !== teamId || isComplete(b) || (!anyKind && !isDefence(b.type)) || taken.has(b.id)) continue;
      const d = distToRect(Math.floor(from.x), Math.floor(from.y), b);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  /** Send villagers to (continue to) build an unfinished site, e.g. one whose builder was called away. */
  commandContinueBuild(teamId: TeamId, villagerIds: EntityId[], buildingId: EntityId): Result {
    const b = this.buildings.get(buildingId);
    if (!b || b.teamId !== teamId) return fail("That isn't yours");
    if (isComplete(b)) return fail('Already built');
    let sent = 0;
    for (const id of villagerIds) {
      const v = this.villagers.get(id);
      if (v && v.teamId === teamId && v.role === 'villager' && assignBuild(this, v, b)) sent++;
    }
    return sent > 0 ? OK : fail('No way to reach it');
  }

  /** One builder's work for `dt` seconds. Finishing a farm opens it for harvesting. */
  advanceConstruction(b: Building, dt: number): void {
    if (isComplete(b)) return;
    const before = b.progress;
    b.progress = Math.min(1, b.progress + dt / BUILDINGS[b.type].buildTime);
    b.hp = Math.min(b.maxHp, b.hp + (b.progress - before) * b.maxHp);
    if (b.maxHp - b.hp < 1e-6) b.hp = b.maxHp; // rounding must not leave a finished building a hair short of full // it is only as sturdy as the part that is built; damage taken stays taken
    if (isComplete(b)) {
      this.teamStats(b.teamId).buildingsBuilt++;
      this.finishConstruction(b);
    }
  }

  /** Send villagers to harvest a node or farm. */
  commandGather(teamId: TeamId, villagerIds: EntityId[], targetId: EntityId): Result {
    const target = this.getGatherable(targetId);
    if (!target || target.amount <= 0) return fail('Nothing to harvest there');
    const owner = this.buildings.get(targetId);
    if (owner && owner.teamId !== teamId) return fail("That isn't your farm");

    let assigned = 0;
    for (const id of villagerIds) {
      const v = this.villagers.get(id);
      if (v && v.teamId === teamId && v.role === 'villager' && assignGather(this, v, target)) assigned++;
    }
    return assigned > 0 ? OK : fail('No free spot to harvest');
  }

  commandMove(teamId: TeamId, villagerIds: EntityId[], tile: Vec2): Result {
    for (const id of villagerIds) { const v = this.villagers.get(id); if (v && v.teamId === teamId) v.after = null; }
    // Unexplored ground: nobody knows what is there, so the order never fails on a hidden obstacle; the people go as near as they can get.
    const blind = this.fogOn && !this.isExplored(teamId, tile.x, tile.y);
    if (!blind) {
      if (this.moveTo(teamId, villagerIds, tile)) return OK;
      if (!this.isWalkable(tile.x, tile.y)) return fail("Can't move there");
      // soldiers with no way through break through an enemy wall that is in the way; the others go as near as they can
      const rest = villagerIds.filter((id) => !this.breakThrough(this.villagers.get(id), tile, { kind: 'move', tile }));
      if (rest.length === 0) return OK;
      villagerIds = rest;
      // open ground that cannot be reached (walled in, across water): walk to the nearest point that can, and wait there
      return this.moveNear(teamId, villagerIds, tile) ? OK : fail('No path');
    }
    const near: Vec2[] = [tile];
    for (let r = 1; r <= 10; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) near.push({ x: tile.x + dx, y: tile.y + dy });
    }
    for (const t of near) if (this.map.inBounds(t.x, t.y) && this.isWalkable(t.x, t.y) && this.moveTo(teamId, villagerIds, t)) return OK;
    const rest = this.isWalkable(tile.x, tile.y) ? villagerIds.filter((id) => !this.breakThrough(this.villagers.get(id), tile, { kind: 'move', tile })) : villagerIds;
    if (rest.length === 0) return OK;
    villagerIds = rest;
    return this.moveNear(teamId, villagerIds, tile) ? OK : fail('No way through'); // nothing near it can be reached: go as near as possible
  }

  /** Send the team's listed people to a tile; true if at least one found a path. */
  private moveTo(teamId: TeamId, villagerIds: EntityId[], tile: Vec2): boolean {
    if (!this.isWalkable(tile.x, tile.y)) return false;
    let moved = 0;
    for (const id of villagerIds) {
      const v = this.villagers.get(id);
      if (!v || v.teamId !== teamId) continue;
      if (command.move(this, v, tile)) {
        moved++;
        if (isSoldier(v.role)) {
          v.fight = null; // a move order drops the fight; a guard now holds its new spot
          v.post = { x: tile.x + 0.5, y: tile.y + 0.5 };
          v.attackTimer = 0;
          v.hitDone = false;
        }
      }
    }
    return moved > 0;
  }

  /**
   * Combat hook: call when a villager is attacked. It drops what it is doing and runs to the nearest
   * town hall, delivering anything it carries. Combat (later) will call this; for now the UI can too.
   */
  onVillagerAttacked(villagerId: EntityId): void {
    const v = this.villagers.get(villagerId);
    if (v) retreat(this, v);
  }

  /** Switch soldiers between guard (hold the post, drive off close enemies) and attack. */
  commandSetMode(teamId: TeamId, ids: EntityId[], mode: SoldierMode): Result {
    let n = 0;
    for (const id of ids) {
      const v = this.villagers.get(id);
      if (!v || v.teamId !== teamId || !isSoldier(v.role)) continue;
      n++;
      if (v.mode === mode) continue;
      v.mode = mode;
      v.fight = null;
      v.after = null;
      if (mode === 'guard') v.post = { x: v.x, y: v.y }; // guard right where it stands
    }
    return n > 0 ? OK : fail('Select a soldier');
  }

  /** Soldiers attack an enemy person or building until it is destroyed (or they die). Switches them to attack mode. */
  /**
   * For each person: the tile they can walk to that is closest to `goal` (a point or a building's footprint), and go there.
   * Used when the goal itself cannot be reached.
   */
  moveNear(teamId: TeamId, villagerIds: EntityId[], goal: Vec2 | { x: number; y: number; w: number; h: number }): boolean {
    const rect = 'w' in goal ? goal : { x: goal.x, y: goal.y, w: 1, h: 1 };
    let moved = false;
    for (const id of villagerIds) {
      const v = this.villagers.get(id);
      if (!v || v.teamId !== teamId) continue;
      const best = this.nearestReachable(v, rect);
      if (best && this.moveTo(teamId, [id], best)) moved = true;
    }
    return moved;
  }

  /**
   * A soldier with no way to `goal` (a tile, or a building's footprint) other than through an enemy wall or gate goes
   * and breaks the first one on the way down, then carries on with `after`. False if it is not a soldier, or there is
   * no such wall (it is open ground, or it cannot be reached even then).
   */
  breakThrough(v: Villager | undefined, goal: Vec2 | { x: number; y: number; w: number; h: number }, after: AfterBreach): boolean {
    if (!v || !isSoldier(v.role)) return false;
    const here = { x: Math.floor(v.x), y: Math.floor(v.y) };
    const path = this.passingDefences(v.teamId, () => ('w' in goal ? this.findPathToRect(here, goal) : this.findPathToTile(here, goal)));
    if (!path) return false;
    for (const t of path) {
      const b = this.buildingAtTile(t.x, t.y);
      if (b && b.teamId !== v.teamId && isComplete(b) && (b.type === 'wall' || b.type === 'gate')) {
        v.fight = { id: b.id, explicit: true };
        v.ignoreId = null;
        v.after = after;
        v.path = [];
        v.state = 'idle';
        v.pathWait = 0;
        return true;
      }
    }
    return false;
  }

  /** The wall is down: carry on to where the soldier was going. */
  resumeAfterBreach(v: Villager): void {
    const a = v.after;
    v.after = null;
    if (!a) return;
    if (a.kind === 'move') this.commandMove(v.teamId, [v.id], a.tile);
    else if (this.buildings.has(a.id) || this.villagers.has(a.id)) this.commandAttack(v.teamId, [v.id], a.id);
  }

  /** The tile `v` can walk to that is nearest the rectangle, or null when it is already as near as it can get. */
  nearestReachable(v: Villager, rect: { x: number; y: number; w: number; h: number }): Vec2 | null {
    const here = { x: Math.floor(v.x), y: Math.floor(v.y) };
    const reach = reachableFrom(this, here.x, here.y);
    const w = this.map.width;
    let best: Vec2 | null = null;
    let bestD = distToRect(here.x + 0.5, here.y + 0.5, rect);
    for (let i = 0; i < reach.length; i++) {
      if (!reach[i]) continue;
      const x = i % w, y = Math.floor(i / w);
      const d = distToRect(x + 0.5, y + 0.5, rect);
      if (d < bestD - 1e-9) {
        bestD = d;
        best = { x, y };
      }
    }
    return best;
  }

  commandAttack(teamId: TeamId, ids: EntityId[], targetId: EntityId): Result {
    const b = this.buildings.get(targetId);
    const p = this.villagers.get(targetId);
    const owner = b?.teamId ?? p?.teamId;
    if (owner === undefined) return fail('Nothing to attack there');
    if (owner === teamId) return fail("That's your own");
    if (b ? !this.canSeeBuilding(teamId, b) : !this.canSeePerson(teamId, p!)) return fail("You can't see that");
    let n = 0;
    for (const id of ids) {
      const v = this.villagers.get(id);
      if (!v || v.teamId !== teamId || !isSoldier(v.role)) continue;
      v.mode = 'attack';
      v.fight = { id: targetId, explicit: true };
      v.ignoreId = null;
      v.after = null;
      n++;
    }
    return n > 0 ? OK : fail('Select a soldier');
  }

  /** An arrow in flight, for drawing only (the damage is dealt when it is loosed). */
  readonly arrows: { fromX: number; fromY: number; toX: number; toY: number; age: number; teamId: TeamId }[] = [];

  shootArrow(from: Vec2, to: Vec2, teamId: TeamId): void {
    this.arrows.push({ fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, age: 0, teamId });
  }

  /** When (sim time) each person or building was last hit by another team, and how many such hits each team has taken. */
  private hitAt = new Map<EntityId, number>();
  private hitsOn = new Map<TeamId, number>();

  private noteAttack(id: EntityId, teamId: TeamId, by: TeamId | undefined): void {
    if (by === undefined || by === teamId) return;
    this.hitAt.set(id, this.time);
    this.hitsOn.set(teamId, (this.hitsOn.get(teamId) ?? 0) + 1);
    if (this.hitAt.size > 400) for (const [k, t] of this.hitAt) if (this.time - t > 10) this.hitAt.delete(k);
  }

  /** True if this person or building was hit by an enemy in the last few seconds (the minimap flashes it). */
  isUnderAttack(id: EntityId, within = 5): boolean {
    const t = this.hitAt.get(id);
    return t !== undefined && this.time - t <= within;
  }

  /** How many hits from other teams this team has taken so far (goes up with every attack; the horn listens to it). */
  attacksOn(teamId: TeamId): number {
    return this.hitsOn.get(teamId) ?? 0;
  }

  /** Hit points off a person or building. Villagers run for the town hall when hit; at 0 or below the target is gone. */
  applyDamage(targetId: EntityId, amount: number, attacker?: Villager, byTeam?: TeamId): void {
    const killer = attacker?.teamId ?? byTeam;
    const b = this.buildings.get(targetId);
    if (b) {
      this.noteAttack(b.id, b.teamId, killer);
      b.hp -= amount;
      if (b.hp <= 0) {
        this.teamStats(b.teamId).buildingsLost++;
        if (killer !== undefined && killer !== b.teamId) this.teamStats(killer).buildingsDestroyed++;
        this.removeBuilding(b.id);
      }
      return;
    }
    const u = this.villagers.get(targetId);
    if (!u) return;
    this.noteAttack(u.id, u.teamId, killer);
    u.hp -= amount;
    if (u.hp <= 0) {
      this.teamStats(u.teamId).unitsLost++;
      if (killer !== undefined && killer !== u.teamId) this.teamStats(killer).unitsKilled++;
      releaseTarget(this, u);
      this.villagers.delete(u.id);
    } else if (u.role === 'villager') {
      retreat(this, u);
    } else if (attacker && !u.fight && u.state !== 'moving') {
      u.fight = { id: attacker.id, explicit: false }; // hit by someone: hit back
    }
  }

  // ───────────────────────── simulation ─────────────────────────

  update(dt: number): void {
    if (this.victoryOn && this.winner() !== null) return; // the game is decided: everything stands still
    this.time += dt;
    for (const b of this.buildings.values()) if (b.demolish === 0) this.updateTraining(b, dt);
    for (const v of [...this.villagers.values()]) if (this.villagers.has(v.id)) updateVillager(this, v, dt);
    this.updateDefences(dt);
    this.separateVillagers(dt);
    this.evictFromSites();
    for (const a of this.arrows) a.age += dt;
    for (let i = this.arrows.length - 1; i >= 0; i--) if (this.arrows[i].age >= ARROW_FLIGHT) this.arrows.splice(i, 1);
    if (this.fogOn) {
      this.sinceVision += dt;
      if (this.sinceVision >= VISION.every) {
        this.sinceVision = 0;
        this.updateVision();
      }
    }
    if (this.victoryOn) this.checkDefeats();
    for (const [teamId, c] of this.controllers) if (!this.defeated.has(teamId)) c.update(this, teamId, dt);
  }

  /** Gates open and shut; watch towers shoot. */
  private updateDefences(dt: number): void {
    for (const b of this.buildings.values()) {
      if (!isComplete(b) || (b.demolish > 0 && b.type === 'tower')) continue; // a tower being pulled down no longer shoots
      if (b.type === 'gate') this.updateGate(b);
      else if (b.type === 'tower') this.updateTower(b, dt);
    }
  }

  /** Open unless an enemy person is close; a gate with somebody standing in it never shuts on them. */
  private updateGate(b: Building): void {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    let enemyNear = false;
    let occupied = false;
    for (const v of this.villagers.values()) {
      const d = Math.hypot(v.x - cx, v.y - cy);
      if (v.teamId !== b.teamId && d < GATE.closeRadius) enemyNear = true;
      if (rectContains(b, Math.floor(v.x), Math.floor(v.y))) occupied = true;
    }
    if (!enemyNear) b.open = true;
    else if (!occupied) b.open = false;
  }

  /** Fires up to TOWER.arrows arrows at once at different enemy people in range, nearest first (all at one if only one is there). */
  private updateTower(b: Building, dt: number): void {
    b.cooldown = Math.max(0, b.cooldown - dt);
    if (b.cooldown > 0) return;
    const cx = b.x + 0.5;
    const cy = b.y + 0.5;
    const inRange: { v: Villager; d: number }[] = [];
    for (const v of this.villagers.values()) {
      if (v.teamId === b.teamId) continue;
      const d = Math.hypot(v.x - cx, v.y - cy);
      if (d <= TOWER.range) inRange.push({ v, d });
    }
    if (inRange.length === 0) return;
    inRange.sort((p, q) => p.d - q.d || p.v.id - q.v.id);
    for (let i = 0; i < TOWER.arrows; i++) {
      const target = inRange[i % inRange.length].v;
      if (!this.villagers.has(target.id)) continue; // already dead from the other arrow
      this.shootArrow({ x: cx, y: cy }, { x: target.x, y: target.y }, b.teamId);
      this.applyDamage(target.id, TOWER.damage, undefined, b.teamId);
    }
    b.cooldown = TOWER.interval;
  }

  /** True if a villager other than `except` is standing (not walking) closer than the separation distance to (x, y). */
  isCrowded(x: number, y: number, except: EntityId): boolean {
    for (const o of this.villagers.values()) {
      if (o.id === except || !isStationary(o)) continue;
      if (Math.hypot(o.x - x, o.y - y) < SEPARATION.distance - 1e-6) return true;
    }
    return false;
  }

  /** Slides apart villagers that are standing too close. Walking villagers are never pushed, they just pass. */
  private separateVillagers(dt: number): void {
    const vs = [...this.villagers.values()];
    const maxStep = SEPARATION.speed * dt;
    for (let i = 0; i < vs.length; i++) {
      for (let j = i + 1; j < vs.length; j++) {
        const a = vs[i];
        const b = vs[j];
        const sa = isStationary(a);
        const sb = isStationary(b);
        if (!sa && !sb) continue;
        if (a.teamId !== b.teamId && !(sa && sb)) continue; // nobody pushes another team's walkers: they go round them instead (see stepPath); two who are standing still do slide apart
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= SEPARATION.distance) continue;
        // exactly on top of each other: pick a direction from the ids so it is stable
        const ang = d < 1e-6 ? (a.id * 2.399 + b.id * 1.713) % (2 * Math.PI) : 0;
        const ux = d < 1e-6 ? Math.cos(ang) : dx / d;
        const uy = d < 1e-6 ? Math.sin(ang) : dy / d;
        const push = (SEPARATION.distance - d) * (sa && sb ? 0.5 : 1);
        if (sa) this.nudge(a, -ux * push, -uy * push, maxStep);
        if (sb) this.nudge(b, ux * push, uy * push, maxStep);
      }
    }
  }

  private nudge(v: Villager, dx: number, dy: number, maxStep: number): void {
    const len = Math.hypot(dx, dy);
    if (len > maxStep) {
      dx = (dx / len) * maxStep;
      dy = (dy / len) * maxStep;
    }
    const nx = v.x + dx;
    const ny = v.y + dy;
    if (this.isWalkable(Math.floor(nx), Math.floor(ny))) {
      v.x = nx;
      v.y = ny;
    } else if (this.isWalkable(Math.floor(nx), Math.floor(v.y))) v.x = nx;
    else if (this.isWalkable(Math.floor(v.x), Math.floor(ny))) v.y = ny;
  }

  /** Removes an exhausted node/farm and frees its tile(s). Called by villager logic. */
  removeDepleted(g: Gatherable): void {
    if (g.kind === 'farm') {
      this.removeBuilding(g.id);
    } else {
      this.resources.delete(g.id);
      this.setOccupant(g, 0);
    }
  }

  removeBuilding(id: EntityId): void {
    const b = this.buildings.get(id);
    if (!b) return;
    this.buildings.delete(id);
    this.setOccupant(b, 0);
    for (const v of this.villagers.values()) if (v.buildId === id) releaseTarget(this, v), (v.state = 'idle'), (v.path = []);
  }

  // ───────────────────────── internals ─────────────────────────

  private updateTraining(hall: Building, dt: number): void {
    const item = hall.trainQueue[0];
    if (!item) return;
    item.remaining = Math.max(0, item.remaining - dt);
    if (item.remaining > 0) return;
    const unit = this.spawnVillagerNear(hall, item.unit);
    if (!unit) return;
    hall.trainQueue.shift();
    this.teamStats(hall.teamId).unitsProduced++;
    this.sendToRally(hall, unit);
  }

  /** A new unit goes to its building's rally point: to work the resource or farm there, or to walk to the spot. */
  private sendToRally(b: Building, v: Villager): void {
    const r = b.rally;
    if (!r) return;
    if (r.gatherId !== undefined && v.role === 'villager') {
      const g = this.getGatherable(r.gatherId);
      if (g && g.amount > 0 && assignGather(this, v, g)) return;
    }
    const tile = { x: Math.floor(r.x), y: Math.floor(r.y) };
    if (!this.moveTo(v.teamId, [v.id], tile)) this.moveNear(v.teamId, [v.id], tile);
  }

  /** Where units trained at this building go: a spot on the ground, or a resource node or farm to work. Clear it with `null`. */
  commandSetRally(teamId: TeamId, buildingId: EntityId, target: { x: number; y: number } | { resourceId: EntityId } | null): Result {
    const b = this.buildings.get(buildingId);
    if (!b || b.teamId !== teamId) return fail("That isn't yours");
    if (!Object.values(TRAINED_AT).includes(b.type as 'townhall') ) return fail("Nothing is trained there");
    if (target === null) {
      delete b.rally;
      return OK;
    }
    if ('resourceId' in target) {
      const g = this.getGatherable(target.resourceId);
      if (!g || g.amount <= 0) return fail('Nothing to harvest there');
      b.rally = { x: g.x + g.w / 2, y: g.y + g.h / 2, gatherId: g.id };
      return OK;
    }
    if (!this.map.inBounds(Math.floor(target.x), Math.floor(target.y))) return fail("Can't send them there");
    b.rally = { x: target.x, y: target.y };
    return OK;
  }

  /**
   * Spawns on a random free tile one tile clear of the building, preferring the side that faces the camera, so a new
   * villager stands in the open rather than on the walls. Falls back to touching tiles. False if completely boxed in.
   */
  private spawnVillagerNear(b: Building, role: UnitRole = 'villager'): Villager | null {
    const ring = (d: number): Vec2[] => {
      const out: Vec2[] = [];
      for (let y = b.y - d; y < b.y + b.h + d; y++) {
        for (let x = b.x - d; x < b.x + b.w + d; x++) {
          const onRing = x < b.x - d + 1 || x >= b.x + b.w + d - 1 || y < b.y - d + 1 || y >= b.y + b.h + d - 1;
          if (onRing && this.map.inBounds(x, y) && this.isWalkable(x, y)) out.push({ x, y });
        }
      }
      return out;
    };
    const front = (t: Vec2) => t.x >= b.x + b.w || t.y >= b.y + b.h; // drawn in front of the building
    const outer = ring(2);
    const choices = [outer.filter(front), outer, ring(1)].find((c) => c.length > 0);
    if (!choices) return null;
    const t = choices[Math.floor(this.rng() * choices.length)];
    const v = createVillager(this.nextId++, b.teamId, t.x + 0.5, t.y + 0.5, role);
    this.villagers.set(v.id, v);
    return v;
  }

  private addBuilding(teamId: TeamId, type: BuildingType, x: number, y: number, finished = true, rotated = false): Building {
    const spec = BUILDINGS[type];
    const size = buildingSize(type, rotated);
    const b: Building = { id: this.nextId++, teamId, type, x, y, w: size.w, h: size.h, rotated, trainQueue: [], progress: finished ? 1 : 0, hp: finished ? spec.maxHp : 0, maxHp: spec.maxHp, open: true, cooldown: 0, demolish: 0 };
    this.buildings.set(b.id, b);
    this.setOccupant(b, b.id);
    if (finished) this.finishConstruction(b);
    return b;
  }

  private finishConstruction(b: Building): void {
    const { x, y } = b;
    const spec = BUILDINGS[b.type];
    if (b.type === 'farm') {
      b.farm = {
        id: b.id,
        kind: 'farm',
        type: FARM_SPEC.type,
        x,
        y,
        w: spec.w,
        h: spec.h,
        amount: FARM_SPEC.defaultAmount,
        gatherRate: GATHER_SPECS.farm.gatherRate,
        maxGatherers: FARM_SPEC.maxGatherers,
        gatherers: new Set(),
      };
    }
  }

  private setOccupant(r: { x: number; y: number; w: number; h: number }, id: number): void {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) this.occupant[y * this.map.width + x] = id;
    }
  }

  /** Returns a human-readable reason the footprint is unusable, or null if it's fine. */
  private footprintProblem(x: number, y: number, w: number, h: number, ignoreUnits: boolean): string | null {
    const rect = { x, y, w, h };
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (!this.map.inBounds(tx, ty)) return 'Outside the map';
        if (this.map.terrainAt(tx, ty) !== 'grass') return 'Must be built on grass';
        if (this.occupant[ty * this.map.width + tx] !== 0) return 'Something is in the way';
      }
    }
    if (!ignoreUnits) {
      for (const v of this.villagers.values()) {
        const t = tileOf(v);
        if (rectContains(rect, t.x, t.y)) return 'Villagers are in the way';
      }
    }
    return null;
  }
}
