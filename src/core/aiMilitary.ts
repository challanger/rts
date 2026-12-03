import type { Building, Villager } from './entities';
import { distToRect, rectCenter, tileOf } from './geometry';
import { gateGap } from './aiRing';
import { reachableFrom } from './reach';
import type { EntityId, TeamId, Vec2 } from './types';
import type { World } from './World';

/** Attack parties: the first has WAVE.first soldiers, each later one WAVE.step more, up to WAVE.max. */
export const WAVE = { first: 6, step: 4, max: 26 };

/**
 * The soldiers of one computer player. Soldiers are told apart by what they are for:
 *  - sentries: the first spearmen, they guard a post just in front of the town hall;
 *  - explorers: the next spearmen, each walks off to the nearest ground its side has not seen (until the whole map
 *    is known; a killed explorer is replaced until then);
 *  - the army: everything else. Once an enemy building has been seen the army goes out in parties of growing size
 *    (WAVE) and destroys every building and person it can find except walls; a wall or gate is only attacked where it is
 *    in the way, and then just enough of it to open a gap two tiles wide.
 */
export class Military {
  readonly sentries = new Set<EntityId>();
  readonly explorers = new Set<EntityId>();
  readonly party = new Set<EntityId>();
  /** Spearmen that have been queued for a job but have not appeared yet. */
  pendingSentries = 0;
  pendingExplorers = 0;
  mapExplored = false;
  /** Parties sent so far (the next one is bigger). */
  wave = 0;
  /** Their town hall has been seen at some point (so a base that is only walls now has been taken apart, not hidden). */
  private seenHall = false;
  /** An own wall piece the party needs pulled down to get out (the computer player's builders do it). */
  walledIn: Building | null = null;
  private exitCheckedAt = -Infinity;

  private readonly known = new Set<EntityId>();
  private readonly goals = new Map<EntityId, Vec2>();
  private readonly unreachable = new Set<number>();
  private sinceOrders = Infinity;
  private plan: { at: number; orders: { ids: EntityId[]; target: EntityId }[]; gather: Vec2 | null } | null = null;

  /** The army: soldiers that are neither sentries nor explorers. */
  army(world: World, teamId: TeamId): Villager[] {
    return world.teamSoldiers(teamId).filter((v) => !this.sentries.has(v.id) && !this.explorers.has(v.id));
  }

  /** Should another spearman be trained to explore? */
  needsExplorer(): boolean {
    return !this.mapExplored && this.explorers.size + this.pendingExplorers < 2;
  }

  waveSize(): number {
    return Math.min(WAVE.max, WAVE.first + WAVE.step * this.wave);
  }

  update(world: World, teamId: TeamId, hall: Building, dt: number): void {
    this.adopt(world, teamId, hall);
    this.exploreMap(world, teamId, hall);
    this.sinceOrders += dt;
    this.runWaves(world, teamId);
  }

  // ───────────────────────── who is who ─────────────────────────

  private adopt(world: World, teamId: TeamId, hall: Building): void {
    for (const set of [this.sentries, this.explorers, this.party, this.known]) for (const id of [...set]) if (!world.villagers.has(id)) set.delete(id);
    for (const v of world.teamSoldiers(teamId)) {
      if (this.known.has(v.id)) continue;
      this.known.add(v.id);
      if (v.role !== 'spearman') continue;
      if (this.pendingSentries > 0) {
        this.pendingSentries--;
        this.sentries.add(v.id);
        const post = this.sentryPost(world, hall, this.sentries.size - 1);
        world.commandSetMode(teamId, [v.id], 'guard');
        world.commandMove(teamId, [v.id], post);
      } else if (this.pendingExplorers > 0) {
        this.pendingExplorers--;
        this.explorers.add(v.id);
      }
    }
  }

  /** A post a few tiles in front of the town hall, towards the middle of the map. */
  private sentryPost(world: World, hall: Building, i: number): Vec2 {
    const hc = rectCenter(hall);
    const dx = world.map.width / 2 - hc.x, dy = world.map.height / 2 - hc.y;
    const len = Math.hypot(dx, dy) || 1;
    const lane = (i % 2 === 0 ? -1 : 1) * (1.2 + Math.floor(i / 2) * 1.5);
    const px = hc.x + (dx / len) * 7 + lane * (dy / len), py = hc.y + (dy / len) * 7 - lane * (dx / len);
    for (let r = 0; r < 6; r++) {
      for (const [ox, oy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = Math.floor(px) + ox * r, y = Math.floor(py) + oy * r;
        if (world.isWalkable(x, y)) return { x, y };
      }
    }
    return { x: Math.floor(hc.x), y: Math.floor(hc.y) + 3 };
  }

  // ───────────────────────── exploring ─────────────────────────

  private exploreMap(world: World, teamId: TeamId, hall: Building): void {
    const vis = world.vision(teamId);
    if (!vis) this.mapExplored = true; // no fog: nothing to find out
    if (this.mapExplored) {
      // the whole map is known: the explorers walk home and join the army
      let i = this.sentries.size;
      for (const id of this.explorers) world.commandMove(teamId, [id], this.sentryPost(world, hall, i++));
      this.explorers.clear();
      this.goals.clear();
      return;
    }
    for (const [id] of this.goals) if (!this.explorers.has(id)) this.goals.delete(id);
    for (const id of this.explorers) {
      const v = world.villagers.get(id);
      if (!v || v.state !== 'idle') continue;
      this.goals.delete(id);
      const reach = reachableFrom(world, Math.floor(v.x), Math.floor(v.y)); // only ground it can really walk to
      const cand: { x: number; y: number; d: number }[] = [];
      const others = [...this.goals.values()];
      for (let y = 0; y < vis!.height; y++) {
        for (let x = 0; x < vis!.width; x++) {
          if (vis!.isExplored(x, y) || !reach[y * vis!.width + x] || this.unreachable.has(y * vis!.width + x)) continue;
          if (others.some((g) => Math.hypot(g.x - x, g.y - y) < 9)) continue;
          cand.push({ x, y, d: Math.hypot(x - v.x, y - v.y) });
        }
      }
      cand.sort((a, b) => a.d - b.d);
      let sent = false;
      for (const c of cand.slice(0, 3)) { // a few tries a tick: a failed route search is expensive
        if (world.commandMove(teamId, [id], { x: c.x, y: c.y }).ok) {
          this.goals.set(id, c);
          sent = true;
          break;
        }
        this.unreachable.add(c.y * vis!.width + c.x);
      }
      if (!sent && cand.length === 0 && this.goals.size === 0) this.mapExplored = true; // nothing left that can be reached
    }
    // explorers standing still with nothing left to find, and nobody else on the way, means the map is done
  }

  // ───────────────────────── attack parties ─────────────────────────

  /** Enemy buildings this side knows about (seen at some time, and still standing). */
  private enemyBuildings(world: World, teamId: TeamId): Building[] {
    return [...world.buildings.values()].filter((b) => b.teamId !== teamId && world.canSeeBuilding(teamId, b));
  }

  private runWaves(world: World, teamId: TeamId): void {
    const enemy = this.enemyBuildings(world, teamId);
    if (enemy.length === 0) return; // the enemy base has not been found yet
    if (enemy.some((b) => b.type === 'townhall')) this.seenHall = true;
    const army = this.army(world, teamId);

    const fresh = army.filter((v) => !this.party.has(v.id));
    if (fresh.length >= this.waveSize()) {
      for (const v of fresh) this.party.add(v.id); // the next, bigger party joins the attack
      this.wave++;
      this.sinceOrders = Infinity;
    }
    if (this.party.size === 0) return;
    if (this.sinceOrders < 1) return;
    this.sinceOrders = 0;

    const members = [...this.party].map((id) => world.villagers.get(id)!).filter(Boolean);
    if (members.length === 0) return;
    // route searches are expensive: plan again only every few seconds, in between repeat the last plan
    if (!this.plan || world.time - this.plan.at >= 5 || this.plan.orders.length === 0) this.plan = { at: world.time, orders: this.ordersFor(world, teamId, members, enemy), gather: null };
    const alive = new Set(members.map((m) => m.id));
    for (const orders of this.plan.orders) {
      const idle = orders.ids.filter((id) => {
        const f = world.villagers.get(id)?.fight;
        return alive.has(id) && (!f || f.id !== orders.target) && (world.buildings.has(orders.target) || world.villagers.has(orders.target));
      });
      if (idle.length > 0) world.commandAttack(teamId, idle, orders.target);
    }
    if (this.plan.orders.length === 0) {
      this.plan.gather ??= this.gatherPoint(world, members, enemy); // only worked out when there is nothing to attack
      // nothing known to attack yet: walk to where the enemy was seen (they fight what they meet in attack mode)
      const g = this.plan.gather;
      if (!g) return;
      const still = members.filter((m) => m.state === 'idle' && Math.hypot(m.x - g.x, m.y - g.y) > 6).map((m) => m.id);
      if (still.length > 0) world.commandMove(teamId, still, g);
    }
  }

  /** Where the enemy's buildings (walls included) were seen: the reachable tile nearest their middle, to walk towards when there is no known target. */
  private gatherPoint(world: World, members: Villager[], enemy: Building[]): Vec2 | null {
    if (enemy.length === 0) return null;
    const c = { x: enemy.reduce((n, b) => n + b.x, 0) / enemy.length, y: enemy.reduce((n, b) => n + b.y, 0) / enemy.length };
    const reach = reachableFrom(world, Math.floor(members[0].x), Math.floor(members[0].y));
    const w = world.map.width;
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let i = 0; i < reach.length; i++) {
      if (!reach[i]) continue;
      const x = i % w, y = Math.floor(i / w);
      const d = Math.hypot(x - c.x, y - c.y);
      if (d < bestD) {
        best = { x, y };
        bestD = d;
      }
    }
    return best;
  }

  /** Who should attack what: the nearest enemy building that is not a wall; a gap in the wall if that is in the way; else people. */
  private ordersFor(world: World, teamId: TeamId, members: Villager[], enemy: Building[]): { ids: EntityId[]; target: EntityId }[] {
    const lead = members[0];
    const from = tileOf(lead);
    const targets = enemy.filter((b) => b.type !== 'wall' && b.type !== 'gate');
    const centre = { x: members.reduce((n, v) => n + v.x, 0) / members.length, y: members.reduce((n, v) => n + v.y, 0) / members.length };
    if (targets.length === 0 && !this.seenHall) {
      // only their wall has been seen and never the town hall: the base is inside, so break in (a gate first, else two wall pieces)
      const found = this.breakIn(world, members, enemy, from, centre);
      if (found) return found;
    }
    if (targets.length === 0) {
      // only walls and people left: hunt the people that can be seen
      const people = [...world.villagers.values()].filter((p) => p.teamId !== teamId && world.canSeePerson(teamId, p));
      people.sort((a, b) => Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y));
      return people[0] ? [{ ids: members.map((m) => m.id), target: people[0].id }] : [];
    }
    targets.sort((a, b) => distToRect(centre.x, centre.y, a) - distToRect(centre.x, centre.y, b) || a.id - b.id);
    const goal = targets[0];
    const all = members.map((m) => m.id);
    const tiles = this.adjacentTiles(world, goal, from);
    if (tiles.length === 0) return [{ ids: all, target: goal.id }];
    const w = world.map.width;
    const reach = reachableFrom(world, from.x, from.y);
    const can = (t: Vec2): boolean => reach[t.y * w + t.x] === 1;
    if (tiles.some(can)) return [{ ids: all, target: goal.id }]; // a way in: just go
    // walled off. A shut gate is the way in: attack the nearest one that can be reached
    const gates = enemy.filter((b) => b.type === 'gate').sort((a, b) => distToRect(centre.x, centre.y, a) - distToRect(centre.x, centre.y, b) || a.id - b.id);
    for (const gate of gates) {
      if (this.adjacentTiles(world, gate, from).some(can)) return [{ ids: all, target: gate.id }];
    }
    // no gate in reach: find the first wall on a route that ignores them, and break in there
    const open = reachableFrom(world, from.x, from.y, teamId);
    const next = tiles.find((t) => open[t.y * w + t.x] === 1);
    const route = next ? world.findPathThroughDefences(teamId, from, next) : null;
    if (route) {
      for (let i = 0; i < route.length; i++) {
        const b = world.buildingAtTile(route[i].x, route[i].y);
        if (!b || b.teamId === teamId || (b.type !== 'wall' && b.type !== 'gate')) continue;
        const breach = [b];
        if (b.type === 'wall') {
          const prev = i > 0 ? route[i - 1] : from;
          const alongX = Math.abs(route[i].x - prev.x) >= Math.abs(route[i].y - prev.y);
          const sides = alongX ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]]; // the wall runs across the way we are going
          for (const [dx, dy] of sides) {
            const n = world.buildingAtTile(route[i].x + dx, route[i].y + dy);
            if (n && n.teamId === b.teamId && n.type === 'wall') {
              breach.push(n);
              break;
            }
          }
        }
        return breach.map((t, k) => ({ ids: all.filter((_, j) => j % breach.length === k), target: t.id }));
      }
    }
    this.walledIn = this.findExit(world, teamId, reach);
    return [{ ids: all, target: goal.id }];
  }

  /** The party cannot get anywhere from here (their own wall and the land round it shut them in): the own wall piece to pull down, the one with the most open ground behind it. */
  private findExit(world: World, teamId: TeamId, reach: Uint8Array): Building | null {
    if (world.time - this.exitCheckedAt < 15) return this.walledIn;
    this.exitCheckedAt = world.time;
    const w = world.map.width;
    let best: Building | null = null;
    let bestN = reach.reduce((n, f) => n + f, 0) + 40; // must open up clearly more ground than the party already has
    for (const b of world.teamBuildings(teamId, 'wall')) {
      const gap = gateGap(world, teamId, b); // only a straight run takes a gate that lies in line with it
      if (!gap) continue;
      for (const [dx, dy] of gap.axis === 'x' ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]) {
        const ix = b.x - dx, iy = b.y - dy; // straight through the piece: the party's side, then the way out
        if (!world.map.inBounds(ix, iy) || reach[iy * w + ix] !== 1) continue;
        const x = b.x + dx, y = b.y + dy;
        if (!world.map.inBounds(x, y) || !world.isWalkable(x, y) || reach[y * w + x] === 1) continue;
        const n = reachableFrom(world, x, y).reduce((m, f) => m + f, 0);
        if (n > bestN) {
          best = b;
          bestN = n;
        }
      }
    }
    return best;
  }

  /** Walkable tiles touching the building, nearest `from` first (at most 8). */
  /** Orders to open the wall nearest the party: a gate that can be reached, else the nearest wall piece and its neighbour. */
  private breakIn(world: World, members: Villager[], enemy: Building[], from: Vec2, centre: Vec2): { ids: EntityId[]; target: EntityId }[] | null {
    const w = world.map.width;
    const reach = reachableFrom(world, from.x, from.y);
    const touches = (b: Building): boolean => this.adjacentTiles(world, b, from).some((t) => reach[t.y * w + t.x] === 1);
    const pieces = enemy.filter((b) => (b.type === 'wall' || b.type === 'gate') && touches(b));
    if (pieces.length === 0) return null;
    pieces.sort((a, b) => (a.type === 'gate' ? 0 : 1) - (b.type === 'gate' ? 0 : 1) || distToRect(centre.x, centre.y, a) - distToRect(centre.x, centre.y, b) || a.id - b.id);
    const first = pieces[0];
    const all = members.map((m) => m.id);
    const second = first.type === 'wall' ? pieces.find((p) => p !== first && p.type === 'wall' && Math.abs(p.x - first.x) + Math.abs(p.y - first.y) === 1) : undefined;
    const breach = second ? [first, second] : [first];
    return breach.map((t, k) => ({ ids: all.filter((_, j) => j % breach.length === k), target: t.id }));
  }

  private adjacentTiles(world: World, b: Building, from: Vec2): Vec2[] {
    const out: { x: number; y: number; d: number }[] = [];
    for (let y = b.y - 1; y <= b.y + b.h; y++) {
      for (let x = b.x - 1; x <= b.x + b.w; x++) {
        if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) continue;
        if (!world.map.inBounds(x, y) || !world.isWalkable(x, y)) continue;
        out.push({ x, y, d: Math.hypot(x - from.x, y - from.y) });
      }
    }
    return out.sort((p, q) => p.d - q.d).slice(0, 8);
  }
}
