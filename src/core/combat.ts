import { GUARD_ALERT_RADIUS, SOLDIERS, type SoldierStats } from './config';
import { distToRect, isAdjacentToRect, rectCenter, tileOf } from './geometry';
import type { Building, Villager } from './entities';
import type { EntityId, Vec2 } from './types';
import type { World } from './World';
import { stepPath } from './villagers';

/**
 * Soldier behaviour (spearmen, swordsmen and archers; an archer is a spearman that shoots from `reach` tiles away). Guard (default): stands at its post, attacks an enemy person that comes within a short
 * distance, chases a short way and breaks off when the enemy gets away. Attack: attacks whatever it was ordered
 * to attack until that is dead (or it is), and meanwhile attacks any enemy that comes close. One target at a time.
 */

const statsOf = (v: Villager): SoldierStats => SOLDIERS[v.role as 'spearman' | 'archer' | 'swordsman'];

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

type Target = { person: Villager; building?: undefined } | { building: Building; person?: undefined };

function resolve(world: World, id: EntityId): Target | null {
  const b = world.buildings.get(id);
  if (b) return { building: b };
  const p = world.villagers.get(id);
  return p ? { person: p } : null;
}

const posOf = (t: Target): Vec2 => (t.person ? t.person : rectCenter(t.building));

function stand(v: Villager): void {
  v.state = 'idle';
  v.path = [];
  v.moveGoal = null;
  v.attackTimer = 0;
  v.hitDone = false;
}

/** The nearest enemy person within `radius` (ignoring one that was just given up on). */
function nearestEnemy(world: World, v: Villager, radius: number): Villager | null {
  let best: Villager | null = null;
  let bestD = radius;
  for (const o of world.villagers.values()) {
    if (o.teamId === v.teamId || !world.canSeePerson(v.teamId, o)) continue;
    if (o.id === v.ignoreId && world.time < v.ignoreUntil) continue;
    const d = dist(v, o);
    if (d < bestD || (d === bestD && best && o.id < best.id)) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

/** The nearest enemy building (not a wall or gate) within `radius`, for a soldier in attack mode with no people left to fight. */
function nearestEnemyBuilding(world: World, v: Villager, radius: number): Building | null {
  let best: Building | null = null;
  let bestD = radius;
  for (const b of world.buildings.values()) {
    if (b.teamId === v.teamId || b.type === 'wall' || b.type === 'gate' || !world.canSeeBuilding(v.teamId, b)) continue;
    if (b.id === v.ignoreId && world.time < v.ignoreUntil) continue;
    const d = distToRect(v.x, v.y, b);
    if (d < bestD || (d === bestD && best && b.id < best.id)) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

function giveUp(world: World, v: Villager): void {
  if (v.fight) {
    v.ignoreId = v.fight.id;
    v.ignoreUntil = world.time + statsOf(v).ignoreFor;
  }
  v.fight = null;
}

function inReach(v: Villager, t: Target): boolean {
  const st = statsOf(v);
  if (t.person) return dist(v, t.person) <= st.reach;
  if (st.ranged) return distToRect(v.x, v.y, t.building) <= st.reach;
  const here = tileOf(v);
  return isAdjacentToRect(here.x, here.y, t.building);
}

function walkTo(world: World, v: Villager, goal: Vec2, state: 'chasing' | 'toPost'): boolean {
  if (world.time < v.pathWait) return false;
  const p = world.findPathToTile(tileOf(v), tileOf(goal), 800);
  if (!p) {
    v.pathWait = world.time + 2;
    return false;
  }
  v.path = p;
  v.state = state;
  return true;
}

/** A guard that spots an enemy calls the other idle guards nearby, so the whole post turns on it at once. */
function alertGuards(world: World, v: Villager, enemy: Villager): void {
  for (const mate of world.teamSoldiers(v.teamId)) {
    if (mate === v || mate.mode !== 'guard' || mate.fight) continue;
    if (dist(mate, v) > GUARD_ALERT_RADIUS) continue;
    mate.fight = { id: enemy.id, explicit: false };
  }
}

export function updateSoldier(world: World, v: Villager, dt: number): void {
  const st = statsOf(v);
  // 1. what are we fighting?
  let target = v.fight ? resolve(world, v.fight.id) : null;
  if (!target) {
    v.fight = null;
    if (v.after) { // the wall that was in the way is down: on to where the soldier was going
      world.resumeAfterBreach(v);
      if (v.fight || v.state === 'moving') return;
    }
  }
  // a soldier in attack mode that is working on a building (nobody ordered it to) turns on any enemy person who comes within range
  if (v.fight && !v.fight.explicit && target?.building && v.mode === 'attack') {
    const e = nearestEnemy(world, v, st.attackRadius);
    if (e) {
      v.fight = { id: e.id, explicit: false };
      target = { person: e };
    }
  }
  if (!v.fight) {
    const radius = v.mode === 'attack' ? st.attackRadius : st.guardRadius;
    const e = nearestEnemy(world, v, radius);
    if (e) {
      v.fight = { id: e.id, explicit: false };
      target = { person: e };
      if (v.mode === 'guard') alertGuards(world, v, e);
    } else if (v.mode === 'attack') {
      // the people in range are gone: now the buildings
      const b = nearestEnemyBuilding(world, v, st.attackRadius);
      if (b) {
        v.fight = { id: b.id, explicit: false };
        target = { building: b };
      }
    }
  }

  // 2. a guard does not chase far
  if (v.fight && target && v.mode === 'guard' && !v.fight.explicit) {
    if (dist(v, posOf(target)) > st.breakOff || dist(v, v.post) > st.leash) {
      giveUp(world, v);
      target = null;
    }
  }

  // 3. nothing to fight: stand, or walk back to the post
  if (!v.fight || !target) {
    if (v.state === 'attacking' || v.state === 'chasing') stand(v);
    if (v.state === 'toPost') {
      const r = stepPath(world, v, dt);
      if (r === 'arrived') stand(v);
      else if (r === 'blocked') stand(v);
    } else if (v.mode === 'guard' && v.state === 'idle' && dist(v, v.post) > 1.5) {
      walkTo(world, v, v.post, 'toPost');
    }
    return;
  }

  // 4. fight
  const goal = posOf(target);
  if (inReach(v, target)) {
    if (v.state !== 'attacking') {
      v.state = 'attacking';
      v.path = [];
      v.attackTimer = 0;
      v.hitDone = false;
    }
    const d = dist(v, goal) || 1;
    v.facing = { x: (goal.x - v.x) / d, y: (goal.y - v.y) / d };
    v.attackTimer += dt;
    if (!v.hitDone && v.attackTimer >= st.attackInterval / 2) {
      v.hitDone = true;
      if (st.ranged) world.shootArrow({ x: v.x, y: v.y }, goal, v.teamId);
      world.applyDamage(v.fight.id, st.damage, v);
    }
    if (v.attackTimer >= st.attackInterval) {
      v.attackTimer = 0;
      v.hitDone = false;
    }
    return;
  }

  // out of reach: close in (the target may be moving, so the route is refreshed now and then)
  v.attackTimer = 0;
  v.hitDone = false;
  v.repath -= dt;
  if (v.state !== 'chasing' || v.path.length === 0 || v.repath <= 0) {
    v.repath = target.person ? 0.4 : 2;
    let searched = false;
    const ok = target.person
      ? walkTo(world, v, goal, 'chasing')
      : (() => {
          if (world.time < v.pathWait) return false;
          searched = true;
          const p = world.findPathToRect(tileOf(v), target.building);
          if (!p) {
            v.pathWait = world.time + 2;
            return false;
          }
          v.path = p;
          v.state = 'chasing';
          return true;
        })();
    if (!ok) {
      const building = target.building;
      const explicit = v.fight.explicit;
      const wanted = v.fight.id;
      // an order to attack something walled in (and nothing else is in the way): break through the wall first
      const walledIn = !v.after && explicit && world.breakThrough(v, building ?? { x: Math.floor(goal.x), y: Math.floor(goal.y) }, { kind: 'attack', id: wanted });
      if (walledIn) return;
      giveUp(world, v);
      stand(v);
      // An order to attack a building that cannot be reached (inside walls, say): walk as near as possible and wait there.
      if (searched && explicit && building) {
        const near = world.nearestReachable(v, building);
        if (near) {
          const p = world.findPathToTile(tileOf(v), near);
          if (p) {
            v.path = p;
            v.moveGoal = near;
            v.state = 'moving';
          }
        }
      }
      return;
    }
  }
  const before = { x: v.x, y: v.y };
  const r = stepPath(world, v, dt);
  if (r === 'blocked') v.repath = 0;
  const dx = v.x - before.x;
  const dy = v.y - before.y;
  if (dx !== 0 || dy !== 0) v.facing = { x: dx, y: dy };
}
