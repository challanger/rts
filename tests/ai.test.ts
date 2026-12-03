import { AI, EconomyController } from '../src/core/ai';
import { BUILDINGS } from '../src/core/config';
import { isComplete } from '../src/core/entities';
import { distToRect } from '../src/core/geometry';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

/** Red (team 1) in the middle with trees, stone, gold and berries around; blue (team 0) far away in a corner. */
const map = () =>
  BLANK(70, 60, {
    '3,3': '0',
    '35,30': '1',
    // near the red town hall
    '40,26': 'T', '41,26': 'T', '42,27': 'T', '40,33': 'T', '41,34': 'T', '30,26': 'T', '29,27': 'T', '30,34': 'T',
    '28,30': 'S', '28,31': 'S', '27,33': 'S', '28,34': 'S', '42,31': 'G', '42,32': 'G', '43,34': 'G', '42,35': 'G', '36,25': 'B', '37,25': 'B', '33,24': 'B', '34,24': 'B', '38,24': 'B',
    // far away
    '65,50': 'T', '66,50': 'T', '65,51': 'T',
  });

const make = (): World => {
  const w = worldFromAscii(map(), { teams: [0, 1] });
  for (const r of w.resources.values()) r.amount *= 30; // plenty of everything, so nothing runs out during a test
  w.setController(1, new EconomyController());
  return w;
};
const red = (w: World) => w.teamVillagers(1);
const hallOf = (w: World) => w.teamBuildings(1, 'townhall')[0];

describe('computer player: opening', () => {
  it('trains villagers to fill the population cap straight away', () => {
    const w = make();
    run(w, 1);
    expect(w.populationUsed(1)).toBe(w.populationCap(1)); // 1 villager + 2 queued + 2 sentries queued = 5/5
    run(w, 40);
    expect(red(w).length).toBe(3);
    expect(w.teamSpearmen(1).length).toBe(2);
  });

  it('two villagers build two houses and two farms', () => {
    const w = make();
    run(w, 100);
    const houses = w.teamBuildings(1, 'house');
    const farms = w.teamBuildings(1, 'farm');
    expect(houses.length).toBe(2);
    expect(farms.length).toBe(2);
    expect(houses.every(isComplete) && farms.every(isComplete)).toBe(true);
    expect(w.populationCap(1)).toBe(BUILDINGS.townhall.population + 10);
  });

  it('keeps the new buildings clear of the town hall and of each other', () => {
    const w = make();
    run(w, 100);
    const hall = hallOf(w);
    for (const b of [...w.teamBuildings(1, 'house'), ...w.teamBuildings(1, 'farm')]) {
      expect(distToRect(b.x, b.y, hall)).toBeGreaterThanOrEqual(3);
    }
  });

  it('trains more villagers once the houses are finished', () => {
    const w = make();
    run(w, 40);
    expect(red(w).length).toBe(3); // capped until the houses exist
    run(w, 400);
    expect(w.populationCap(1)).toBeGreaterThanOrEqual(15); // the faster economy keeps putting houses up
    expect(red(w).length).toBeGreaterThan(5);
    expect(w.populationUsed(1)).toBeLessThanOrEqual(w.populationCap(1));
  });

  it('puts everyone else to work gathering', () => {
    const w = make();
    run(w, 60);
    const kinds = new Set(red(w).map((v) => v.targetKind));
    expect(kinds.has('tree')).toBe(true);
    const stock = w.getTeam(1).resources;
    run(w, 120);
    expect(stock.wood + stock.stone + stock.gold).toBeGreaterThan(0);
    expect(w.getTeam(1).gathered.wood + w.getTeam(1).gathered.stone + w.getTeam(1).gathered.gold + w.getTeam(1).gathered.food).toBeGreaterThan(0);
  });
});

describe('computer player: gathering', () => {
  it('stays near the town hall while there is something to gather there', () => {
    const w = make();
    const hall = hallOf(w);
    for (let t = 0; t < 120; t += 1) {
      run(w, 1);
      for (const v of red(w)) {
        const g = w.getGatherable(v.targetId);
        if (g && v.state !== 'idle') expect(distToRect(g.x, g.y, hall)).toBeLessThanOrEqual(AI.localRadius + 8);
      }
    }
  });

  it('branches out to far resources once the local ones are gone', () => {
    const w = make();
    run(w, 5);
    const hall = hallOf(w);
    for (const r of [...w.resources.values()]) if (distToRect(r.x, r.y, hall) <= AI.localRadius) w.removeDepleted(r);
    run(w, 30);
    const far = red(w).filter((v) => {
      const g = w.getGatherable(v.targetId);
      return g && distToRect(g.x, g.y, hall) > AI.localRadius;
    });
    expect(far.length).toBeGreaterThan(0);
  });

  it('sticks with a task until the resource runs out', () => {
    const w = make();
    run(w, 60);
    const before = new Map(red(w).filter((v) => v.targetKind === 'tree').map((v) => [v.id, v.targetKind]));
    expect(before.size).toBeGreaterThan(0);
    run(w, 5);
    for (const [id, kind] of before) {
      const v = w.villagers.get(id)!;
      expect(v.targetKind === kind || v.state === 'idle' || v.targetKind === null).toBe(true);
    }
  });

  it('gives an idle villager a new task straight away', () => {
    const w = make();
    run(w, 60);
    const v = red(w).find((x) => x.state !== 'idle' && x.targetKind === 'tree')!;
    w.commandMove(1, [v.id], { x: v.x - 3 < 0 ? 1 : Math.floor(v.x) - 3, y: Math.floor(v.y) });
    run(w, 4); // arrives and becomes idle, the controller then reassigns it
    run(w, 1);
    expect(w.villagers.get(v.id)!.state).not.toBe('idle');
  });

  it('moves a worker onto a resource that is running low', () => {
    const w = make();
    run(w, 60);
    const stock = w.getTeam(1).resources;
    // everyone on wood, plenty of everything but stone
    for (const v of red(w)) w.commandGather(1, [v.id], [...w.resources.values()].find((r) => r.kind === 'tree')!.id);
    stock.wood = 800; stock.gold = 800; stock.food = 800; stock.stone = 0;
    run(w, 12);
    const stoneWorkers = red(w).filter((v) => v.targetKind === 'stone');
    expect(stoneWorkers.length).toBeGreaterThan(0);
  });

  it('does not move workers off a resource that is still there when nothing is short', () => {
    const w = make();
    run(w, 60);
    const stock = w.getTeam(1).resources;
    stock.wood = 800; stock.gold = 800; stock.food = 800; stock.stone = 800;
    const before = red(w).filter((v) => v.targetId !== null && v.state !== 'idle' && !!w.getGatherable(v.targetId)).map((v) => ({ id: v.id, target: v.targetId!, kind: v.targetKind }));
    run(w, 10);
    for (const b of before) {
      const stillThere = (w.getGatherable(b.target)?.amount ?? 0) > 0;
      const st = w.villagers.get(b.id)!.state;
      if (stillThere && st !== 'toBuild' && st !== 'building') expect(w.villagers.get(b.id)!.targetKind).toBe(b.kind); // (a builder drafted for the new houses is not moved off a resource)
    }
  });
});

describe('computer player: a spread of work and tidy building', () => {
  const needOf = (v: { targetKind: string | null }) => (v.targetKind === 'tree' ? 'wood' : v.targetKind === 'stone' ? 'stone' : v.targetKind === 'gold' ? 'gold' : v.targetKind ? 'food' : null);
  const counts = (w: World) => {
    const c = { wood: 0, food: 0, stone: 0, gold: 0 };
    for (const v of red(w)) {
      const n = needOf(v);
      if (n) c[n as keyof typeof c]++;
    }
    return c;
  };

  it('with 5 villagers: the ones that are not building spread over the kinds of resource', () => {
    const w = make();
    for (let t = 0; t < 600 && red(w).length < 5; t++) run(w, 1);
    run(w, 10);
    expect(red(w).length).toBeGreaterThanOrEqual(5);
    const c = counts(w);
    const kinds = [c.wood, c.food, c.stone, c.gold].filter((n) => n >= 1).length;
    expect(kinds).toBeGreaterThanOrEqual(2); // two are on farms and two are the builder crew, so only one is free to spread out
  });

  it('with 8+ villagers: shares stay spread (none is empty, none hogs the workers)', () => {
    const w = make();
    // plenty of food and wood so the houses go up and the population grows quickly
    for (let t = 0; t < 400 && red(w).length < 9; t++) {
      w.getTeam(1).resources.food = Math.max(w.getTeam(1).resources.food, 100);
      run(w, 1);
    }
    run(w, 20);
    const n = red(w).length;
    expect(n).toBeGreaterThanOrEqual(8);
    const c = counts(w);
    const share = Math.floor(n / 4);
    for (const k of ['wood', 'food', 'stone', 'gold'] as const) {
      expect(c[k]).toBeGreaterThanOrEqual(1); // none is left empty
      expect(c[k]).toBeLessThanOrEqual(share + 3); // and the shares lean towards what is short (stock fills faster with bigger loads)
    }
  });

  it('groups the houses together and the farms together, in different areas', () => {
    const w = make();
    run(w, 120);
    const houses = w.teamBuildings(1, 'house');
    const farms = w.teamBuildings(1, 'farm');
    expect(houses.length).toBe(2);
    expect(farms.length).toBe(2);
    const mid = (bs: typeof houses) => ({ x: bs.reduce((n, b) => n + b.x + b.w / 2, 0) / bs.length, y: bs.reduce((n, b) => n + b.y + b.h / 2, 0) / bs.length });
    const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    expect(apart({ x: houses[0].x, y: houses[0].y }, { x: houses[1].x, y: houses[1].y })).toBeLessThanOrEqual(4); // the two houses are neighbours
    expect(apart({ x: farms[0].x, y: farms[0].y }, { x: farms[1].x, y: farms[1].y })).toBeLessThanOrEqual(5); // so are the farms
    expect(apart(mid(houses), mid(farms))).toBeGreaterThanOrEqual(5); // but the two groups are separate
  });
});
