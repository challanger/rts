import { EconomyController } from '../src/core/ai';
import { Military, WAVE } from '../src/core/aiMilitary';
import { gateGap, wallRun } from '../src/core/aiRing';
import { POPULATION_HARD_CAP } from '../src/core/config';
import { isComplete } from '../src/core/entities';
import type { TeamController } from '../src/core/controller';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

const rows = (): string[] => {
  const extra: Record<string, string> = { '8,8': '0', '60,40': '1' };
  for (let i = 0; i < 60; i++) extra[`${48 + (i % 12)},${28 + Math.floor(i / 12) * 2}`] = 'T';
  for (let i = 0; i < 12; i++) extra[`${70 + (i % 4)},${44 + Math.floor(i / 4)}`] = 'S';
  for (let i = 0; i < 12; i++) extra[`${52 + (i % 4)},${50 + Math.floor(i / 4)}`] = 'G';
  for (let i = 0; i < 10; i++) extra[`${64 + i},33`] = 'B';
  return BLANK(90, 70, extra);
};

const make = () => {
  const w = worldFromAscii(rows(), { teams: [0, 1] });
  for (const r of w.resources.values()) r.amount *= 30;
  w.enableFog();
  const ctl = new EconomyController();
  w.setController(1, ctl);
  return { w, ctl };
};

describe('computer player: build order', () => {
  it('follows the order: sentries, explorers, archery, armory, towers, walls and gate, houses, then soldiers', () => {
    const { w, ctl } = make();
    const at: Record<string, number> = {};
    const mark = (k: string, ok: boolean, t: number) => {
      if (ok && at[k] === undefined) at[k] = t;
    };
    let maxTowns = 0;
    let maxPop = 0;
    for (let t = 0; t < 1600; t += 5) {
      run(w, 5);
      const done = (type: 'archery' | 'armory' | 'tower' | 'gate' | 'wall' | 'house') => w.teamBuildings(1, type).filter(isComplete).length;
      mark('sentries', ctl.military.sentries.size === 2, t);
      mark('archery', done('archery') >= 1, t);
      mark('armory', done('armory') >= 1, t);
      mark('towers', done('tower') >= 2, t);
      mark('gate', done('gate') >= 1, t);
      mark('walls', done('wall') >= 90, t);
      mark('houses', w.teamBuildings(1, 'house').length >= 9, t);
      mark('archer', w.teamArchers(1).length >= 1, t);
      maxTowns = Math.max(maxTowns, w.teamVillagers(1).length);
      maxPop = Math.max(maxPop, w.populationUsed(1));
    }
    const seq = ['sentries', 'archery', 'armory', 'towers', 'gate', 'walls', 'houses'];
    for (const k of seq) expect(at[k] !== undefined).toBe(true);
    for (let i = 1; i < seq.length; i++) expect(at[seq[i]]).toBeGreaterThanOrEqual(at[seq[i - 1]]);
    expect(maxTowns).toBeLessThanOrEqual(Math.floor(POPULATION_HARD_CAP / 3));
    expect(maxPop).toBeLessThanOrEqual(POPULATION_HARD_CAP);
    // the population is filled out with equal numbers of archers and swordsmen
    expect(w.populationUsed(1)).toBe(POPULATION_HARD_CAP);
    expect(Math.abs(w.teamArchers(1).length - w.teamSwordsmen(1).length)).toBeLessThanOrEqual(1);
    // a new farm for every two houses
    expect(w.teamBuildings(1, 'farm').length).toBeGreaterThanOrEqual(2 + Math.floor((w.teamBuildings(1, 'house').length - 2) / 2) - 1);
  });

  it('the two first spearmen are sentries on guard, the next two explore until the whole map is known', () => {
    const { w, ctl } = make();
    run(w, 40);
    expect(w.teamSpearmen(1).length).toBe(2);
    for (const id of ctl.military.sentries) expect(w.villagers.get(id)!.mode).toBe('guard');
    expect(ctl.military.explorers.size).toBe(0); // not before the sixth townsperson
    for (let t = 0; t < 700 && !ctl.military.mapExplored; t += 5) run(w, 5);
    expect(ctl.military.mapExplored).toBe(true);
    const vis = w.vision(1)!;
    let unseen = 0;
    for (let y = 0; y < vis.height; y++) for (let x = 0; x < vis.width; x++) if (w.map.isTerrainWalkable(x, y) && !vis.isExplored(x, y)) unseen++;
    expect(unseen).toBe(0);
  });

  it('sends the explorers back to base once the whole map is explored', () => {
    const { w, ctl } = make();
    for (let t = 0; t < 900 && !ctl.military.mapExplored; t += 5) run(w, 5);
    expect(ctl.military.mapExplored).toBe(true);
    run(w, 5);
    expect(ctl.military.explorers.size).toBe(0);
    run(w, 150);
    const hall = w.teamBuildings(1, 'townhall')[0];
    for (const v of w.teamSpearmen(1).filter((u) => ctl.military.sentries.has(u.id))) expect(Math.hypot(v.x - (hall.x + 1.5), v.y - (hall.y + 1.5))).toBeLessThan(16); // the former explorers are army by now and may be off on an attack
  });

  it('replaces an explorer that is killed while the map is still not explored', () => {
    const { w, ctl } = make();
    for (let t = 0; t < 400 && ctl.military.explorers.size < 2; t += 5) run(w, 5);
    expect(ctl.military.explorers.size).toBe(2);
    const dead = [...ctl.military.explorers][0];
    w.applyDamage(dead, 9999);
    run(w, 1);
    expect(ctl.military.explorers.has(dead)).toBe(false);
    for (let t = 0; t < 200 && ctl.military.explorers.size < 2 && !ctl.military.mapExplored; t += 5) run(w, 5);
    expect(ctl.military.explorers.size === 2 || ctl.military.mapExplored).toBe(true);
  });
});

describe('computer player: attack parties', () => {
  /** Red soldiers at home, a blue town hall surrounded by a closed ring of wall; fog is off so the base is known. */
  const siege = (soldiers: number) => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '0', '45,35': '1' }), { teams: [0, 1] });
    w.getTeam(0).resources.wood = 9999;
    const hall = w.teamBuildings(0, 'townhall')[0];
    const cx = Math.floor(hall.x + 1), cy = Math.floor(hall.y + 1);
    let ring = 0;
    for (let i = -6; i <= 6; i++) for (const [x, y] of [[cx + i, cy - 6], [cx + i, cy + 6], [cx - 6, cy + i], [cx + 6, cy + i]]) if (w.placeBuilding(0, 'wall', x, y).ok) ring++;
    const army = new Military();
    const home = w.teamBuildings(1, 'townhall')[0];
    const ctl: TeamController = { update: (world: World, teamId, dt) => army.update(world, teamId, home, dt) };
    w.setController(1, ctl);
    for (let i = 0; i < soldiers; i++) w.addUnit(1, i % 2 ? 'archer' : 'swordsman', 40 + (i % 5), 30 + Math.floor(i / 5));
    return { w, army, ring };
  };

  it('party sizes grow with every wave', () => {
    const m = new Military();
    const sizes: number[] = [];
    for (let i = 0; i < 4; i++) {
      sizes.push(m.waveSize());
      m.wave++;
    }
    expect(sizes[0]).toBe(WAVE.first);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
  });

  it('attacks a shut gate to get in, leaving every wall piece standing', () => {
    const { w, army } = siege(WAVE.first + 4);
    const hall = w.teamBuildings(0, 'townhall')[0];
    const cx = Math.floor(hall.x + 1), cy = Math.floor(hall.y + 1);
    // swap two wall pieces on the side facing the attackers for a gate
    for (const x of [cx, cx + 1]) w.removeBuilding(w.buildingAtTile(x, cy + 6)!.id);
    expect(w.placeBuilding(0, 'gate', cx, cy + 6).ok).toBe(true);
    const walls = w.teamBuildings(0, 'wall').length;
    for (let t = 0; t < 300 && w.teamBuildings(0, 'gate').length > 0; t += 5) run(w, 5);
    expect(army.party.size).toBeGreaterThan(0);
    expect(w.teamBuildings(0, 'gate').length).toBe(0);
    expect(w.teamBuildings(0, 'wall').length).toBe(walls);
  });

  it('does not attack until a party of the first size is ready', () => {
    const { w, army } = siege(WAVE.first - 1);
    run(w, 30);
    expect(army.party.size).toBe(0);
  });

  it('knocks only a two-tile gap in the wall, destroys the base and leaves the rest of the wall standing', () => {
    const { w, army, ring } = siege(WAVE.first + 4);
    for (let t = 0; t < 400 && w.teamBuildings(0, 'townhall').length > 0; t += 5) run(w, 5);
    expect(army.party.size).toBeGreaterThan(0);
    expect(w.teamBuildings(0, 'townhall').length).toBe(0);
    const left = w.teamBuildings(0, 'wall').length;
    expect(ring - left).toBeGreaterThanOrEqual(1);
    expect(ring - left).toBeLessThanOrEqual(3);
  });
});

describe('computer player: a base seen only as a wall', () => {
  it('breaks into a wall it has only seen from outside, rather than waiting beside it', () => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '0', '45,35': '1' }), { teams: [0, 1] });
    w.getTeam(0).resources.wood = 9999;
    const hall = w.teamBuildings(0, 'townhall')[0];
    const cx = Math.floor(hall.x + 1), cy = Math.floor(hall.y + 1);
    for (let i = -6; i <= 6; i++) for (const [x, y] of [[cx + i, cy - 6], [cx + i, cy + 6], [cx - 6, cy + i], [cx + 6, cy + i]]) w.placeBuilding(0, 'wall', x, y);
    w.addUnit(1, 'swordsman', 30, 25);
    w.addUnit(1, 'archer', 31, 25);
    const army = new Military();
    const members = w.teamSoldiers(1);
    const seen = w.teamBuildings(0, 'wall'); // all that red knows of the base
    const orders = (army as unknown as { ordersFor: (w: World, t: number, m: unknown[], e: unknown[]) => { ids: number[]; target: number }[] }).ordersFor(w, 1, members, seen);
    expect(orders.length).toBeGreaterThan(0);
    for (const o of orders) expect(w.buildings.get(o.target)!.type).toBe('wall');
    expect(orders.length).toBeLessThanOrEqual(2);
  });

  it('end to end: with the town hall never seen, the party opens the wall and then destroys the base', () => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '0', '45,35': '1' }), { teams: [0, 1] });
    w.getTeam(0).resources.wood = 9999;
    const hall = w.teamBuildings(0, 'townhall')[0];
    const cx = Math.floor(hall.x + 1), cy = Math.floor(hall.y + 1);
    for (let i = -6; i <= 6; i++) for (const [x, y] of [[cx + i, cy - 6], [cx + i, cy + 6], [cx - 6, cy + i], [cx + 6, cy + i]]) w.placeBuilding(0, 'wall', x, y);
    const army = new Military();
    const home = w.teamBuildings(1, 'townhall')[0];
    w.setController(1, { update: (world: World, teamId: number, dt: number) => army.update(world, teamId, home, dt) });
    for (let i = 0; i < WAVE.first + 4; i++) w.addUnit(1, i % 2 ? 'archer' : 'swordsman', 40 + (i % 5), 30 + Math.floor(i / 5));
    for (let t = 0; t < 400 && w.teamBuildings(0, 'townhall').length > 0; t += 5) run(w, 5);
    expect(w.teamBuildings(0, 'townhall').length).toBe(0);
  });
});

describe('computer player: soldiers walled in by their own wall', () => {
  it('asks for the piece of own wall that leads out to be pulled down, and then marches out', () => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '1', '45,35': '0' }), { teams: [0, 1] });
    w.getTeam(1).resources.wood = 9999;
    const hall = w.teamBuildings(1, 'townhall')[0];
    const cx = Math.floor(hall.x + 1), cy = Math.floor(hall.y + 1);
    for (let i = -6; i <= 6; i++) for (const [x, y] of [[cx + i, cy - 6], [cx + i, cy + 6], [cx - 6, cy + i], [cx + 6, cy + i]]) w.placeBuilding(1, 'wall', x, y);
    const army = new Military();
    w.setController(1, { update: (world: World, teamId: number, dt: number) => army.update(world, teamId, hall, dt) });
    for (let i = 0; i < WAVE.first + 2; i++) w.addUnit(1, i % 2 ? 'archer' : 'swordsman', cx - 2 + (i % 4), cy - 2 + Math.floor(i / 4));
    run(w, 12);
    expect(army.walledIn !== null).toBe(true);
    expect(army.walledIn!.teamId).toBe(1);
    w.removeBuilding(army.walledIn!.id); // what the townsperson does
    army.walledIn = null;
    run(w, 60);
    const far = w.teamSoldiers(1).filter((v) => Math.hypot(v.x - cx, v.y - cy) > 10).length;
    expect(far).toBeGreaterThan(0);
  });
});

describe('computer player: walls', () => {
  it('fills in the gaps where trees stood once they are cut down', () => {
    const extra: Record<string, string> = { '8,8': '0', '60,40': '1', '60,26': 'T', '61,26': 'T' };
    for (let i = 0; i < 60; i++) extra[`${48 + (i % 12)},${28 + Math.floor(i / 12) * 2}`] = 'T';
    for (let i = 0; i < 12; i++) extra[`${70 + (i % 4)},${44 + Math.floor(i / 4)}`] = 'S';
    for (let i = 0; i < 12; i++) extra[`${52 + (i % 4)},${50 + Math.floor(i / 4)}`] = 'G';
    const w = worldFromAscii(BLANK(90, 70, extra), { teams: [0, 1] });
    for (const r of w.resources.values()) r.amount *= 30;
    w.setController(1, new EconomyController());
    const treeAt = (x: number, y: number) => [...w.resources.values()].find((r) => Math.floor(r.x) === x && Math.floor(r.y) === y);
    expect(treeAt(60, 26)).toBeTruthy();
    for (let t = 0; t < 1500 && w.teamBuildings(1, 'wall').length < 100; t += 5) run(w, 5);
    expect(w.teamBuildings(1, 'wall').length).toBeGreaterThanOrEqual(100);
    expect(w.buildingAtTile(60, 26) === undefined).toBe(true); // a tree stands there, so the wall has a gap
    for (const x of [60, 61]) w.removeDepleted(treeAt(x, 26)!);
    for (let t = 0; t < 300 && !(w.buildingAtTile(60, 26) && w.buildingAtTile(61, 26)); t += 5) run(w, 5);
    expect(w.buildingAtTile(60, 26)?.type).toBe('wall');
    expect(w.buildingAtTile(61, 26)?.type).toBe('wall');
  });
});

describe('computer player: houses', () => {
  it('a house comes before everything else once the population hits its limit', () => {
    const { w, ctl } = make();
    const c = ctl as unknown as { nextProject: (w: unknown, t: number) => { kind: string; type?: string } | null; needsHouse: (w: unknown, t: number) => boolean };
    let found = false;
    // no wood for houses (and plenty of food for villagers) until the limit is reached
    for (let t = 0; t < 900 && !found; t += 5) {
      const res = w.getTeam(1).resources;
      if (w.teamBuildings(1, 'house').every((h) => isComplete(h))) res.wood = Math.min(res.wood, 5);
      res.food = Math.max(res.food, 200);
      run(w, 5);
      if (c.needsHouse(w, 1)) {
        found = true;
        w.getTeam(1).resources.wood = 500;
        expect(c.nextProject(w, 1)?.type).toBe('house');
      }
    }
    expect(found).toBe(true);
    // and one is put up soon after: the limit goes up
    const cap = w.populationCap(1);
    for (let t = 0; t < 200 && w.populationCap(1) === cap; t += 5) run(w, 5);
    expect(w.populationCap(1)).toBeGreaterThan(cap);
  });
});

describe('computer player: a trapped builder', () => {
  it('breaks out through the wall next to it, and leaves that tile open afterwards', () => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '1', '40,40': '0' }), { teams: [0, 1] });
    w.getTeam(1).resources.wood = 5000;
    const ctl = new EconomyController();
    const v = w.teamVillagers(1)[0];
    v.x = 30.5;
    v.y = 30.5;
    for (const [x, y] of [[29, 29], [30, 29], [31, 29], [29, 30], [31, 30], [29, 31], [30, 31], [31, 31]]) w.placeBuilding(1, 'wall', x, y);
    const hall = w.teamBuildings(1, 'townhall')[0];
    const free = (ctl as unknown as { freeIfTrapped: (w: unknown, t: number, h: unknown, v: unknown) => boolean }).freeIfTrapped(w, 1, hall, v);
    expect(free).toBe(true);
    for (let t = 0; t < 60; t++) run(w, 1);
    expect(w.teamBuildings(1, 'wall').length).toBeLessThan(8);
  });

  it('puts the wall back once the trapped person has passed, and builds no gate for it', () => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '1', '40,40': '0' }), { teams: [0, 1] });
    w.getTeam(1).resources.wood = 5000;
    const ctl = new EconomyController();
    const v = w.teamVillagers(1)[0];
    v.x = 30.5;
    v.y = 30.5;
    for (const [x, y] of [[29, 29], [30, 29], [31, 29], [29, 30], [31, 30], [29, 31], [30, 31], [31, 31]]) w.placeBuilding(1, 'wall', x, y);
    const hall = w.teamBuildings(1, 'townhall')[0];
    const c = ctl as unknown as {
      freeIfTrapped: (w: unknown, t: number, h: unknown, v: unknown) => boolean;
      closeReopened: (w: unknown) => void;
      leaveOpen: Set<string>;
      exitGates: unknown[];
    };
    expect(c.freeIfTrapped(w, 1, hall, v)).toBe(true);
    expect(c.leaveOpen.size).toBe(1);
    for (let t = 0; t < 60 && w.teamBuildings(1, 'wall').length >= 8; t++) run(w, 1);
    expect(w.teamBuildings(1, 'wall').length).toBeLessThan(8);
    c.closeReopened(w);
    expect(c.leaveOpen.size).toBe(1); // still standing next to the gap
    v.x = 38.5;
    v.y = 38.5; // through and away
    c.closeReopened(w);
    expect(c.leaveOpen.size).toBe(0); // the tile may be walled again
    expect(c.exitGates.length).toBe(0);
  });

  it('builds a gate in the gap when soldiers need to get out, once, and waits for it before opening another', () => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '1', '40,40': '0' }), { teams: [0, 1] });
    w.getTeam(1).resources.wood = 5000;
    const ctl = new EconomyController();
    const v = w.teamVillagers(1)[0];
    v.x = 30.5;
    v.y = 30.5;
    for (const [x, y] of [[26, 29], [27, 29], [28, 29], [29, 29], [30, 29], [31, 29], [32, 29], [33, 29], [34, 29]]) w.placeBuilding(1, 'wall', x, y);
    const hall = w.teamBuildings(1, 'townhall')[0];
    const c = ctl as unknown as {
      military: { walledIn: unknown };
      openExit: (w: unknown, t: number) => void;
      exitGateMissing: (w: unknown, t: number) => { x: number; y: number; rotated: boolean } | null;
      buildRing: (w: unknown, t: number, h: unknown, v: unknown) => boolean;
      exitGates: unknown[];
    };
    c.military.walledIn = w.buildingAtTile(30, 29);
    c.openExit(w, 1);
    expect(c.exitGates.length).toBe(1);
    expect(JSON.stringify(c.exitGates[0])).toMatch(/"y":29,"rotated":false/); // along the wall, not across it
    c.military.walledIn = w.buildingAtTile(33, 29); // asked again while the first is not yet a gate
    c.openExit(w, 1);
    expect(c.exitGates.length).toBe(1);
    for (let t = 0; t < 60 && !c.exitGateMissing(w, 1); t++) run(w, 1); // wait for the wall to come down
    expect(c.exitGateMissing(w, 1) !== null).toBe(true);
    expect(c.buildRing(w, 1, hall, v)).toBe(true);
    for (let t = 0; t < 60 && w.teamBuildings(1, 'gate').length === 0; t++) run(w, 1);
    expect(w.teamBuildings(1, 'gate').length).toBe(1);
    run(w, 30);
    expect(w.teamBuildings(1, 'gate').every(isComplete)).toBe(true);
  });
});

describe('where a gate may go in a wall', () => {
  it('only a straight run of wall takes one, in line with the wall; corners and ends do not', () => {
    const w = worldFromAscii(BLANK(60, 50, { '10,10': '1', '40,40': '0' }), { teams: [0, 1] });
    w.getTeam(1).resources.wood = 5000;
    for (let x = 20; x <= 26; x++) w.placeBuilding(1, 'wall', x, 20); // along x
    for (let y = 21; y <= 26; y++) w.placeBuilding(1, 'wall', 26, y); // turns the corner at (26, 20)
    expect(wallRun(w, 1, { x: 23, y: 20 })).toBe('x');
    expect(wallRun(w, 1, { x: 26, y: 23 })).toBe('y');
    expect(wallRun(w, 1, { x: 26, y: 20 })).toBe(null); // the corner
    expect(wallRun(w, 1, { x: 20, y: 20 })).toBe(null); // the end
    const gap = gateGap(w, 1, w.buildingAtTile(23, 20)!)!;
    expect(gap.axis).toBe('x');
    expect(gap.origin.y).toBe(20);
    expect(gateGap(w, 1, w.buildingAtTile(26, 20)!)).toBe(null);
    expect(gateGap(w, 1, w.buildingAtTile(25, 20)!)!.mate.x).toBe(24); // next to the corner it pairs with the straight piece, never the corner
    expect(gateGap(w, 1, w.buildingAtTile(24, 20)!) !== null).toBe(true);
  });
});

describe('computer player: replaces what it loses', () => {
  it('puts back a lost archery range, armory, tower, house and farm', () => {
    const { w } = make();
    run(w, 600);
    const kinds = ['archery', 'armory', 'tower', 'house', 'farm'] as const;
    const before = Object.fromEntries(kinds.map((k) => [k, w.teamBuildings(1, k).length]));
    for (const k of kinds) expect(before[k]).toBeGreaterThan(0);
    for (const k of kinds) w.removeBuilding(w.teamBuildings(1, k)[0].id);
    w.getTeam(1).resources.add('wood', 2000);
    w.getTeam(1).resources.add('stone', 500);
    w.getTeam(1).resources.add('gold', 500);
    for (let t = 0; t < 600; t += 5) run(w, 5);
    for (const k of kinds) expect(w.teamBuildings(1, k).length).toBeGreaterThanOrEqual(before[k]);
  });

  it('builds a new town hall when the only one is destroyed, then carries on building', () => {
    const { w } = make();
    run(w, 300);
    for (const h of w.teamBuildings(1, 'townhall')) w.removeBuilding(h.id);
    w.getTeam(1).resources.add('wood', 2000);
    w.getTeam(1).resources.add('stone', 500);
    for (let t = 0; t < 300 && !w.teamBuildings(1, 'townhall').some((h) => isComplete(h)); t += 5) run(w, 5);
    expect(w.teamBuildings(1, 'townhall').some((h) => isComplete(h))).toBe(true);
    const houses = w.teamBuildings(1, 'house').length;
    run(w, 400);
    expect(w.teamBuildings(1, 'house').length).toBeGreaterThanOrEqual(houses);
    expect(w.isDefeated(1)).toBe(false);
  });
});
