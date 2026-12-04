import { ENEMY_CLEARANCE, SOLDIERS, VILLAGER, isDefence, isSoldier, type UnitRole } from './config';
import { isComplete, type Building, type Gatherable, type Villager } from './entities';
import { distToRect, isAdjacentToRect, rectCenter, tileOf } from './geometry';
import type { EntityId, TeamId, Vec2 } from './types';
import type { World } from './World';
import { updateSoldier } from './combat';

/** Villager behaviour: a small state machine driven by World.update. */

export function createVillager(id: EntityId, teamId: TeamId, x: number, y: number, role: UnitRole = 'villager'): Villager {
  const maxHp = isSoldier(role) ? SOLDIERS[role].maxHp : VILLAGER.maxHp;
  return {
    id,
    teamId,
    role,
    hp: maxHp,
    maxHp,
    x,
    y,
    state: 'idle',
    path: [],
    carrying: { type: null, amount: 0, source: null },
    targetId: null,
    targetKind: null,
    buildId: null,
    demolishQueue: [],
    gatherProgress: 0,
    moveGoal: null,
    lastTarget: null,
    mode: 'guard',
    fight: null,
    post: { x, y },
    attackTimer: 0,
    hitDone: false,
    facing: null,
    repath: 0,
    pathWait: 0,
    ignoreId: null,
    after: null,
    ignoreUntil: 0,
  };
}

export function releaseTarget(world: World, v: Villager): void {
  v.buildId = null;
  v.demolishQueue = [];
  world.getGatherable(v.targetId)?.gatherers.delete(v.id);
  v.targetId = null;
  v.targetKind = null;
}

/** No task: stand still and wait for the player to assign one. */
export function setIdle(world: World, v: Villager): void {
  releaseTarget(world, v);
  v.state = 'idle';
  v.path = [];
  v.moveGoal = null;
  v.gatherProgress = 0;
  v.lastTarget = null;
}

function hasFreeSlot(g: Gatherable, v: Villager): boolean {
  return g.maxGatherers === 0 || g.gatherers.has(v.id) || g.gatherers.size < g.maxGatherers;
}

/**
 * Send a villager to harvest `target`. If it is full or unreachable (e.g. a tree buried in a forest),
 * falls back to the nearest reachable node of the same kind. Returns false if nothing works.
 */
export function assignGather(world: World, v: Villager, target: Gatherable): boolean {
  releaseTarget(world, v);
  const candidates = [target, ...world.gatherableCandidates(target.kind, rectCenter(target), VILLAGER.retargetRadius, 8, v.teamId)]
    .filter((g, i, all) => all.findIndex((o) => o.id === g.id) === i && g.amount > 0)
    .slice(0, 8);

  for (const g of candidates) {
    if (!hasFreeSlot(g, v)) continue;
    const path = world.findPathToGather(tileOf(v), g);
    if (!path) continue;

    if (v.carrying.type && v.carrying.type !== g.type) v.carrying = { type: null, amount: 0, source: null };
    g.gatherers.add(v.id);
    v.targetId = g.id;
    v.targetKind = g.kind;
    v.lastTarget = rectCenter(g);
    v.gatherProgress = 0;
    v.moveGoal = null;
    v.path = path;
    v.state = 'toResource';
    return true;
  }
  setIdle(world, v);
  return false;
}

/** Send a villager to (help) construct a site. False if it can't reach it. */
export function assignBuild(world: World, v: Villager, b: Building): boolean {
  if (isComplete(b)) return false;
  const here = tileOf(v);
  const path = isAdjacentToRect(here.x, here.y, b) ? [] : world.findPathToRect(here, b);
  if (!path) return false;
  releaseTarget(world, v);
  v.buildId = b.id;
  v.moveGoal = null;
  v.path = path;
  v.state = path.length === 0 ? 'building' : 'toBuild';
  return true;
}

/**
 * Send a villager to pull a building down; `then` are the ones to do after it. False if it can't reach this one
 * (the others in `then` are not tried).
 */
export function assignDemolish(world: World, v: Villager, b: Building, then: EntityId[] = []): boolean {
  const here = tileOf(v);
  const path = isAdjacentToRect(here.x, here.y, b) ? [] : world.findPathToRect(here, b);
  if (!path) return false;
  releaseTarget(world, v);
  v.buildId = b.id;
  v.demolishQueue = then;
  v.moveGoal = null;
  v.path = path;
  v.state = path.length === 0 ? 'demolishing' : 'toDemolish';
  return true;
}

/** A building came down: carry on with the next one on the list that still stands and can be reached, otherwise stand idle. */
export function nextDemolition(world: World, v: Villager, queue: EntityId[]): void {
  for (let i = 0; i < queue.length; i++) {
    const b = world.buildings.get(queue[i]);
    if (b && b.teamId === v.teamId && assignDemolish(world, v, b, queue.slice(i + 1))) return;
  }
  setIdle(world, v);
}

function startMove(world: World, v: Villager, tile: Vec2): boolean {
  const path = world.findPathToTile(tileOf(v), tile);
  if (!path) return false;
  releaseTarget(world, v);
  v.state = 'moving';
  v.moveGoal = tile;
  v.path = path;
  return true;
}

export const command = { move: startMove };

/** Head to the nearest drop-off. `state` is 'returning' (will resume gathering) or 'fleeing'. */
function startDropoffTrip(world: World, v: Villager, state: 'returning' | 'fleeing'): boolean {
  const hall = world.nearestDropoff(v.teamId, v);
  const path = hall ? world.findPathToRect(tileOf(v), hall) : null;
  if (!path) return false;
  v.state = state;
  v.path = path;
  return true;
}

/** Villager was attacked: drop the task and run home. */
export function retreat(world: World, v: Villager): void {
  releaseTarget(world, v);
  if (!startDropoffTrip(world, v, 'fleeing')) setIdle(world, v);
}

export type Travel = 'moving' | 'arrived' | 'blocked';

/**
 * A person never walks into someone of another team. Heading for (hx, hy) (a unit vector), if that would bring `v` closer
 * than ENEMY_CLEARANCE to an enemy, the person walks along the enemy's edge instead: the part of the heading that points
 * at the enemy is dropped (so it keeps making progress while it slides), and a head-on approach goes to one side that is
 * remembered until the enemy is passed, so two people meeting each take their own right and nobody jitters.
 * Returns the direction to walk in, or null to wait (boxed in by a wall).
 */
function aroundEnemies(world: World, v: Villager, hx: number, hy: number, step: number): { x: number; y: number } | null {
  let near: Villager | null = null;
  let nearD = ENEMY_CLEARANCE + 0.3;
  for (const o of world.villagers.values()) {
    if (o.teamId === v.teamId) continue;
    const d = Math.hypot(v.x - o.x, v.y - o.y);
    if (d < nearD) { near = o; nearD = d; }
  }
  if (!near) {
    v.avoid = null;
    v.avoidTime = 0;
    return { x: hx, y: hy };
  }
  const nx = (v.x - near.x) / (nearD || 1), ny = (v.y - near.y) / (nearD || 1); // away from the enemy
  const inward = hx * nx + hy * ny;
  if (inward >= 0) return { x: hx, y: hy }; // moving away from it
  const ahead = Math.hypot(v.x + hx * step - near.x, v.y + hy * step - near.y);
  if (ahead >= ENEMY_CLEARANCE && nearD >= ENEMY_CLEARANCE) return { x: hx, y: hy }; // the step is still clear of it: carry straight on
  const tx = -ny, ty = nx; // along the edge
  if (!v.avoid || v.avoid.id !== near.id) {
    const along = tx * hx + ty * hy;
    v.avoid = { id: near.id, side: Math.abs(along) > 0.05 ? (along > 0 ? 1 : -1) : 1 };
  }
  const tryDir = (side: 1 | -1): { x: number; y: number } | null => {
    let dx = hx - inward * nx, dy = hy - inward * ny; // the heading with the inward part removed
    let len = Math.hypot(dx, dy);
    if (len < 0.35 || dx * tx * side + dy * ty * side < 0) { dx = tx * side; dy = ty * side; len = 1; } // head-on: straight along the edge
    dx /= len; dy /= len;
    // if we are already tight against it, ease outwards a little as well
    if (nearD < ENEMY_CLEARANCE - 0.05) { dx += nx * 0.5; dy += ny * 0.5; const l = Math.hypot(dx, dy); dx /= l; dy /= l; }
    const px = v.x + dx * step, py = v.y + dy * step;
    if (!world.isPassable(Math.floor(px), Math.floor(py))) return null;
    for (const o of world.villagers.values()) { // and not into any other enemy either
      if (o.teamId === v.teamId) continue;
      const dn = Math.hypot(px - o.x, py - o.y);
      if (dn < ENEMY_CLEARANCE - 0.15 && dn < Math.hypot(v.x - o.x, v.y - o.y)) return null;
    }
    return { x: dx, y: dy };
  };
  const side = v.avoid.side;
  const go = tryDir(side) ?? tryDir(-side as 1 | -1);
  if (go && v.avoid && !tryDir(side)) v.avoid.side = -side as 1 | -1; // the remembered side is walled off: switch
  return go;
}

export function stepPath(world: World, v: Villager, dt: number): Travel {
  let budget = (isSoldier(v.role) ? SOLDIERS[v.role].speed : VILLAGER.speed) * dt;
  while (v.path.length > 0) {
    const wp = v.path[0];
    if (!world.isPassable(wp.x, wp.y)) return 'blocked';
    const tx = wp.x + 0.5;
    const ty = wp.y + 0.5;
    const dx = tx - v.x;
    const dy = ty - v.y;
    const dist = Math.hypot(dx, dy);
    if (v.path.length === 1 && dist < 1.0) {
      // an enemy standing on the last spot: stop beside it rather than circling for ever
      for (const o of world.villagers.values()) {
        if (o.teamId !== v.teamId && Math.hypot(o.x - tx, o.y - ty) < ENEMY_CLEARANCE) { v.path.shift(); return 'arrived'; }
      }
    }
    if (dist < 1e-9) {
      v.path.shift();
      continue;
    }
    const step = Math.min(dist, budget);
    const dir = aroundEnemies(world, v, dx / dist, dy / dist, step);
    if (!dir) return 'moving'; // boxed in: wait for the way to clear
    const turned = Math.abs(dir.x - dx / dist) > 1e-9 || Math.abs(dir.y - dy / dist) > 1e-9;
    if (turned) {
      v.avoidTime = (v.avoidTime ?? 0) + dt;
      if (v.avoidTime > 1.0 && v.path.length > 0) {
        // still stuck behind enemies (a line of them, say): plan a whole new route that treats where they stand as blocked
        v.avoidTime = -1.5;
        const goal = v.path[v.path.length - 1];
        const here = { x: Math.floor(v.x), y: Math.floor(v.y) };
        const route = world.findPathAroundEnemies(v.teamId, here, goal);
        if (route && route.length > 0) v.path = route;
      }
      v.x += dir.x * step; // sliding round an enemy: no waypoint reached this tick
      v.y += dir.y * step;
      return 'moving';
    }
    if (dist <= budget) {
      v.x = tx;
      v.y = ty;
      budget -= dist;
      v.path.shift();
    } else {
      v.x += (dx / dist) * budget;
      v.y += (dy / dist) * budget;
      return 'moving';
    }
  }
  return 'arrived';
}

function deposit(world: World, v: Villager): void {
  if (v.carrying.type && v.carrying.amount > 0) {
    const team = world.getTeam(v.teamId);
    team.resources.add(v.carrying.type, v.carrying.amount);
    team.gathered.add(v.carrying.type, v.carrying.amount);
  }
  v.carrying = { type: null, amount: 0, source: null };
}

export function updateVillager(world: World, v: Villager, dt: number): void {
  if (isSoldier(v.role) && v.state !== 'moving') return updateSoldier(world, v, dt);
  switch (v.state) {
    case 'idle':
    case 'chasing':
    case 'attacking':
    case 'toPost':
      return; // waits for an assignment (the fighting states belong to spearmen, see combat.ts)

    case 'moving': {
      let r = stepPath(world, v, dt);
      if (r === 'blocked') {
        const p = v.moveGoal && world.findPathToTile(tileOf(v), v.moveGoal);
        if (!p) return setIdle(world, v);
        v.path = p;
        r = 'moving';
      }
      if (r === 'arrived') setIdle(world, v);
      return;
    }

    case 'toResource': {
      const g = world.getGatherable(v.targetId);
      if (!g || g.amount <= 0) return onTargetGone(world, v);
      let r = stepPath(world, v, dt);
      if (r === 'blocked') {
        const p = world.findPathToGather(tileOf(v), g);
        if (!p) return setIdle(world, v);
        v.path = p;
        r = 'moving';
      }
      if (r === 'arrived') {
        if (world.isGatherSpot(Math.floor(v.x), Math.floor(v.y), g)) v.state = 'gathering';
        else return setIdle(world, v);
      }
      return;
    }

    case 'toBuild': {
      const b = v.buildId === null ? undefined : world.buildings.get(v.buildId);
      if (!b || isComplete(b)) return setIdle(world, v);
      let r = stepPath(world, v, dt);
      if (r === 'blocked') {
        const p = world.findPathToRect(tileOf(v), b);
        if (!p) return setIdle(world, v);
        v.path = p;
        r = 'moving';
      }
      if (r === 'arrived') {
        const t = tileOf(v);
        if (isAdjacentToRect(t.x, t.y, b)) v.state = 'building';
        else return setIdle(world, v);
      }
      return;
    }

    case 'building': {
      const b = v.buildId === null ? undefined : world.buildings.get(v.buildId);
      if (!b || isComplete(b)) return setIdle(world, v);
      world.advanceConstruction(b, dt);
      if (isComplete(b)) finishedBuilding(world, b);
      return;
    }

    case 'toDemolish': {
      const b = v.buildId === null ? undefined : world.buildings.get(v.buildId);
      if (!b) return nextDemolition(world, v, v.demolishQueue);
      let r = stepPath(world, v, dt);
      if (r === 'blocked') {
        const p = world.findPathToRect(tileOf(v), b);
        if (!p) return setIdle(world, v);
        v.path = p;
        r = 'moving';
      }
      if (r === 'arrived') {
        const t = tileOf(v);
        if (isAdjacentToRect(t.x, t.y, b)) v.state = 'demolishing';
        else return setIdle(world, v);
      }
      return;
    }

    case 'demolishing': {
      const b = v.buildId === null ? undefined : world.buildings.get(v.buildId);
      if (!b) return nextDemolition(world, v, v.demolishQueue);
      world.advanceDemolition(b, dt);
      return;
    }

    case 'gathering': {
      const g = world.getGatherable(v.targetId);
      if (!g || g.amount <= 0) return onTargetGone(world, v);
      v.carrying.type = g.type;
      v.carrying.source = g.kind;
      // Settle into the exact working spot (beside a berry bush) before and while picking.
      const spot = world.workSpot(Math.floor(v.x), Math.floor(v.y), g);
      if (spot && !world.isCrowded(spot.x, spot.y, v.id)) {
        const dx = spot.x - v.x;
        const dy = spot.y - v.y;
        const d = Math.hypot(dx, dy);
        const step = Math.min(d, 1.5 * dt);
        if (d > 1e-6) {
          v.x += (dx / d) * step;
          v.y += (dy / d) * step;
        }
      }
      v.gatherProgress += g.gatherRate * dt;
      while (v.gatherProgress >= 1 && v.carrying.amount < VILLAGER.carryCapacity && g.amount > 0) {
        v.gatherProgress -= 1;
        v.carrying.amount += 1;
        g.amount -= 1;
      }
      if (g.amount <= 0) {
        g.gatherers.delete(v.id);
        world.removeDepleted(g);
        v.targetId = null; // keep targetKind so we can look for a neighbour
        return onTargetGone(world, v);
      }
      if (v.carrying.amount >= VILLAGER.carryCapacity) {
        if (!startDropoffTrip(world, v, 'returning')) setIdle(world, v);
      }
      return;
    }

    case 'returning':
    case 'fleeing': {
      let r = stepPath(world, v, dt);
      if (r === 'blocked') {
        const hall = world.nearestDropoff(v.teamId, v);
        const p = hall && world.findPathToRect(tileOf(v), hall);
        if (!p) return setIdle(world, v);
        v.path = p;
        r = 'moving';
      }
      if (r !== 'arrived') return;

      deposit(world, v);
      if (v.state === 'fleeing') return setIdle(world, v);
      // Go back for more, if the node is still there.
      const g = world.getGatherable(v.targetId);
      if (g && g.amount > 0) {
        const p = world.findPathToGather(tileOf(v), g);
        if (p) {
          v.path = p;
          v.state = 'toResource';
          return;
        }
      }
      return onTargetGone(world, v);
    }
  }
}

/**
 * Target exhausted or vanished. A full villager unloads first; then (or straight away if there is
 * room) they move to the nearest node of the same kind close to the one that ran out. With nothing
 * nearby they deliver what they carry and wait for new orders.
 */
function onTargetGone(world: World, v: Villager): void {
  const kind = v.targetKind;
  const from = v.lastTarget ?? v;
  v.targetId = null;

  if (v.carrying.amount >= VILLAGER.carryCapacity) {
    // Keep targetKind/lastTarget: after dropping off we land back here and pick the next node.
    if (startDropoffTrip(world, v, 'returning')) return;
    return setIdle(world, v);
  }
  if (kind && kind !== 'farm') {
    // Nearby nodes only, but of those prefer the one closest to the drop-off (the town hall).
    const near = world.gatherableCandidates(kind, from, VILLAGER.retargetRadius, 64, v.teamId);
    const hall = world.nearestDropoff(v.teamId, v);
    if (hall) {
      const d = (g: Gatherable) => distToRect(Math.floor(g.x), Math.floor(g.y), hall);
      near.sort((a, b) => d(a) - d(b) || a.id - b.id);
    }
    const next = near[0];
    if (next && assignGather(world, v, next)) return;
  }
  if (v.carrying.amount > 0 && startDropoffTrip(world, v, 'returning')) {
    v.targetKind = null; // nothing close by: deliver, then wait for orders
    return;
  }
  setIdle(world, v);
}

/** A site was just finished: its builders move on. Builders of a farm start working it. */
function finishedBuilding(world: World, b: Building): void {
  const builders = [...world.villagers.values()].filter((v) => v.buildId === b.id);
  for (const v of builders) {
    // A row of farms is put up first: the builder only settles down to farm once the farm beside this one is built too.
    const beside = b.farm && world.teamIsHuman(v.teamId) ? world.nextBuildSite(v.teamId, { x: b.x + b.w / 2, y: b.y + b.h / 2 }, b.w) : undefined;
    if (beside?.type === 'farm' && assignBuild(world, v, beside)) continue;
    if (b.farm && assignGather(world, v, b.farm)) continue;
    setIdle(world, v);
    // on to the next closest unfinished building (a computer team's crew is directed by its own plan, so only walls, gates and towers chain there)
    const next = world.teamIsHuman(v.teamId) ? world.nextBuildSite(v.teamId, v) : isDefence(b.type) ? world.nextDefenceSite(v.teamId, v) : undefined;
    if (next) assignBuild(world, v, next);
  }
}
