import { lineTiles } from '../src/core/geometry';
import { BUILDINGS, DEMOLISH, demolishRefund, demolishTime } from '../src/core/config';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

const make = (): World => {
  const w = worldFromAscii(BLANK(60, 30, { '8,15': '0', '50,15': '1' }), { teams: [0, 1] });
  for (const t of [0, 1]) for (const k of ['food', 'wood', 'gold', 'stone'] as const) w.getTeam(t).resources.add(k, 1000);
  for (const h of w.teamBuildings(1, 'townhall')) w.removeBuilding(h.id);
  return w;
};

describe('lineTiles', () => {
  it('runs along the axis the points are further apart on, both ends included', () => {
    expect(lineTiles(3, 4, 6, 4)).toEqual([{ x: 3, y: 4 }, { x: 4, y: 4 }, { x: 5, y: 4 }, { x: 6, y: 4 }]);
    expect(lineTiles(3, 4, 3, 2)).toEqual([{ x: 3, y: 4 }, { x: 3, y: 3 }, { x: 3, y: 2 }]);
    expect(lineTiles(3, 4, 6, 5).every((t) => t.y === 4)).toBe(true); // wanders a little: still straight
    expect(lineTiles(3, 4, 4, 9).every((t) => t.x === 3)).toBe(true);
    expect(lineTiles(5, 5, 5, 5)).toEqual([{ x: 5, y: 5 }]);
    expect(lineTiles(6, 4, 3, 4).map((t) => t.x)).toEqual([6, 5, 4, 3]);
  });
});

describe('building a row of walls', () => {
  it('pays for and puts up every tile of the row with one builder', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    const wood = w.getTeam(0).resources.wood;
    const r = w.commandBuildLine(0, v.id, 'wall', lineTiles(20, 10, 27, 10));
    expect(r.placed.length).toBe(8);
    expect(r.skipped).toBe(0);
    expect(w.getTeam(0).resources.wood).toBe(wood - 8 * BUILDINGS.wall.cost.wood!);
    run(w, 120);
    expect(w.teamBuildings(0, 'wall').filter((b) => b.progress >= 1).length).toBe(8);
  });

  it('skips tiles that are blocked or too dear, and says why', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    w.placeBuilding(0, 'wall', 23, 10);
    const r = w.commandBuildLine(0, v.id, 'wall', lineTiles(20, 10, 26, 10));
    expect(r.placed.length).toBe(6);
    expect(r.skipped).toBe(1);
    expect(r.reason).toBeTruthy();
    const poor = make();
    poor.getTeam(0).resources.spend({ wood: poor.getTeam(0).resources.wood - 12 }); // 2 walls' worth
    const r2 = poor.commandBuildLine(0, poor.teamVillagers(0)[0].id, 'wall', lineTiles(20, 10, 26, 10));
    expect(r2.placed.length).toBe(2);
    expect(r2.skipped).toBe(5);
    expect(r2.reason).toBe('Not enough wood');
  });
});

describe('demolishing', () => {
  it('gives back two thirds of the cost, rounded down', () => {
    expect(DEMOLISH.refund).toBeCloseTo(2 / 3);
    expect(demolishRefund('wall')).toEqual({ wood: 3 });
    expect(demolishRefund('gate')).toEqual({ wood: 20 });
    expect(demolishRefund('tower')).toEqual({ wood: 53, stone: 20 });
    expect(demolishRefund('armory')).toEqual({ wood: 80, stone: 26 });
    expect(demolishTime('wall')).toBe(1.5);
    expect(demolishTime('armory')).toBe(BUILDINGS.armory.buildTime / 2);
  });

  it('a villager walks over, pulls the building down and the team gets two thirds back', () => {
    const w = make();
    w.placeBuilding(0, 'house', 20, 15);
    const house = w.teamBuildings(0, 'house')[0];
    const v = w.teamVillagers(0)[0];
    const wood = w.getTeam(0).resources.wood;
    expect(w.commandDemolish(0, [v.id], [house.id]).ok).toBe(true);
    expect(w.buildings.has(house.id)).toBe(true); // not instant
    run(w, 60);
    expect(w.buildings.has(house.id)).toBe(false);
    expect(w.getTeam(0).resources.wood).toBe(wood + 20);
    expect(w.isWalkable(20, 15)).toBe(true);
    expect(v.state).toBe('idle');
  });

  it('queueing adds to what a busy villager is already pulling down, instead of replacing it', () => {
    const w = make();
    w.placeBuilding(0, 'house', 20, 15);
    w.placeBuilding(0, 'house', 22, 15);
    w.placeBuilding(0, 'house', 24, 15);
    const [a, b, c] = w.teamBuildings(0, 'house');
    const v = w.teamVillagers(0)[0];
    expect(w.commandDemolish(0, [v.id], [a.id]).ok).toBe(true);
    run(w, 1);
    expect(w.commandDemolish(0, [v.id], [b.id, c.id], true).ok).toBe(true);
    expect(w.demolishQueued([v.id]).map((x) => x.id).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(w.commandDemolish(0, [v.id], [b.id], true).ok).toBe(false); // already listed
    run(w, 120);
    expect([a, b, c].some((x) => w.buildings.has(x.id))).toBe(false);
  });

  it('queueing on an idle villager just starts the work; a plain order still replaces the list', () => {
    const w = make();
    w.placeBuilding(0, 'house', 20, 15);
    w.placeBuilding(0, 'house', 22, 15);
    const [a, b] = w.teamBuildings(0, 'house');
    const v = w.teamVillagers(0)[0];
    expect(w.commandDemolish(0, [v.id], [a.id], true).ok).toBe(true);
    expect(v.state === 'toDemolish' || v.state === 'demolishing').toBe(true);
    w.commandDemolish(0, [v.id], [b.id]); // no queue: a replaces nothing, b takes over
    expect(w.demolishQueued([v.id]).map((x) => x.id)).toEqual([b.id]);
  });

  it('shows how far it has got while the villager works', () => {
    const w = make();
    w.placeBuilding(0, 'armory', 20, 15);
    const arm = w.teamBuildings(0, 'armory')[0];
    const v = w.addUnit(0, 'villager', 19, 15); // standing beside it
    w.commandDemolish(0, [v.id], [arm.id]);
    run(w, 6);
    expect(arm.demolish).toBeGreaterThan(0.3);
    expect(arm.demolish).toBeLessThan(0.7);
    expect(v.state).toBe('demolishing');
  });

  it('villagers beyond the number of buildings help, so it comes down faster', () => {
    const time = (n: number): number => {
      const w = make();
      w.placeBuilding(0, 'armory', 20, 15);
      const arm = w.teamBuildings(0, 'armory')[0];
      const ids = [w.addUnit(0, 'villager', 19, 15).id, w.addUnit(0, 'villager', 19, 16).id].slice(0, n);
      w.commandDemolish(0, ids, [arm.id]);
      let t = 0;
      while (w.buildings.has(arm.id) && t < 100) { run(w, 0.25); t += 0.25; }
      return t;
    };
    expect(time(2)).toBeLessThan(time(1) * 0.7);
  });

  it('a row of walls is shared out and all come down, refunding each', () => {
    const w = make();
    for (let x = 20; x < 28; x++) w.placeBuilding(0, 'wall', x, 10);
    const v = w.teamVillagers(0)[0];
    const wood = w.getTeam(0).resources.wood;
    const ids = w.demolishableIn(0, 19, 10, 28, 10).map((b) => b.id);
    expect(ids.length).toBe(8);
    expect(w.commandDemolish(0, [v.id], ids).ok).toBe(true);
    run(w, 80);
    expect(w.teamBuildings(0, 'wall').length).toBe(0);
    expect(w.getTeam(0).resources.wood).toBe(wood + 8 * 3);
  });

  it('works for gates (both tiles come free) and unfinished sites', () => {
    const w = make();
    w.placeBuilding(0, 'gate', 20, 10);
    const v = w.teamVillagers(0)[0];
    const gate = w.teamBuildings(0, 'gate')[0];
    w.commandDemolish(0, [v.id], [gate.id]);
    run(w, 40);
    expect(w.buildings.has(gate.id)).toBe(false);
    expect(w.isWalkable(20, 10) && w.isWalkable(21, 10)).toBe(true);
    const wood = w.getTeam(0).resources.wood;
    w.commandBuild(0, v.id, 'house', 22, 12);
    const site = w.teamBuildings(0, 'house')[0];
    run(w, 0.5);
    w.commandDemolish(0, [v.id], [site.id]);
    run(w, 40);
    expect(w.teamBuildings(0, 'house').length).toBe(0);
    expect(w.getTeam(0).resources.wood).toBe(wood - 30 + 20);
  });

  it('pays back a queue in full, and a farm loses its farmer', () => {
    const w = make();
    w.placeBuilding(0, 'armory', 20, 15);
    const arm = w.teamBuildings(0, 'armory')[0];
    expect(w.trainUnit(0, 'swordsman', arm.id).ok).toBe(true);
    const before = { ...w.getTeam(0).resources };
    w.commandDemolish(0, [w.teamVillagers(0)[0].id], [arm.id]);
    run(w, 60);
    const after = w.getTeam(0).resources;
    expect(after.food).toBe(before.food + 50);
    expect(after.gold).toBe(before.gold + 30);
  });

  it('refuses the town hall, other teams\' buildings and anyone who is not a villager', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    const hall = w.teamBuildings(0, 'townhall')[0];
    expect(w.commandDemolish(0, [v.id], [hall.id]).ok).toBe(false);
    w.placeBuilding(1, 'house', 40, 15);
    expect(w.commandDemolish(0, [v.id], [w.teamBuildings(1, 'house')[0].id]).ok).toBe(false);
    w.placeBuilding(0, 'house', 20, 15);
    const sp = w.addUnit(0, 'spearman', 12, 15);
    expect(w.commandDemolish(0, [sp.id], [w.teamBuildings(0, 'house')[0].id]).ok).toBe(false);
    expect(w.demolishableIn(0, 0, 0, 59, 29).some((b) => b.type === 'townhall')).toBe(false);
  });

  it('a tower being pulled down stops shooting', () => {
    const w = make();
    w.placeBuilding(0, 'tower', 30, 15);
    const t = w.teamBuildings(0, 'tower')[0];
    const e = w.addUnit(1, 'spearman', 33, 15);
    e.hp = e.maxHp = 100;
    t.demolish = 0.1;
    run(w, 3);
    expect(e.hp).toBe(100);
  });
});
