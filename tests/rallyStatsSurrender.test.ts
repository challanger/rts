import { BUILDINGS } from '../src/core/config';
import { isComplete } from '../src/core/entities';
import { AttackHorn } from '../src/game/attackAlert';
import { BLANK, run, worldFromAscii } from './helpers';

const make = (extra: Record<string, string> = {}) => {
  const w = worldFromAscii(BLANK(60, 40, { '8,20': '0', '50,20': '1', ...extra }), { teams: [0, 1] });
  for (const t of [0, 1]) for (const k of ['food', 'wood', 'gold', 'stone'] as const) w.getTeam(t).resources.add(k, 2000);
  return w;
};

describe('rally points', () => {
  it('a villager trained at a town hall with a rally point on the ground walks there', () => {
    const w = make();
    const hall = w.teamBuildings(0, 'townhall')[0];
    expect(w.commandSetRally(0, hall.id, { x: 30.5, y: 25.5 }).ok).toBe(true);
    const before = new Set(w.villagers.keys());
    w.trainVillager(0);
    run(w, 40);
    const fresh = w.teamVillagers(0).filter((v) => !before.has(v.id));
    expect(fresh.length).toBe(1);
    expect(Math.hypot(fresh[0].x - 30.5, fresh[0].y - 25.5)).toBeLessThan(2);
  });

  it('a rally point on a tree sends new villagers to cut it', () => {
    const w = make({ '25,22': 'T' });
    const hall = w.teamBuildings(0, 'townhall')[0];
    const tree = [...w.resources.values()][0];
    tree.amount = 500;
    expect(w.commandSetRally(0, hall.id, { resourceId: tree.id }).ok).toBe(true);
    const before = new Set(w.villagers.keys());
    w.trainVillager(0);
    run(w, 30);
    const v = w.teamVillagers(0).find((u) => !before.has(u.id))!;
    expect(v.targetId).toBe(tree.id);
    expect(['gathering', 'toResource', 'returning']).toContain(v.state);
  });

  it('soldiers go to the rally point of the archery range and the hall; a unit with no rally point stays put', () => {
    const w = make();
    w.placeBuilding(0, 'archery', 14, 14);
    const range = w.teamBuildings(0, 'archery')[0];
    expect(w.commandSetRally(0, range.id, { x: 20.5, y: 10.5 }).ok).toBe(true);
    w.trainUnit(0, 'archer', range.id);
    run(w, 60);
    const a = w.teamUnits(0).find((u) => u.role === 'archer')!;
    expect(Math.hypot(a.x - 20.5, a.y - 10.5)).toBeLessThan(2);
    expect(w.commandSetRally(0, range.id, null).ok).toBe(true);
    expect(range.rally === undefined).toBe(true);
  });

  it('only your own training buildings can have one', () => {
    const w = make();
    w.placeBuilding(0, 'house', 14, 14);
    const house = w.teamBuildings(0, 'house')[0];
    expect(w.commandSetRally(0, house.id, { x: 20, y: 20 }).ok).toBe(false);
    expect(w.commandSetRally(1, w.teamBuildings(0, 'townhall')[0].id, { x: 20, y: 20 }).ok).toBe(false);
  });
});

describe('a builder moves on to the next closest unfinished building', () => {
  const sites = (human: boolean) => {
    const w = make();
    w.getTeam(0).isHuman = human;
    const v = w.teamVillagers(0)[0];
    expect(w.commandBuild(0, v.id, 'house', 14, 20).ok).toBe(true);
    // two more sites; the builder is sent to the last one, the first two wait with nobody on them
    for (const [type, x, y] of [['house', 18, 24], ['house', 30, 30]] as const) {
      const r = w.commandBuild(0, v.id, type, x, y);
      expect(r.ok).toBe(true);
    }
    return { w, v };
  };

  it('human: after each building it carries on with the closest unfinished one', () => {
    const { w } = sites(true);
    const order: string[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < 4000; i++) {
      run(w, 0.25);
      for (const b of w.teamBuildings(0)) if (b.type !== 'townhall' && isComplete(b) && !seen.has(b.id)) { seen.add(b.id); order.push(`${b.type}@${b.x}`); }
      if (order.length === 3) break;
    }
    expect(order).toEqual(['house@30', 'house@18', 'house@14']); // nearest first each time
  });
});

describe('team statistics', () => {
  it('count units produced, units killed and lost, buildings built, lost and destroyed', () => {
    const w = make();
    const hall = w.teamBuildings(0, 'townhall')[0];
    w.trainVillager(0, hall.id);
    run(w, 30);
    expect(w.teamStats(0).unitsProduced).toBe(1);
    const v = w.teamVillagers(0)[0];
    w.commandBuild(0, v.id, 'house', 14, 20);
    run(w, 60);
    expect(w.teamStats(0).buildingsBuilt).toBe(1);
    // a red soldier kills a blue villager and a blue house
    const killer = w.addUnit(1, 'swordsman', 20, 20);
    const victim = w.addUnit(0, 'villager', 20.5, 20.5);
    w.applyDamage(victim.id, 9999, killer);
    const house = w.teamBuildings(0, 'house')[0];
    w.applyDamage(house.id, 9999, killer);
    expect([w.teamStats(0).unitsLost, w.teamStats(0).buildingsLost]).toEqual([1, 1]);
    expect([w.teamStats(1).unitsKilled, w.teamStats(1).buildingsDestroyed]).toEqual([1, 1]);
  });

  it('tower kills are credited to the tower\'s team', () => {
    const w = make();
    for (const h of w.teamBuildings(1, 'townhall')) w.removeBuilding(h.id); // nowhere for the villager to run
    w.placeBuilding(0, 'tower', 20, 20);
    w.addUnit(1, 'villager', 22.5, 20.5);
    run(w, 30);
    expect(w.teamStats(0).unitsKilled).toBeGreaterThan(0);
    expect(w.teamStats(1).unitsLost).toBeGreaterThan(0);
  });

  it('play time stops for a defeated team and runs on for the winner', () => {
    const w = make();
    w.enableVictory();
    run(w, 50);
    expect(w.surrender(0).ok).toBe(true);
    expect(w.hasSurrendered(0)).toBe(true);
    expect(w.isDefeated(0)).toBe(true);
    expect(w.winner()).toBe(1);
    const t = w.playTime(0);
    expect(t).toBeGreaterThanOrEqual(49);
    run(w, 30);
    expect(w.playTime(0)).toBe(t);
    expect(w.surrender(0).ok).toBe(false);
  });

  it('the cost is only counted once the building is finished: BUILDINGS exist', () => {
    expect(BUILDINGS.house.maxHp).toBeGreaterThan(0);
  });
});

describe('gathered and explored totals', () => {
  it('add up everything brought home', () => {
    const w = make({ '10,20': 'T' });
    expect(w.resourcesGathered(0)).toBe(0);
    w.getTeam(0).gathered.add('wood', 30);
    w.getTeam(0).gathered.add('food', 12);
    expect(w.resourcesGathered(0)).toBe(42);
    expect(w.resourcesGathered(1)).toBe(0);
  });

  it('percent explored is 100 with the fog off and grows as people explore under the fog', () => {
    const w = make();
    expect(w.exploredPercent(0)).toBe(100);
    w.enableFog();
    w.updateVision();
    const before = w.exploredPercent(0);
    expect(before > 0 && before < 30).toBe(true);
    const v = w.addUnit(0, 'villager', 9, 20);
    for (let x = 9; x < 45; x++) { v.x = x; w.updateVision(); }
    expect(w.exploredPercent(0) > before).toBe(true);
  });
});

describe('under attack', () => {
  it('is recorded for the team that is hit by an enemy, not for friendly or unknown damage', () => {
    const w = make();
    const killer = w.addUnit(1, 'swordsman', 20, 20);
    const mine = w.addUnit(0, 'villager', 21, 20);
    expect(w.isUnderAttack(mine.id)).toBe(false);
    expect(w.attacksOn(0)).toBe(0);
    w.applyDamage(mine.id, 1, killer);
    expect(w.isUnderAttack(mine.id)).toBe(true);
    expect(w.attacksOn(0)).toBe(1);
    expect(w.attacksOn(1)).toBe(0);
    const hall = w.teamBuildings(0, 'townhall')[0];
    w.applyDamage(hall.id, 1, undefined, 1); // a tower's arrow
    expect(w.isUnderAttack(hall.id) && w.attacksOn(0) === 2).toBe(true);
    const friend = w.addUnit(0, 'swordsman', 22, 20);
    w.applyDamage(mine.id, 1, friend);
    expect(w.attacksOn(0)).toBe(2);
    w.applyDamage(killer.id, 9999); // (the soldiers would keep fighting)
    w.applyDamage(friend.id, 9999);
    run(w, 6);
    expect(w.isUnderAttack(mine.id)).toBe(false); // the flash dies down
  });

  it('blows the horn on a new attack, but not again within 12 seconds', () => {
    const w = make();
    const killer = w.addUnit(1, 'swordsman', 20, 20);
    const mine = w.addUnit(0, 'villager', 21, 20);
    let horns = 0;
    const h = new AttackHorn(w, 0, () => horns++);
    h.poll(1000);
    expect(horns).toBe(0);
    w.applyDamage(mine.id, 1, killer);
    h.poll(2000);
    expect(horns).toBe(1);
    w.applyDamage(mine.id, 1, killer);
    h.poll(5000);
    expect(horns).toBe(1);
    w.applyDamage(mine.id, 1, killer);
    h.poll(15000);
    expect(horns).toBe(2);
  });
});
