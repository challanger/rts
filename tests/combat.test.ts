import { BUILDINGS, SPEARMAN, VILLAGER } from '../src/core/config';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

/** Team 0 (blue) at the left, team 1 (red) at the right, plenty of room between. */
const make = (): World => {
  const w = worldFromAscii(BLANK(60, 30, { '8,15': '0', '50,15': '1' }), { teams: [0, 1] });
  for (const t of [0, 1]) w.getTeam(t).resources.add('food', 1000), w.getTeam(t).resources.add('wood', 1000);
  return w;
};

/** Red villagers normally run home when hit; with no town hall to run to they stand their ground (for focused tests). */
const noRedHall = (w: World): void => {
  for (const h of w.teamBuildings(1, 'townhall')) w.removeBuilding(h.id);
};

describe('health', () => {
  it('buildings have 20 health, the town hall 40', () => {
    const w = make();
    const hall = w.teamBuildings(0, 'townhall')[0];
    expect([hall.hp, hall.maxHp]).toEqual([40, 40]);
    w.placeBuilding(0, 'house', 20, 5);
    w.placeBuilding(0, 'farm', 24, 5);
    for (const b of w.teamBuildings(0)) if (b.type !== 'townhall') expect([b.hp, b.maxHp]).toEqual([20, 20]);
    expect(BUILDINGS.townhall.maxHp).toBe(40);
  });

  it('people have 10 health', () => {
    const w = make();
    expect(w.teamVillagers(0)[0].maxHp).toBe(VILLAGER.maxHp);
    expect(w.addUnit(0, 'spearman', 12, 12).maxHp).toBe(10);
  });

  it('a building is destroyed at 0 or below, and a person dies at 0 or below', () => {
    const w = make();
    w.placeBuilding(1, 'house', 40, 5);
    const house = w.teamBuildings(1, 'house')[0];
    w.applyDamage(house.id, 19);
    expect(house.hp).toBe(1);
    expect(w.buildings.has(house.id)).toBe(true);
    w.applyDamage(house.id, 5); // below zero
    expect(w.buildings.has(house.id)).toBe(false);
    const p = w.addUnit(1, 'spearman', 45, 20);
    w.applyDamage(p.id, 10);
    expect(w.villagers.has(p.id)).toBe(false);
  });

  it('a destroyed building frees its ground and its builder', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    w.getTeam(0).resources.add('wood', 100);
    expect(w.commandBuild(0, v.id, 'house', 14, 20).ok).toBe(true);
    const site = w.teamBuildings(0, 'house')[0];
    w.applyDamage(site.id, 99);
    run(w, 0.2);
    expect(v.state).toBe('idle');
    expect(w.isWalkable(14, 20)).toBe(true);
  });
});

describe('spearman training', () => {
  it('is trained at the town hall, costs resources and counts towards the population', () => {
    const w = make();
    const before = w.populationUsed(0);
    const food = w.getTeam(0).resources.food;
    expect(w.trainSpearman(0).ok).toBe(true);
    expect(w.getTeam(0).resources.food).toBe(food - SPEARMAN.cost.food!);
    expect(w.populationUsed(0)).toBe(before + 1);
    run(w, SPEARMAN.trainTime + 0.5);
    expect(w.teamSpearmen(0).length).toBe(1);
    expect(w.teamUnits(0).length).toBe(2);
    expect(w.populationUsed(0)).toBe(before + 1);
    expect(w.teamVillagers(0).length).toBe(1); // spearmen are not villagers
  });

  it('is refused when the population is full', () => {
    const w = make();
    for (let i = 0; i < 4; i++) w.addUnit(0, 'spearman', 12 + i, 12);
    expect(w.populationUsed(0)).toBe(5);
    expect(w.trainSpearman(0).ok).toBe(false);
  });

  it('starts in guard mode', () => {
    const w = make();
    expect(w.addUnit(0, 'spearman', 12, 12).mode).toBe('guard');
  });

  it('spearmen do not gather or build', () => {
    const w = make();
    w.resources.size; // map has no nodes; use a farm to check the refusal path
    const s = w.addUnit(0, 'spearman', 12, 12);
    w.placeBuilding(0, 'farm', 20, 5);
    expect(w.commandGather(0, [s.id], w.teamBuildings(0, 'farm')[0].id).ok).toBe(false);
    expect(w.commandBuild(0, s.id, 'house', 14, 20).ok).toBe(false);
  });
});

describe('guard mode', () => {
  it('attacks an enemy that comes close, for 3 damage a hit', () => {
    const w = make();
    const s = w.addUnit(0, 'spearman', 25, 15);
    const e = w.addUnit(1, 'villager', 27, 15);
    e.state = 'idle';
    w.applyDamage = w.applyDamage.bind(w);
    run(w, 1.4);
    expect(e.hp).toBeLessThan(10);
    expect(e.hp % 3 === 1 || e.hp === 7).toBe(true);
    expect(s.fight?.id).toBe(e.id);
  });

  it('ignores enemies that are far away', () => {
    const w = make();
    const s = w.addUnit(0, 'spearman', 25, 15);
    const e = w.addUnit(1, 'spearman', 33, 15);
    run(w, 5);
    expect(s.fight).toBe(null);
    expect(e.hp).toBe(10);
    expect([s.x, s.y]).toEqual([25.5, 15.5]);
  });

  it('kills a villager in four hits (10 health, 3 damage)', () => {
    const w = make();
    noRedHall(w);
    const s = w.addUnit(0, 'spearman', 25, 15);
    const e = w.addUnit(1, 'villager', 26, 15);
    const hits: number[] = [];
    let last = e.hp;
    for (let t = 0; t < 8 && w.villagers.has(e.id); t += 0.05) {
      w.update(0.05);
      if (e.hp < last) hits.push(last - e.hp), (last = e.hp);
    }
    expect(w.villagers.has(e.id)).toBe(false);
    expect(hits).toEqual([3, 3, 3, 3]);
    run(w, 0.2); // the fourth hit (10 -> 7 -> 4 -> 1 -> -2) kills
    expect(s.fight).toBe(null);
  });

  it('chases a short way, then breaks off and goes back to its post when the enemy gets away', () => {
    const w = make();
    const s = w.addUnit(0, 'spearman', 25, 15);
    const e = w.addUnit(1, 'spearman', 28, 15);
    e.mode = 'guard';
    // the enemy is only passing: it was ordered away, faster than a spearman could keep up
    w.commandMove(1, [e.id], { x: 55, y: 15 });
    const startX = s.x;
    let furthest = 0;
    for (let t = 0; t < 12; t += 0.1) {
      w.update(0.1);
      furthest = Math.max(furthest, Math.abs(s.x - startX));
    }
    expect(furthest).toBeLessThan(SPEARMAN.leash + 1);
    expect(s.fight).toBe(null);
    run(w, 10);
    expect(Math.abs(s.x - startX)).toBeLessThan(1.6); // back at its post
    expect(s.mode).toBe('guard');
  });

  it('focuses on one target at a time', () => {
    const w = make();
    noRedHall(w);
    const s = w.addUnit(0, 'spearman', 25, 15);
    const a = w.addUnit(1, 'villager', 27, 14);
    const b = w.addUnit(1, 'villager', 27, 16);
    a.state = b.state = 'idle';
    run(w, 1.6);
    const first = s.fight!.id;
    run(w, 3);
    // one of them took all the hits; the other was never touched
    const hurt = [a, b].filter((u) => u.hp < 10);
    expect(hurt.length).toBe(1);
    expect(hurt[0].id).toBe(first);
  });
});

describe('attack mode', () => {
  it('switching modes: attack, then back to guard', () => {
    const w = make();
    const s = w.addUnit(0, 'spearman', 25, 15);
    expect(w.commandSetMode(0, [s.id], 'attack').ok).toBe(true);
    expect(s.mode).toBe('attack');
    w.commandSetMode(0, [s.id], 'guard');
    expect(s.mode).toBe('guard');
    expect(w.commandSetMode(0, [w.teamVillagers(0)[0].id], 'attack').ok).toBe(false);
  });

  it('pursues the ordered enemy all the way until it is dead', () => {
    const w = make();
    const s = w.addUnit(0, 'spearman', 12, 20);
    const e = w.addUnit(1, 'villager', 45, 20);
    expect(w.commandAttack(0, [s.id], e.id).ok).toBe(true);
    expect(s.mode).toBe('attack');
    run(w, 40);
    expect(w.villagers.has(e.id)).toBe(false);
    expect(w.villagers.has(s.id)).toBe(true);
  });

  it('attacks an enemy that gets close even without an order', () => {
    const w = make();
    noRedHall(w);
    const s = w.addUnit(0, 'spearman', 25, 15);
    w.commandSetMode(0, [s.id], 'attack');
    const e = w.addUnit(1, 'villager', 29, 15);
    e.state = 'idle';
    run(w, 6);
    expect(w.villagers.has(e.id)).toBe(false);
  });

  it('keeps fighting until one of them dies', () => {
    const w = make();
    const a = w.addUnit(0, 'spearman', 25, 15);
    const b = w.addUnit(1, 'spearman', 27, 15);
    w.commandAttack(0, [a.id], b.id);
    w.commandAttack(1, [b.id], a.id);
    run(w, 15);
    expect(w.villagers.has(a.id) !== w.villagers.has(b.id)).toBe(true); // exactly one is left
  });

  it('destroys an enemy building and then stops', () => {
    const w = make();
    w.placeBuilding(1, 'house', 30, 15);
    const house = w.teamBuildings(1, 'house')[0];
    const s = w.addUnit(0, 'spearman', 25, 15);
    w.commandAttack(0, [s.id], house.id);
    run(w, 20);
    expect(w.buildings.has(house.id)).toBe(false); // 20 health / 3 per hit = 7 hits
    expect(s.fight).toBe(null);
    expect(s.state).toBe('idle');
  });

  it('a town hall takes 14 hits', () => {
    const w = make();
    const hall = w.teamBuildings(1, 'townhall')[0];
    const s = w.addUnit(0, 'spearman', 44, 15);
    w.commandAttack(0, [s.id], hall.id);
    run(w, 8);
    expect(hall.hp).toBeLessThan(40);
    expect(w.buildings.has(hall.id)).toBe(true);
    run(w, 25);
    expect(w.buildings.has(hall.id)).toBe(false);
  });

  it("can't attack your own, and only spearmen take attack orders", () => {
    const w = make();
    const s = w.addUnit(0, 'spearman', 25, 15);
    const mine = w.teamBuildings(0, 'townhall')[0];
    expect(w.commandAttack(0, [s.id], mine.id).ok).toBe(false);
    const enemy = w.teamBuildings(1, 'townhall')[0];
    expect(w.commandAttack(0, [w.teamVillagers(0)[0].id], enemy.id).ok).toBe(false);
  });
});

describe('villagers under attack', () => {
  it('run for the town hall when hit', () => {
    const w = make();
    const e = w.addUnit(1, 'villager', 40, 15);
    w.applyDamage(e.id, 3);
    expect(e.state).toBe('fleeing');
    expect(e.hp).toBe(7);
  });

  it('a hit spearman hits back', () => {
    const w = make();
    const a = w.addUnit(0, 'spearman', 25, 15);
    const b = w.addUnit(1, 'spearman', 33, 15); // out of guard range
    w.applyDamage(a.id, 3, b);
    expect(a.fight?.id).toBe(b.id);
  });
});

describe('attack mode: buildings once the people are dealt with', () => {
  const setup = () => {
    const w = make();
    noRedHall(w);
    w.placeBuilding(1, 'house', 30, 14);
    const house = w.teamBuildings(1, 'house')[0];
    const s = w.addUnit(0, 'spearman', 27, 15);
    return { w, house, s };
  };

  it('fights the enemy people in range first, then goes for a building in range', () => {
    const { w, house, s } = setup();
    const e = w.addUnit(1, 'villager', 28, 18);
    w.commandSetMode(0, [s.id], 'attack');
    let villagerDiedFirst = false;
    for (let i = 0; i < 600 && w.buildings.has(house.id); i++) {
      run(w, 0.1);
      if (!w.villagers.has(e.id) && house.hp === house.maxHp) villagerDiedFirst = true;
    }
    expect(w.villagers.has(e.id)).toBe(false);
    expect(villagerDiedFirst).toBe(true);
    expect(w.buildings.has(house.id)).toBe(false); // and the building went down too
  });

  it('a guard leaves buildings alone', () => {
    const { w, house } = setup();
    run(w, 30);
    expect(house.hp).toBe(house.maxHp);
  });

  it('an attacker ignores walls and gates', () => {
    const w = make();
    noRedHall(w);
    w.placeBuilding(1, 'wall', 30, 14);
    const wall = w.teamBuildings(1, 'wall')[0];
    const s = w.addUnit(0, 'spearman', 28, 14);
    w.commandSetMode(0, [s.id], 'attack');
    run(w, 20);
    expect(wall.hp).toBe(wall.maxHp);
  });

  it('turns on an enemy person who shows up while it is working on a building', () => {
    const { w, house, s } = setup();
    w.commandSetMode(0, [s.id], 'attack');
    run(w, 1);
    expect(s.fight?.id).toBe(house.id);
    const e = w.addUnit(1, 'villager', 28, 16);
    run(w, 0.5);
    expect(s.fight?.id).toBe(e.id);
  });
});
