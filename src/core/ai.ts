import { Military } from './aiMilitary';
import { reachableFrom } from './reach';
import { gateGap, planRing, ringWallTiles, type Ring } from './aiRing';
import { BUILDINGS, POPULATION_HARD_CAP, unitCost, type UnitRole } from './config';
import { isComplete, type Building, type Villager } from './entities';
import { distToRect, rectCenter, rectsOverlap } from './geometry';
import type { TeamController } from './controller';
import type { BuildingType, GatherKind, ResourceType, TeamId, Vec2 } from './types';
import type { World } from './World';

/** What the computer player is trying to stock up on. Food comes from berries, fish and farms. */
type Need = ResourceType;
const centroid = (bs: Building[]): Vec2 => ({ x: bs.reduce((n, b) => n + rectCenter(b).x, 0) / bs.length, y: bs.reduce((n, b) => n + rectCenter(b).y, 0) / bs.length });
const NEEDS: readonly Need[] = ['wood', 'food', 'stone', 'gold']; // also the order spare villagers are handed out in
const NODE_KINDS: Record<Need, readonly GatherKind[]> = { wood: ['tree'], stone: ['stone'], gold: ['gold'], food: ['berries', 'fish'] };

export const AI = {
  /** Seconds between decisions. */
  thinkEvery: 0.5,
  /** Seconds between checks for a resource running short. */
  balanceEvery: 5,
  /** Gather within this many tiles of the town hall; only go further once nothing is left inside it. */
  enemyBaseRadius: 18, // ground this close to an enemy town hall or tower is theirs: no harvesting there while there is other ground
  localRadius: 14,
  /** How much of each resource the AI wants in stock; the one furthest below its target gets the next worker. */
  target: { wood: 250, stone: 100, gold: 100, food: 150 } as Record<Need, number>,
  /** Below this a resource counts as "running low" and workers are moved onto it. */
  low: { wood: 50, stone: 40, gold: 40, food: 60 } as Record<Need, number>,
  /** A worker that was moved is left alone for this long, so workers are not shuffled back and forth. */
  moveCooldown: 15,
  /** The opening: this many villagers each build a house and then a farm. */
  builders: 2,
  buildOrder: ['house', 'farm'] as BuildingType[],
  /** Townspeople never go above this share of the maximum population; the rest of it is soldiers. */
  townspeopleShare: 1 / 3,
  /** Sentries (guard spearmen) and explorers (spearmen scouting the map). */
  sentries: 2,
  explorers: 2,
  /** The builder crew that puts up the big projects (archery, armory, towers, walls, houses, farms). */
  crew: 2,
  /** The palisade runs this many tiles out from the middle of the town hall on every side. */
  wallHalf: 14,
  /** Seconds a project that found no room is put off for. */
  retryAfter: 30,
};

/** A job for the builder crew. */
type Project = { kind: 'building'; type: BuildingType } | { kind: 'ring' };

/**
 * The red player. It uses the same World commands as a human, nothing more:
 *  - trains villagers whenever there is room and food, up to the population cap;
 *  - two villagers open the game by building a house and a farm each (so 2 houses and 2 farms); houses are
 *    grouped together in one area near the town hall and farms in another;
 *  - everyone else gathers a spread of wood, food (berries / fish / farming), stone and gold in equal shares
 *    (4 villagers: 1 each, 8 villagers: 2 each), close to the town hall first;
 *  - a villager keeps its task until the node is used up (the core then picks the next nearest node of the
 *    same kind); idle villagers get a new task straight away;
 *  - if a resource runs low, a worker from a plentiful resource is moved onto it.
 */
export class EconomyController implements TeamController {
  private clock = 0;
  private sinceBalance = 0;
  private recruited = 0;
  /** Opening builders and the buildings each still has to put up. */
  private readonly builders = new Map<number, BuildingType[]>();
  private readonly moved = new Map<number, number>();
  private readonly scouts = new Map<number, Vec2>();
  readonly military = new Military();
  /** The builder crew, and which of them are gathering until a project can be paid for. */
  private readonly crew = new Set<number>();
  private readonly filler = new Set<number>();
  private readonly blockedUntil = new Map<string, number>();
  private villagersTrained = 0;
  private opened = false;
  private ring: Ring | null = null;
  private ringHall = -1;
  private readonly workTried = new Map<string, number>();
  private readonly openingTried = new Map<number, number>();
  private readonly scoutTried = new Map<number, number>();
  /** Wall tiles given up on because a builder walled itself into a pocket there; they stay open. */
  private readonly leaveOpen = new Set<string>();
  /** Gates to put in the gaps made in our own wall to let people out (the ring's own gate led nowhere). */
  private lastExitAt = -Infinity;
  /** Wall tiles opened for one townsperson to get through: put back once it has passed. */
  private readonly reopen: { x: number; y: number; id: number; at: number }[] = [];
  private readonly exitGates: { x: number; y: number; rotated: boolean }[] = [];
  private readonly trapChecked = new Map<number, number>();
  private hallNote = '';

  /** The town hall is gone: a villager builds a new one (only one at a time - the world refuses a second). */
  private rebuildHall(world: World, teamId: TeamId): void {
    const people = world.teamVillagers(teamId);
    if (people.length === 0) return;
    const cost = BUILDINGS.townhall.cost;
    const res = world.getTeam(teamId).resources;
    if (!res.canAfford(cost)) {
      this.hallNote = `short of ${Object.entries(cost).filter(([k, n]) => res[k as ResourceType] < (n ?? 0)).map(([k, n]) => `${k} ${Math.floor(res[k as ResourceType])}/${n}`).join(', ')}`;
      return;
    }
    const mine = world.teamBuildings(teamId);
    const pts: Vec2[] = mine.length > 0 ? mine.map((b) => rectCenter(b)) : people.map((v) => ({ x: v.x, y: v.y }));
    const at = { x: pts.reduce((n, p) => n + p.x, 0) / pts.length, y: pts.reduce((n, p) => n + p.y, 0) / pts.length };
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let y = Math.floor(at.y) - 22; y <= Math.floor(at.y) + 22; y++) {
      for (let x = Math.floor(at.x) - 22; x <= Math.floor(at.x) + 22; x++) {
        const d = Math.hypot(x + 1.5 - at.x, y + 1.5 - at.y);
        if (d >= bestD || !world.canPlaceBuilding(teamId, 'townhall', x, y).ok) continue;
        const padded = { x: x - 1, y: y - 1, w: 5, h: 5 };
        if ([...world.buildings.values()].some((b) => rectsOverlap(padded, b))) continue;
        best = { x, y };
        bestD = d;
      }
    }
    if (!best) {
      this.hallNote = 'no room found for a new town hall';
      return;
    }
    const builder = [...people].sort((a, b) => Math.hypot(a.x - best!.x, a.y - best!.y) - Math.hypot(b.x - best!.x, b.y - best!.y))[0];
    const r = world.commandBuild(teamId, builder.id, 'townhall', best.x, best.y);
    this.hallNote = r.ok ? 'building a new town hall' : r.reason;
  }

  update(world: World, teamId: TeamId, dt: number): void {
    this.clock += dt;
    if (this.clock < AI.thinkEvery) return;
    const elapsed = this.clock;
    this.clock = 0;

    const hall = world.teamBuildings(teamId, 'townhall')[0];
    if (!hall) {
      this.rebuildHall(world, teamId);
      return;
    }
    this.hallNote = '';

    this.train(world, teamId);
    this.runOpening(world, teamId, hall);
    this.runCrew(world, teamId, hall);
    this.military.update(world, teamId, hall, elapsed);
    this.openExit(world, teamId);
    this.closeReopened(world);
    this.putIdleToWork(world, teamId, hall);

    this.sinceBalance += elapsed;
    if (this.sinceBalance >= AI.balanceEvery) {
      this.sinceBalance = 0;
      this.rebalance(world, teamId, hall);
    }
  }

  // ───────────────────────── population ─────────────────────────

  /**
   * The training order. Townspeople come first, with the soldiers slotted in at fixed points:
   *   2 townspeople, 2 sentries, up to 6 townspeople, 2 explorers (replaced while the map is not all explored),
   *   then once the opening houses and farms stand 2 more townspeople for the builder crew, then townspeople up to a third
   *   of the population and equal numbers of archers and swordsmen for the rest.
   */
  private train(world: World, teamId: TeamId): void {
    for (let i = 0; i < 10; i++) {
      const next = this.nextTrain(world, teamId);
      if (!next) return;
      const r = world.trainUnit(teamId, next.role);
      if (!r.ok) return;
      if (next.role === 'villager') this.villagersTrained++;
      if (next.why === 'sentry') this.military.pendingSentries++;
      if (next.why === 'explorer') this.military.pendingExplorers++;
    }
  }

  private queued(world: World, teamId: TeamId, role: UnitRole): number {
    return world.teamBuildings(teamId).reduce((n, b) => n + b.trainQueue.filter((q) => q.unit === role).length, 0);
  }

  private nextTrain(world: World, teamId: TeamId): { role: UnitRole; why: 'villager' | 'sentry' | 'explorer' | 'soldier' } | null {
    const m = this.military;
    const villager = { role: 'villager' as UnitRole, why: 'villager' as const };
    const t = this.villagersTrained;
    if (t >= 2 && m.sentries.size + m.pendingSentries < AI.sentries) return { role: 'spearman', why: 'sentry' };
    if (t < 6) return villager;
    if (m.mapExplored === false && m.explorers.size + m.pendingExplorers < AI.explorers) return { role: 'spearman', why: 'explorer' };
    if (!this.openingDone(world, teamId)) return null; // wait for the first houses and farms

    const towns = world.teamVillagers(teamId).length + this.queued(world, teamId, 'villager');
    const cap = Math.floor(POPULATION_HARD_CAP * AI.townspeopleShare);
    const crewShort = this.crewWanted(world, teamId) > this.crew.size;
    const hasArchery = world.teamBuildings(teamId, 'archery').some(isComplete);
    const hasArmory = world.teamBuildings(teamId, 'armory').some(isComplete);

    const archers = world.teamArchers(teamId).length + this.queued(world, teamId, 'archer');
    const swords = world.teamSwordsmen(teamId).length + this.queued(world, teamId, 'swordsman');
    // townspeople grow towards their cap alongside the army (about one for every soldier) so there is food and wood for it
    if (towns < cap && (crewShort || (!hasArchery && !hasArmory) || towns < cap / 2 || archers + swords >= towns - 6)) return villager;
    if (!hasArchery && !hasArmory) return null;
    if (this.savingForProject(world, teamId)) return null; // buildings come before more soldiers
    const archer = hasArchery && (!hasArmory || archers <= swords);
    return { role: archer ? 'archer' : 'swordsman', why: 'soldier' };
  }

  /** The first houses and farms are finished: only then is the builder crew trained. */
  private openingDone(world: World, teamId: TeamId): boolean {
    if (this.opened) return true; // stays done: later unfinished walls or farms do not send us back to the start
    if (this.recruited < AI.builders) return false;
    for (const q of this.builders.values()) if (q.length > 0) return false;
    this.opened = world.teamBuildings(teamId).every(isComplete);
    return this.opened;
  }


  // ───────────────────────── what it is doing (for the debug box) ─────────────────────────

  /** Plain-language lines on what the computer player is deciding right now. */
  explain(world: World, teamId: TeamId): string[] {
    const out: string[] = [];
    if (world.isDefeated(teamId)) return ['DEFEATED: no town hall and no townspeople left'];
    if (world.teamBuildings(teamId, 'townhall').length === 0) return [`Town hall lost: ${this.hallNote || 'looking for a place to rebuild it'}`];
    const res = world.getTeam(teamId).resources;
    const lack = (cost: Partial<Record<ResourceType, number>>): string => {
      const parts = Object.entries(cost).filter(([k, n]) => (res as any)[k] < (n ?? 0)).map(([k, n]) => `${k} ${Math.floor((res as any)[k])}/${n}`);
      return parts.join(', ');
    };

    // training
    const next = this.nextTrain(world, teamId);
    const used = world.populationUsed(teamId), cap = world.populationCap(teamId);
    if (next) {
      const need = lack(unitCost(next.role));
      const why = next.why === 'villager' ? 'townsperson' : next.why === 'soldier' ? next.role : `${next.role} (${next.why})`;
      out.push(used >= cap ? `Training: wants a ${why} but population is full (${used}/${cap}), needs a house` : need ? `Training: wants a ${why}, short of ${need}` : `Training: a ${why}`);
    } else if (!this.openingDone(world, teamId)) {
      out.push('Training: waiting for the opening houses and farms to be finished');
    } else if (!world.teamBuildings(teamId, 'archery').some(isComplete) && !world.teamBuildings(teamId, 'armory').some(isComplete)) {
      out.push('Training: waiting for the archery range or armory');
    } else {
      out.push('Training: saving wood and stone for the next building before more soldiers');
    }

    // building
    const project = this.openingDone(world, teamId) ? this.nextProject(world, teamId) : null;
    const hall = world.teamBuildings(teamId, 'townhall')[0];
    let projectText = 'no project (builder crew released)';
    if (project?.kind === 'ring' && hall) {
      const walls = this.wallsMissing(world, teamId, hall).length;
      projectText = this.gateMissing(world, teamId, hall) ? 'the gate' : `${walls} wall segment${walls === 1 ? '' : 's'} (walls and gaps)`;
    } else if (project && project.kind === 'building') {
      const n = world.teamBuildings(teamId, project.type).length;
      projectText = `a ${project.type} (have ${n})`;
      const need = lack(BUILDINGS[project.type].cost);
      if (need) projectText += `, short of ${need}`;
    } else if (!this.openingDone(world, teamId)) projectText = 'the opening houses and farms';
    out.push(`Building next: ${projectText}`);
    const crew = [...this.crew].map((id) => world.villagers.get(id)).filter((v): v is Villager => !!v);
    if (crew.length > 0) out.push(`Crew: ${crew.map((v) => (this.filler.has(v.id) ? 'gathering for the project' : v.state === 'idle' ? 'idle' : 'building')).join(', ')}`);
    const blocked = [...this.blockedUntil].filter(([, t]) => t > world.time).map(([k]) => k);
    if (blocked.length > 0) out.push(`No room for: ${blocked.join(', ')} (retrying)`);

    // soldiers
    const m = this.military;
    const army = m.army(world, teamId).length;
    out.push(`Soldiers: ${m.sentries.size} sentries, ${m.explorers.size} explorers${m.mapExplored ? ' (map explored)' : ''}, army ${army}`);
    out.push(m.party.size > 0 ? `Attack: wave ${m.wave}, party of ${m.party.size}` : `Attack: waiting for ${m.waveSize()} soldiers (have ${army})${m.mapExplored ? '' : ', enemy not found yet'}`);
    return out;
  }

  // ───────────────────────── the builder crew ─────────────────────────

  /** Crew size wanted right now: the full crew while there is a project to do, none after. */
  private crewWanted(world: World, teamId: TeamId): number {
    if (!this.openingDone(world, teamId)) return 0;
    return this.nextProject(world, teamId) ? AI.crew : 0;
  }

  /** Can the team pay for this and still have the price of a sentry or explorer, if it is waiting for one? Spearmen come first. */
  private canSpend(world: World, teamId: TeamId, cost: Partial<Record<ResourceType, number>>): boolean {
    const waiting = this.spearmanWaiting();
    return world.getTeam(teamId).resources.canAfford(this.withReserve(cost, waiting));
  }

  private withReserve(cost: Partial<Record<ResourceType, number>>, waiting: boolean): Partial<Record<ResourceType, number>> {
    const total: Partial<Record<ResourceType, number>> = { ...cost };
    if (waiting) for (const [k, n] of Object.entries(unitCost('spearman'))) total[k as ResourceType] = (total[k as ResourceType] ?? 0) + (n ?? 0);
    return total;
  }

  /** Is a sentry or explorer waiting to be trained (its price is held back from projects)? */
  private spearmanWaiting(): boolean {
    const m = this.military;
    return this.villagersTrained >= 2 && (m.sentries.size + m.pendingSentries < AI.sentries || (this.villagersTrained >= 6 && !m.mapExplored && m.explorers.size + m.pendingExplorers < AI.explorers));
  }

  /** True while the next project is not affordable, so soldiers do not eat the wood it needs. */
  private savingForProject(world: World, teamId: TeamId): boolean {
    const p = this.nextProject(world, teamId);
    if (!p) return false;
    const cost = p.kind === 'ring' ? { wood: 40 } : BUILDINGS[p.type].cost;
    return !this.canSpend(world, teamId, cost);
  }

  private plannedCap(world: World, teamId: TeamId): number {
    return world.teamBuildings(teamId).reduce((n, b) => n + BUILDINGS[b.type].population, 0);
  }

  /**
   * What the crew builds next, in order: archery range, armory, two watch towers, the wall ring and its gate, then houses
   * until the population limit is reachable with a new farm for every two houses.
   */
  /** Population is at the limit and no house is on the way (a site would already count in the planned limit). */
  private needsHouse(world: World, teamId: TeamId): boolean {
    return world.populationUsed(teamId) >= world.populationCap(teamId) && this.plannedCap(world, teamId) <= world.populationCap(teamId) && this.plannedCap(world, teamId) < POPULATION_HARD_CAP;
  }

  private nextProject(world: World, teamId: TeamId): Project | null {
    const count = (t: BuildingType) => world.teamBuildings(teamId, t).length;
    const houses = () => count('house');
    const open = (type: BuildingType) => world.time >= (this.blockedUntil.get(type) ?? -Infinity);
    // the population is at its limit: a house comes before everything else
    if (this.needsHouse(world, teamId) && open('house')) return { kind: 'building', type: 'house' };
    // farms run dry and disappear: putting them back comes next
    const wantFarms = 2 + Math.floor(Math.max(0, houses() - 2) / 2);
    if (count('farm') < wantFarms && open('farm')) return { kind: 'building', type: 'farm' };
    if (count('archery') < 1 && open('archery')) return { kind: 'building', type: 'archery' };
    if (count('armory') < 1 && open('armory')) return { kind: 'building', type: 'armory' };
    if (count('tower') < 2 && open('tower')) return { kind: 'building', type: 'tower' };
    const hall = world.teamBuildings(teamId, 'townhall')[0];
    if (hall && this.wallsMissing(world, teamId, hall).length + (this.gateMissing(world, teamId, hall) ? 1 : 0) + (this.exitGateMissing(world, teamId) ? 1 : 0) > 0 && open('wall')) return { kind: 'ring' };
    if (this.plannedCap(world, teamId) < POPULATION_HARD_CAP && open('house')) return { kind: 'building', type: 'house' };
    return null;
  }

  private runCrew(world: World, teamId: TeamId, hall: Building): void {
    for (const id of [...this.crew]) {
      const v = world.villagers.get(id);
      const farming = v && !this.filler.has(id) && v.targetKind === 'farm' && (v.state === 'gathering' || v.state === 'toResource' || v.state === 'returning');
      if (!v || farming) {
        this.crew.delete(id); // a builder that finished a farm stays on it as a farmer; a replacement is trained
        this.filler.delete(id);
      }
    }
    if (!this.openingDone(world, teamId)) return;

    // take on crew from the townspeople (new ones first, preferring idle or empty-handed ones)
    let deficit = this.crewWanted(world, teamId) - this.crew.size;
    if (deficit > 0) {
      const pool = world
        .teamVillagers(teamId)
        .filter((v) => !this.crew.has(v.id) && !this.builders.has(v.id) && v.carrying.amount === 0)
        .sort((a, b) => Number(b.state === 'idle') - Number(a.state === 'idle') || b.id - a.id);
      for (const v of pool) {
        if (deficit-- <= 0) break;
        this.crew.add(v.id);
        v.state === 'idle' || this.filler.add(v.id);
      }
    }

    if (this.needsHouse(world, teamId) && this.crew.size > 0 && world.getTeam(teamId).resources.canAfford(BUILDINGS.house.cost)) {
      // drop what a builder is doing (unfinished sites are picked up again later) and put a house up now
      const pick = [...this.crew].map((id) => world.villagers.get(id)).filter((v): v is Villager => !!v).sort((a, b) => Number(b.state === 'idle') - Number(a.state === 'idle') || Number(this.filler.has(b.id)) - Number(this.filler.has(a.id)))[0];
      if (pick && this.startProject(world, teamId, hall, pick, { kind: 'building', type: 'house' })) this.filler.delete(pick.id);
    }
    crew: for (const id of this.crew) {
      const v = world.villagers.get(id)!;
      if (v.state !== 'idle' && !this.filler.has(id)) continue;
      // first finish anything that was placed but left unbuilt (walls out of reach of the chain, a farm site ...)
      const unfinished = world
        .teamBuildings(teamId)
        .filter((b) => !isComplete(b))
        .sort((a, b) => Math.hypot(a.x - v.x, a.y - v.y) - Math.hypot(b.x - v.x, b.y - v.y));
      for (const b of unfinished.slice(0, 3)) {
        if (world.commandContinueBuild(teamId, [v.id], b.id).ok) {
          this.filler.delete(id);
          continue crew;
        }
      }
      const project = this.nextProject(world, teamId);
      if (!project) {
        this.crew.delete(id);
        this.filler.delete(id);
        continue;
      }
      if (this.startProject(world, teamId, hall, v, project)) {
        this.filler.delete(id);
      } else if (v.state === 'idle' && !this.filler.has(id)) {
        if (this.freeIfTrapped(world, teamId, hall, v)) continue;
        const cost = project.kind === 'ring' ? { wood: 40 } : BUILDINGS[project.type].cost;
        const short = world.getTeam(teamId).resources.firstShortfall(this.withReserve(cost, this.spearmanWaiting()));
        if (short && this.sendToWork(world, teamId, hall, v, [short], short)) this.filler.add(id);
      }
    }
  }

  /** A builder that has walled itself into a pocket (no way to the town hall) breaks out through a wall piece next to it. */
  /** Walls pulled down to let one person out go back up once they have passed (or after a while). */
  private closeReopened(world: World): void {
    for (let i = this.reopen.length - 1; i >= 0; i--) {
      const r = this.reopen[i];
      if (world.buildingAtTile(r.x, r.y)) { // still being pulled down
        if (world.time - r.at > 120) this.reopen.splice(i, 1);
        continue;
      }
      const v = world.villagers.get(r.id);
      const gone = !v || Math.hypot(v.x - (r.x + 0.5), v.y - (r.y + 0.5)) > 3;
      if (gone || world.time - r.at > 45) {
        this.leaveOpen.delete(`${r.x},${r.y}`);
        this.reopen.splice(i, 1);
      }
    }
  }

  /** The soldiers are walled in by our own wall: a townsperson pulls down the piece they need pulled down, and it stays open. */
  private openExit(world: World, teamId: TeamId): void {
    const b = this.military.walledIn;
    if (!b) return;
    this.military.walledIn = null;
    if (!world.buildings.has(b.id)) return;
    if (this.exitGates.some((g) => !world.buildingAtTile(g.x, g.y) || !isComplete(world.buildingAtTile(g.x, g.y)!))) return; // one gate at a time: wait for the last one
    if (world.time - this.lastExitAt < 60) return;
    const v = world.teamVillagers(teamId).find((x) => x.state === 'idle') ?? world.teamVillagers(teamId)[0];
    if (v && this.openWall(world, teamId, v, b)) this.lastExitAt = world.time;
  }

  /**
   * Pulls down a piece of our own wall (and the piece beside it along the wall) to let people out, and plans a gate in the
   * two-tile gap rather than leaving it open to anyone.
   */
  private openWall(world: World, teamId: TeamId, v: Villager, b: Building): boolean {
    const gap = gateGap(world, teamId, b); // a straight run of wall, so the gate lies in line with it
    if (!gap) return false;
    if (!world.commandDemolish(teamId, [v.id], [b.id, gap.mate.id]).ok) return false;
    for (const t of [b, gap.mate]) this.leaveOpen.add(`${t.x},${t.y}`);
    this.exitGates.push({ x: gap.origin.x, y: gap.origin.y, rotated: gap.axis === 'y' });
    return true;
  }

  /** A planned exit gate whose gap is clear and which still needs building. */
  private exitGateMissing(world: World, teamId: TeamId): { x: number; y: number; rotated: boolean } | null {
    for (const g of this.exitGates) {
      if (!world.buildingAtTile(g.x, g.y) && this.placeable(world, teamId, 'gate', g.x, g.y, g.rotated)) return g;
    }
    return null;
  }

  private freeIfTrapped(world: World, teamId: TeamId, hall: Building, v: Villager): boolean {
    if (world.time - (this.trapChecked.get(v.id) ?? -Infinity) < 5) return false;
    this.trapChecked.set(v.id, world.time);
    const c = rectCenter(hall);
    let home: Vec2 | null = null;
    for (let r = 2; r <= 5 && !home; r++) {
      for (let dy = -r; dy <= r && !home; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r && world.isWalkable(Math.floor(c.x) + dx, Math.floor(c.y) + dy)) { home = { x: Math.floor(c.x) + dx, y: Math.floor(c.y) + dy }; break; }
    }
    const here = { x: Math.floor(v.x), y: Math.floor(v.y) };
    if (!home || world.findPathToTile(here, home)) return false;
    for (let r = 1; r <= 2; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const b = world.buildingAtTile(here.x + dx, here.y + dy);
          if (!b || b.teamId !== teamId || b.type !== 'wall') continue;
          if (world.commandDemolish(teamId, [v.id], [b.id]).ok) {
            this.leaveOpen.add(`${b.x},${b.y}`); // only until the person is through; then the wall goes back
            this.reopen.push({ x: b.x, y: b.y, id: v.id, at: world.time });
            return true;
          }
        }
      }
    }
    return false;
  }

  private startProject(world: World, teamId: TeamId, hall: Building, v: Villager, p: Project): boolean {
    if (p.kind === 'ring') return this.buildRing(world, teamId, hall, v);
    const cost = BUILDINGS[p.type].cost;
    if (!this.canSpend(world, teamId, cost)) return false;
    const spot = p.type === 'tower' ? this.towerSite(world, teamId, hall) : this.findSite(world, hall, p.type);
    if (!spot) {
      this.blockedUntil.set(p.type, world.time + AI.retryAfter); // no room: carry on with the rest and try again later
      return false;
    }
    return world.commandBuild(teamId, v.id, p.type, spot.x, spot.y).ok;
  }

  // ───────────────────────── walls and the gate ─────────────────────────

  private placeable(world: World, teamId: TeamId, type: BuildingType, x: number, y: number, rotated = false): boolean {
    const r = world.canPlaceBuilding(teamId, type, x, y, rotated);
    return r.ok || r.reason.startsWith('Not enough');
  }

  /** The ring of wall round the base with a two-tile gate that has a way out. Worked out once per town hall. */
  private ringFor(world: World, hall: Building): Ring {
    if (this.ring && this.ringHall === hall.id) return this.ring;
    this.ringHall = hall.id;
    this.ring = planRing(world, hall, AI.wallHalf);
    return this.ring;
  }

  private ringTiles(world: World, ring: Ring): Vec2[] {
    return ringWallTiles(world, ring);
  }

  private gateMissing(world: World, teamId: TeamId, hall: Building): boolean {
    const ring = this.ringFor(world, hall);
    return !world.buildingAtTile(ring.gate.x, ring.gate.y) && this.placeable(world, teamId, 'gate', ring.gate.x, ring.gate.y, ring.rotated);
  }

  /** Wall tiles that are still to be built (tiles that can never take a wall - water, trees, rock - are left out). */
  private wallsMissing(world: World, teamId: TeamId, hall: Building): Vec2[] {
    const ring = this.ringFor(world, hall);
    return this.ringTiles(world, ring).filter((t) => !this.leaveOpen.has(`${t.x},${t.y}`) && !world.buildingAtTile(t.x, t.y) && this.placeable(world, teamId, 'wall', t.x, t.y));
  }

  private buildRing(world: World, teamId: TeamId, hall: Building, v: Villager): boolean {
    const ring = this.ringFor(world, hall);
    const exit = this.exitGateMissing(world, teamId);
    if (exit) {
      if (!this.canSpend(world, teamId, BUILDINGS.gate.cost)) return false;
      return world.commandBuild(teamId, v.id, 'gate', exit.x, exit.y, exit.rotated).ok;
    }
    if (this.gateMissing(world, teamId, hall)) {
      if (!this.canSpend(world, teamId, BUILDINGS.gate.cost)) return false;
      return world.commandBuild(teamId, v.id, 'gate', ring.gate.x, ring.gate.y, ring.rotated).ok;
    }
    if (!this.canSpend(world, teamId, { wood: 2 * BUILDINGS.wall.cost.wood! })) return false;
    const missing = this.wallsMissing(world, teamId, hall);
    // go round the ring from the missing tile nearest the builder, so one builder can work along it
    const ordered: Vec2[] = [];
    let at: Vec2 = { x: v.x, y: v.y };
    while (missing.length > 0) {
      let k = 0;
      for (let i = 1; i < missing.length; i++) if (Math.hypot(missing[i].x - at.x, missing[i].y - at.y) < Math.hypot(missing[k].x - at.x, missing[k].y - at.y)) k = i;
      at = missing.splice(k, 1)[0];
      ordered.push(at);
    }
    return world.commandBuildLine(teamId, v.id, 'wall', ordered).placed.length > 0;
  }

  /** A tower just inside the gate, one each side of it. */
  private towerSite(world: World, teamId: TeamId, hall: Building): Vec2 | null {
    const ring = this.ringFor(world, hall);
    const index = world.teamBuildings(teamId, 'tower').length;
    const inward = ring.side === 'N' ? { x: 0, y: 1 } : ring.side === 'S' ? { x: 0, y: -1 } : ring.side === 'E' ? { x: -1, y: 0 } : { x: 1, y: 0 };
    const along = { x: Math.abs(inward.y), y: Math.abs(inward.x) };
    const sign = index % 2 === 0 ? -1 : 1;
    const goal = { x: ring.gate.x + inward.x * 3 + along.x * 4 * sign, y: ring.gate.y + inward.y * 3 + along.y * 4 * sign };
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let y = goal.y - 4; y <= goal.y + 4; y++) {
      for (let x = goal.x - 4; x <= goal.x + 4; x++) {
        const d = Math.hypot(x - goal.x, y - goal.y);
        if (d >= bestD || !world.canPlaceBuilding(teamId, 'tower', x, y).ok) continue;
        const padded = { x: x - 1, y: y - 1, w: 3, h: 3 };
        if ([...world.buildings.values()].some((b) => rectsOverlap(padded, b))) continue;
        best = { x, y };
        bestD = d;
      }
    }
    return best;
  }

  // ───────────────────────── opening build order ─────────────────────────

  private runOpening(world: World, teamId: TeamId, hall: Building): void {
    for (const id of [...this.builders.keys()]) if (!world.villagers.has(id)) this.builders.delete(id);

    while (this.recruited < AI.builders && this.builders.size < AI.builders) {
      const free = world.teamVillagers(teamId).filter((v) => !this.builders.has(v.id)).sort((a, b) => a.id - b.id)[0];
      if (!free) break;
      this.builders.set(free.id, [...AI.buildOrder]);
      this.recruited++;
    }

    for (const [id, queue] of this.builders) {
      const v = world.villagers.get(id)!;
      if (v.state !== 'idle') continue; // walking, building, or already farming
      if (queue.length === 0) {
        this.builders.delete(id); // done: an ordinary worker from now on
        continue;
      }
      const type = queue[0];
      if (!world.getTeam(teamId).resources.canAfford(BUILDINGS[type].cost)) continue; // wait for the wood
      if (world.time - (this.openingTried.get(id) ?? -Infinity) < 5) continue; // it did not work a moment ago: wait before searching again
      const spot = this.findSite(world, hall, type);
      if (spot && world.commandBuild(teamId, id, type, spot.x, spot.y).ok) queue.shift();
      else this.openingTried.set(id, world.time);
    }
  }

  /** Where each kind of building is grouped: houses in one area near the hall, farms in another. */
  private readonly areas = new Map<BuildingType, Vec2>();

  /**
   * A free spot for the building: next to the others of its kind (or, for the first one, in that kind's own area),
   * leaving a gap round it so nothing gets walled in and the ground round the town hall stays open.
   */
  private findSite(world: World, hall: Building, type: BuildingType): Vec2 | null {
    const spec = BUILDINGS[type];
    const same = world.teamBuildings(hall.teamId, type);
    const goal = same.length > 0 ? centroid(same) : this.areaFor(world, hall, type);
    const reach = 14;
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let y = hall.y - reach; y <= hall.y + hall.h + reach; y++) {
      for (let x = hall.x - reach; x <= hall.x + hall.w + reach; x++) {
        const rect = { x, y, w: spec.w, h: spec.h };
        const padded = { x: x - 1, y: y - 1, w: spec.w + 2, h: spec.h + 2 };
        const clear = { x: x - 2, y: y - 2, w: spec.w + 4, h: spec.h + 4 };
        if (this.ring && (Math.abs(x - this.ring.cx) > this.ring.half - 3 || Math.abs(y - this.ring.cy) > this.ring.half - 3)) continue; // stay inside the walls
        if (rectsOverlap(clear, hall)) continue; // keep the area round the hall open (new villagers appear there)
        const c = rectCenter(rect);
        const d = Math.hypot(c.x - goal.x, c.y - goal.y);
        if (d >= bestD) continue;
        if ([...world.buildings.values()].some((b) => rectsOverlap(padded, b))) continue;
        if (!world.canPlaceBuilding(hall.teamId, type, x, y).ok) continue;
        best = { x, y };
        bestD = d;
      }
    }
    return best;
  }

  /**
   * The area for a kind of building, picked once: the roomiest of eight directions round the hall; farms take the
   * roomiest direction well away from where the houses went.
   */
  private areaFor(world: World, hall: Building, type: BuildingType): Vec2 {
    const known = this.areas.get(type);
    if (known) return known;
    const hc = rectCenter(hall);
    const dist = 7;
    const dirs = Array.from({ length: 8 }, (_, i) => ({ i, x: Math.round(Math.cos((i * Math.PI) / 4) * 100) / 100, y: Math.round(Math.sin((i * Math.PI) / 4) * 100) / 100 }));
    const houseDir = this.areas.get('house') ? dirs.find((d) => Math.hypot(hc.x + d.x * dist - this.areas.get('house')!.x, hc.y + d.y * dist - this.areas.get('house')!.y) < 0.5)?.i : undefined;
    let best = dirs[0];
    let bestRoom = -1;
    for (const d of dirs) {
      if (type !== 'house' && houseDir !== undefined) {
        const apart = Math.min((d.i - houseDir + 8) % 8, (houseDir - d.i + 8) % 8);
        if (apart < 3) continue; // at least 135 degrees round from the houses
      }
      const ax = hc.x + d.x * dist;
      const ay = hc.y + d.y * dist;
      let room = 0;
      for (let y = Math.floor(ay) - 3; y <= Math.floor(ay) + 3; y++) {
        for (let x = Math.floor(ax) - 3; x <= Math.floor(ax) + 3; x++) if (world.canPlaceBuilding(hall.teamId, 'house', x, y).ok) room++;
      }
      if (room > bestRoom) {
        bestRoom = room;
        best = d;
      }
    }
    const area = { x: hc.x + best.x * dist, y: hc.y + best.y * dist };
    this.areas.set(type, area);
    return area;
  }

  // ───────────────────────── gathering ─────────────────────────

  private putIdleToWork(world: World, teamId: TeamId, hall: Building): void {
    for (const v of world.teamVillagers(teamId)) {
      if (v.state !== 'idle' || this.builders.has(v.id) || this.crew.has(v.id)) continue;
      if (!this.sendToWork(world, teamId, hall, v, this.rankedNeeds(world, teamId))) this.scout(world, teamId, hall, v);
    }
  }

  /**
   * Needs, most under-staffed first. Every need gets an equal share of the villagers (the first few spare ones go
   * to wood, then food, stone, gold); ties go to whichever resource is lowest compared with its target.
   */
  private rankedNeeds(world: World, teamId: TeamId): Need[] {
    const stock = world.getTeam(teamId).resources;
    const on = this.workersPerNeed(world, teamId);
    const ideal = this.idealShares(world.teamVillagers(teamId).length - this.crew.size);
    const gap = (n: Need) => ideal[n] - on[n];
    // a need nobody is working on yet comes first among equals, so every resource gets covered early
    const urgency = (n: Need) => gap(n) + (on[n] === 0 ? 0.5 : 0);
    return [...NEEDS].sort((a, b) => urgency(b) - urgency(a) || stock[a] / AI.target[a] - stock[b] / AI.target[b]);
  }

  /** How many of `total` villagers each need should have: an even split, spare ones to wood, food, stone, gold. */
  private idealShares(total: number): Record<Need, number> {
    const base = Math.floor(total / NEEDS.length);
    const extra = total % NEEDS.length;
    const out = {} as Record<Need, number>;
    NEEDS.forEach((n, i) => (out[n] = base + (i < extra ? 1 : 0)));
    return out;
  }

  private needOf(kind: GatherKind | null): Need | null {
    if (kind === null) return null;
    if (kind === 'farm') return 'food';
    return NEEDS.find((n) => NODE_KINDS[n].includes(kind)) ?? null;
  }

  private workersPerNeed(world: World, teamId: TeamId): Record<Need, number> {
    const on: Record<Need, number> = { wood: 0, stone: 0, gold: 0, food: 0 };
    for (const v of world.teamVillagers(teamId)) {
      if (this.crew.has(v.id)) continue; // building, not gathering
      if (this.builders.has(v.id)) {
        on.food++; // the opening builders end up farming
        continue;
      }
      if (v.state !== 'toResource' && v.state !== 'gathering' && v.state !== 'returning') continue;
      const n = this.needOf(v.targetKind);
      if (n) on[n]++;
    }
    return on;
  }

  /** The enemy town halls and towers we know of: ground near them is their base. */
  private enemyStrongpoints(world: World, teamId: TeamId): Building[] {
    return [...world.buildings.values()].filter((b) => b.teamId !== teamId && (b.type === 'townhall' || b.type === 'tower') && world.canSeeBuilding(teamId, b));
  }

  /**
   * Resource nodes for a need, nearest the town hall first. Nodes inside an enemy base come last, and only when there is
   * nothing of that kind anywhere else (our people would only be killed there).
   */
  private nodesFor(world: World, hall: Building, need: Need, localOnly: boolean): { id: number; d: number }[] {
    const out: { id: number; d: number }[] = [];
    const risky: { id: number; d: number }[] = [];
    const bases = this.enemyStrongpoints(world, hall.teamId);
    let elsewhere = false; // is there some of this kind outside enemy bases, near or far
    for (const r of world.resources.values()) {
      if (r.amount <= 0 || !NODE_KINDS[need].includes(r.kind) || !world.isExplored(hall.teamId, r.x, r.y)) continue; // only what it has seen
      const d = distToRect(r.x, r.y, hall);
      const inside = bases.some((b) => distToRect(r.x, r.y, b) <= AI.enemyBaseRadius);
      if (!inside) elsewhere = true;
      if (localOnly && d > AI.localRadius) continue;
      (inside ? risky : out).push({ id: r.id, d });
    }
    if (need === 'food') {
      for (const f of world.teamBuildings(hall.teamId, 'farm')) {
        if (!f.farm || f.farm.amount <= 0 || f.farm.gatherers.size >= f.farm.maxGatherers) continue;
        const d = distToRect(f.x, f.y, hall);
        if (!localOnly || d <= AI.localRadius) out.push({ id: f.id, d });
      }
    }
    const byNearest = (a: { id: number; d: number }, b: { id: number; d: number }): number => a.d - b.d || a.id - b.id;
    out.sort(byNearest);
    if (!elsewhere) out.push(...risky.sort(byNearest));
    return out;
  }

  /**
   * Most urgent need that still has something close to home; only when none does, the most urgent need with
   * anything left anywhere (nearest first). False if there is nothing to harvest at all.
   */
  private sendToWork(world: World, teamId: TeamId, hall: Building, v: Villager, needs: Need[], only?: Need): boolean {
    const key = `${v.id}:${only ?? '*'}`;
    if (world.time - (this.workTried.get(key) ?? -Infinity) < 5) return false; // nothing worked a moment ago: do not search the whole map again at once
    const order = only ? [only] : needs;
    const reach = reachableFrom(world, Math.floor(v.x), Math.floor(v.y)); // only nodes this person can really get to
    const w = world.map.width;
    const touchable = (id: number): boolean => {
      const r = world.resources.get(id);
      const b = r ? { x: Math.floor(r.x), y: Math.floor(r.y), w: 1, h: 1 } : world.buildings.get(id);
      if (!b) return false;
      for (let y = b.y - 1; y <= b.y + b.h; y++) {
        for (let x = b.x - 1; x <= b.x + b.w; x++) {
          if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) continue;
          if (world.map.inBounds(x, y) && reach[y * w + x] === 1) return true;
        }
      }
      return false;
    };
    // Resource by resource in order of need: close to the hall first, then further out, before settling for the next one.
    for (const need of order) {
      for (const localOnly of [true, false]) {
        let tries = 0;
        for (const node of this.nodesFor(world, hall, need, localOnly)) {
          if (!touchable(node.id)) continue;
          if (world.commandGather(teamId, [v.id], node.id).ok) return true;
          if (++tries >= 3) break;
        }
      }
    }
    this.workTried.set(key, world.time);
    return false;
  }


  /** Under the fog an idle villager with nothing known to harvest explores: it walks to the nearest unexplored ground to the town hall that no other scout is heading for. */
  private scout(world: World, teamId: TeamId, hall: Building, v: Villager): void {
    const vis = world.vision(teamId);
    if (!vis) return;
    const hc = rectCenter(hall);
    for (const id of [...this.scouts.keys()]) if (world.villagers.get(id)?.state !== 'moving') this.scouts.delete(id);
    const goals = [...this.scouts.values()];
    if (world.time - (this.scoutTried.get(v.id) ?? -Infinity) < 5) return; // nowhere to go a moment ago: do not search again at once
    this.scoutTried.set(v.id, world.time);
    const reach = reachableFrom(world, Math.floor(v.x), Math.floor(v.y)); // only ground it can really walk to
    const cand: { x: number; y: number; d: number }[] = [];
    for (let y = 0; y < vis.height; y += 2) {
      for (let x = 0; x < vis.width; x += 2) {
        if (vis.isExplored(x, y) || !reach[y * vis.width + x]) continue;
        if (goals.some((g) => Math.hypot(g.x - x, g.y - y) < 8)) continue;
        cand.push({ x, y, d: Math.hypot(x - hc.x, y - hc.y) });
      }
    }
    cand.sort((a, b) => a.d - b.d);
    for (const c of cand.slice(0, 3)) {
      if (world.commandMove(teamId, [v.id], { x: c.x, y: c.y }).ok) {
        this.scouts.set(v.id, c);
        return;
      }
    }
  }

  // ───────────────────────── keeping stocks healthy ─────────────────────────

  private rebalance(world: World, teamId: TeamId, hall: Building): void {
    const stock = world.getTeam(teamId).resources;
    const low = NEEDS.filter((n) => stock[n] < AI.low[n]).sort((a, b) => stock[a] / AI.low[a] - stock[b] / AI.low[b])[0];
    if (!low) return;

    const on = this.workersPerNeed(world, teamId);
    const ideal = this.idealShares(world.teamVillagers(teamId).length - this.crew.size);
    if (on[low] > ideal[low]) return; // a low stock gets help, but never more than its fair share of the villagers plus one
    const donors = world
      .teamVillagers(teamId)
      .filter((v) => {
        if (this.builders.has(v.id) || this.crew.has(v.id) || v.targetKind === null || v.targetKind === 'farm') return false;
        if (v.state !== 'toResource' && v.state !== 'gathering' && v.state !== 'returning') return false;
        const n = this.needOf(v.targetKind);
        if (!n || n === low) return false;
        const surplus = on[n] > ideal[n];
        if (!surplus && (stock[n] < AI.low[n] * 2 || on[n] < 2)) return false; // only take from a resource that is doing fine
        return world.time - (this.moved.get(v.id) ?? -Infinity) >= AI.moveCooldown;
      })
      // someone empty-handed loses nothing, then the one with the most plentiful stock
      .sort((a, b) => a.carrying.amount - b.carrying.amount || stock[this.needOf(b.targetKind)!] - stock[this.needOf(a.targetKind)!]);

    for (const v of donors) {
      if (this.sendToWork(world, teamId, hall, v, [low], low)) {
        this.moved.set(v.id, world.time);
        return;
      }
    }
  }
}
