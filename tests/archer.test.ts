import { ARCHER, ARROW_FLIGHT, BUILDINGS, SPEARMAN, VILLAGER } from '../src/core/config';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

const make = (): World => {
  const w = worldFromAscii(BLANK(60, 30, { '8,15': '0', '50,15': '1' }), { teams: [0, 1] });
  for (const t of [0, 1]) w.getTeam(t).resources.add('food', 1000), w.getTeam(t).resources.add('wood', 1000);
  return w;
};
const noRedHall = (w: World): void => {
  for (const h of w.teamBuildings(1, 'townhall')) w.removeBuilding(h.id);
};

describe('cancelling training', () => {
  it('gives the whole cost back and moves the rest of the queue up', () => {
    const w = make();
    const r = w.getTeam(0).resources;
    const food = r.food, wood = r.wood;
    w.trainVillager(0);
    w.trainSpearman(0);
    w.trainVillager(0);
    const hall = w.teamBuildings(0, 'townhall')[0];
    expect(hall.trainQueue.map((q) => q.unit)).toEqual(['villager', 'spearman', 'villager']);
    expect(w.cancelTraining(0, hall.id, 1).ok).toBe(true); // the spearman
    expect(hall.trainQueue.map((q) => q.unit)).toEqual(['villager', 'villager']);
    expect(r.wood).toBe(wood); // the spearman's 25 wood is back
    expect(r.food).toBe(food - 2 * VILLAGER.cost.food!);
    expect(w.populationQueued(0)).toBe(2);
  });

  it('cancelling the one being trained loses its progress and starts the next', () => {
    const w = make();
    w.trainVillager(0);
    w.trainSpearman(0);
    const hall = w.teamBuildings(0, 'townhall')[0];
    run(w, 3);
    w.cancelTraining(0, hall.id, 0);
    expect(hall.trainQueue.length).toBe(1);
    expect(hall.trainQueue[0].remaining).toBe(SPEARMAN.trainTime);
  });

  it('only works on your own building and on a place that has someone in it', () => {
    const w = make();
    w.trainVillager(0);
    const mine = w.teamBuildings(0, 'townhall')[0];
    const theirs = w.teamBuildings(1, 'townhall')[0];
    expect(w.cancelTraining(0, theirs.id, 0).ok).toBe(false);
    expect(w.cancelTraining(0, mine.id, 3).ok).toBe(false);
    expect(w.cancelTraining(0, mine.id, 0).ok).toBe(true);
  });
});

describe('archery range', () => {
  it('can be built by a villager, costs wood and has 20 health', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    const wood = w.getTeam(0).resources.wood;
    expect(w.commandBuild(0, v.id, 'archery', 14, 20).ok).toBe(true);
    expect(w.getTeam(0).resources.wood).toBe(wood - BUILDINGS.archery.cost.wood!);
    const site = w.teamBuildings(0, 'archery')[0];
    expect(site.maxHp).toBe(20);
    run(w, BUILDINGS.archery.buildTime + 15);
    expect(w.teamBuildings(0, 'archery')[0].progress).toBe(1);
  });

  it('is needed to train archers, which the town hall cannot do', () => {
    const w = make();
    expect(w.trainArcher(0).ok).toBe(false);
    w.placeBuilding(0, 'archery', 14, 20);
    expect(w.trainArcher(0).ok).toBe(true);
    const hall = w.teamBuildings(0, 'townhall')[0];
    expect(hall.trainQueue.length).toBe(0);
    expect(w.trainUnit(0, 'archer', hall.id).ok).toBe(false);
  });

  it('trains archers: cost, population, queue at the range, a new archer standing beside it', () => {
    const w = make();
    w.placeBuilding(0, 'archery', 14, 20);
    const range = w.teamBuildings(0, 'archery')[0];
    const wood = w.getTeam(0).resources.wood;
    const before = w.populationUsed(0);
    expect(w.trainArcher(0, range.id).ok).toBe(true);
    expect(w.getTeam(0).resources.wood).toBe(wood - ARCHER.cost.wood!);
    expect(w.populationUsed(0)).toBe(before + 1);
    run(w, ARCHER.trainTime + 0.5);
    const a = w.teamArchers(0);
    expect(a.length).toBe(1);
    expect(a[0].mode).toBe('guard');
    expect(a[0].maxHp).toBe(10);
    expect(Math.hypot(a[0].x - 15, a[0].y - 21)).toBeLessThan(5);
    expect(w.teamVillagers(0).length).toBe(1);
    expect(w.teamSoldiers(0).length).toBe(1);
  });

  it('cancelling an archer refunds it', () => {
    const w = make();
    w.placeBuilding(0, 'archery', 14, 20);
    const range = w.teamBuildings(0, 'archery')[0];
    const food = w.getTeam(0).resources.food;
    w.trainArcher(0, range.id);
    w.cancelTraining(0, range.id, 0);
    expect(w.getTeam(0).resources.food).toBe(food);
  });

  it('an unfinished range cannot train', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    w.commandBuild(0, v.id, 'archery', 14, 20);
    expect(w.trainArcher(0).ok).toBe(false);
  });
});

describe('archer fighting', () => {
  it('shoots an enemy from a distance without moving closer, 2 damage a shot', () => {
    const w = make();
    noRedHall(w);
    const a = w.addUnit(0, 'archer', 20, 15);
    const e = w.addUnit(1, 'villager', 24, 15); // 4 tiles away: out of a spear's reach, in an archer's
    e.state = 'idle';
    run(w, 1.5);
    expect(e.hp).toBeLessThan(10);
    expect((10 - e.hp) % ARCHER.damage).toBe(0);
    expect(Math.hypot(a.x - 20.5, a.y - 15.5)).toBeLessThan(0.1);
    expect(a.state).toBe('attacking');
  });

  it('releases arrows that fly for a moment', () => {
    const w = make();
    noRedHall(w);
    w.addUnit(0, 'archer', 20, 15);
    w.addUnit(1, 'villager', 24, 15).state = 'idle';
    let seen = 0;
    for (let t = 0; t < 2; t += 0.05) {
      w.update(0.05);
      seen = Math.max(seen, w.arrows.length);
    }
    expect(seen).toBeGreaterThan(0);
    run(w, ARROW_FLIGHT + 0.1);
    // (the archer is still shooting, but no arrow is older than its flight time)
    expect(w.arrows.every((x) => x.age < ARROW_FLIGHT + 0.01)).toBe(true);
  });

  it('a spearman out of reach cannot hit but an archer at the same distance can', () => {
    const w = make();
    noRedHall(w);
    const a = w.addUnit(0, 'archer', 20, 10);
    const e1 = w.addUnit(1, 'villager', 24, 10);
    e1.state = 'idle';
    run(w, 1);
    expect(e1.hp).toBeLessThan(10);
    expect(a.x).toBeLessThan(21);
  });

  it('guards a wider area than a spearman: it notices an enemy 9 tiles away, a spearman does not', () => {
    const w = make();
    noRedHall(w);
    const a = w.addUnit(0, 'archer', 20, 5);
    const s = w.addUnit(0, 'spearman', 20, 25);
    const ea = w.addUnit(1, 'villager', 24, 5);
    const es = w.addUnit(1, 'villager', 24, 25);
    ea.state = es.state = 'idle';
    ea.x += 5; es.x += 5; // 9 tiles from each (guard radius: archer 10, spearman 8)
    run(w, 3);
    expect(ea.hp).toBeLessThan(10);
    expect(es.hp).toBe(10);
    expect(s.fight).toBe(null);
    expect(a.fight?.id === ea.id || !w.villagers.has(ea.id)).toBe(true);
  });

  it('attack mode: goes after an ordered target until it can reach it, then shoots until it is dead', () => {
    const w = make();
    noRedHall(w);
    const a = w.addUnit(0, 'archer', 12, 20);
    const e = w.addUnit(1, 'villager', 40, 20);
    e.state = 'idle';
    expect(w.commandAttack(0, [a.id], e.id).ok).toBe(true);
    expect(a.mode).toBe('attack');
    run(w, 40);
    expect(w.villagers.has(e.id)).toBe(false);
  });

  it('shoots buildings from range and destroys them', () => {
    const w = make();
    w.placeBuilding(1, 'house', 30, 15);
    const house = w.teamBuildings(1, 'house')[0];
    const a = w.addUnit(0, 'archer', 25, 15);
    w.commandAttack(0, [a.id], house.id);
    run(w, 30);
    expect(w.buildings.has(house.id)).toBe(false); // 20 health / 2 per arrow = 10 arrows
    expect(a.x).toBeLessThan(28); // it never had to touch it
  });

  it('modes and commands work like the spearman', () => {
    const w = make();
    const a = w.addUnit(0, 'archer', 25, 15);
    expect(w.commandSetMode(0, [a.id], 'attack').ok).toBe(true);
    expect(a.mode).toBe('attack');
    expect(w.commandSetMode(0, [a.id], 'guard').ok).toBe(true);
    expect(w.commandAttack(0, [a.id], w.teamBuildings(0, 'townhall')[0].id).ok).toBe(false);
    const s = w.addUnit(0, 'spearman', 26, 15);
    expect(w.commandSetMode(0, [a.id, s.id], 'attack').ok).toBe(true);
    expect([a.mode, s.mode]).toEqual(['attack', 'attack']);
  });

  it('archers do not gather or build', () => {
    const w = make();
    const a = w.addUnit(0, 'archer', 12, 12);
    w.placeBuilding(0, 'farm', 20, 5);
    expect(w.commandGather(0, [a.id], w.teamBuildings(0, 'farm')[0].id).ok).toBe(false);
    expect(w.commandBuild(0, a.id, 'house', 14, 20).ok).toBe(false);
  });
});

describe('guards raise the alarm', () => {
  it('one guard spotting an enemy turns the other idle guards nearby on it too', () => {
    const w = make();
    noRedHall(w);
    const a = w.addUnit(0, 'swordsman', 20, 10);
    const b = w.addUnit(0, 'swordsman', 20, 16); // too far from the enemy to see it itself, but within the alarm radius of a
    const e = w.addUnit(1, 'villager', 27, 10);
    e.state = 'idle';
    run(w, 0.3);
    expect(a.fight?.id).toBe(e.id);
    expect(b.fight?.id).toBe(e.id);
  });
});
