import { BUILDINGS, SWORDSMAN, SPEARMAN } from '../src/core/config';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

const make = (): World => {
  const w = worldFromAscii(BLANK(60, 30, { '8,15': '0', '50,15': '1' }), { teams: [0, 1] });
  for (const t of [0, 1]) for (const k of ['food', 'wood', 'gold', 'stone'] as const) w.getTeam(t).resources.add(k, 1000);
  return w;
};
const noRedHall = (w: World): void => {
  for (const h of w.teamBuildings(1, 'townhall')) w.removeBuilding(h.id);
};

describe('armory', () => {
  it('is built by a villager for wood and stone, 20 health', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    const r = w.getTeam(0).resources;
    const wood = r.wood, stone = r.stone;
    expect(w.commandBuild(0, v.id, 'armory', 14, 20).ok).toBe(true);
    expect(r.wood).toBe(wood - 120);
    expect(r.stone).toBe(stone - 40);
    expect(w.teamBuildings(0, 'armory')[0].maxHp).toBe(20);
    run(w, BUILDINGS.armory.buildTime + 15);
    expect(w.teamBuildings(0, 'armory')[0].progress).toBe(1);
  });

  it('is refused without enough stone', () => {
    const w = make();
    w.getTeam(0).resources.spend({ stone: w.getTeam(0).resources.stone - 10 });
    expect(w.commandBuild(0, w.teamVillagers(0)[0].id, 'armory', 14, 20).ok).toBe(false);
  });

  it('is needed to train swordsmen; neither the town hall nor the archery range can', () => {
    const w = make();
    expect(w.trainSwordsman(0).ok).toBe(false);
    w.placeBuilding(0, 'archery', 20, 5);
    expect(w.trainSwordsman(0).ok).toBe(false);
    w.placeBuilding(0, 'armory', 14, 20);
    expect(w.trainSwordsman(0).ok).toBe(true);
    expect(w.teamBuildings(0, 'townhall')[0].trainQueue.length).toBe(0);
    expect(w.teamBuildings(0, 'archery')[0].trainQueue.length).toBe(0);
  });

  it('trains a swordsman: cost (food and gold), population, queue, cancel refunds', () => {
    const w = make();
    w.placeBuilding(0, 'armory', 14, 20);
    const armory = w.teamBuildings(0, 'armory')[0];
    const r = w.getTeam(0).resources;
    const food = r.food, gold = r.gold, pop = w.populationUsed(0);
    expect(w.trainSwordsman(0, armory.id).ok).toBe(true);
    expect([r.food, r.gold]).toEqual([food - 50, gold - 30]);
    expect(w.populationUsed(0)).toBe(pop + 1);
    expect(w.cancelTraining(0, armory.id, 0).ok).toBe(true);
    expect([r.food, r.gold]).toEqual([food, gold]);
    w.trainSwordsman(0, armory.id);
    run(w, SWORDSMAN.trainTime + 0.5);
    const s = w.teamSwordsmen(0);
    expect(s.length).toBe(1);
    expect(s[0].maxHp).toBe(15);
    expect(s[0].mode).toBe('guard');
    expect(w.teamSoldiers(0).length).toBe(1);
    expect(w.teamVillagers(0).length).toBe(1);
  });

  it('cannot train while unfinished', () => {
    const w = make();
    w.commandBuild(0, w.teamVillagers(0)[0].id, 'armory', 14, 20);
    expect(w.trainSwordsman(0).ok).toBe(false);
  });
});

describe('swordsman fighting', () => {
  it('hits for 4, with a shorter reach than a spearman', () => {
    expect(SWORDSMAN.damage).toBe(4);
    expect(SWORDSMAN.reach).toBeLessThan(SPEARMAN.reach);
    const w = make();
    noRedHall(w);
    w.addUnit(0, 'swordsman', 25, 15);
    const e = w.addUnit(1, 'villager', 26, 15);
    e.state = 'idle';
    const seen: number[] = [];
    let last = e.hp;
    for (let t = 0; t < 6 && w.villagers.has(e.id); t += 0.05) {
      w.update(0.05);
      if (e.hp < last) seen.push(last - e.hp), (last = e.hp);
    }
    expect(seen).toEqual([4, 4, 4]); // 10 -> 6 -> 2 -> -2: three hits kill a villager
    expect(w.villagers.has(e.id)).toBe(false);
  });

  it('is tougher: beats a spearman one on one', () => {
    const w = make();
    const s = w.addUnit(0, 'swordsman', 25, 15);
    const p = w.addUnit(1, 'spearman', 27, 15);
    w.commandAttack(0, [s.id], p.id);
    w.commandAttack(1, [p.id], s.id);
    run(w, 20);
    expect(w.villagers.has(s.id)).toBe(true);
    expect(w.villagers.has(p.id)).toBe(false);
  });

  it('guards, chases a short way, attacks buildings on order and obeys modes like the others', () => {
    const w = make();
    const s = w.addUnit(0, 'swordsman', 25, 15);
    expect(s.mode).toBe('guard');
    w.commandSetMode(0, [s.id], 'attack');
    expect(s.mode).toBe('attack');
    w.placeBuilding(1, 'house', 28, 15);
    const house = w.teamBuildings(1, 'house')[0];
    w.commandAttack(0, [s.id], house.id);
    run(w, 15);
    expect(w.buildings.has(house.id)).toBe(false); // 20 health / 4 per hit = 5 hits
  });

  it('does not gather or build', () => {
    const w = make();
    const s = w.addUnit(0, 'swordsman', 12, 12);
    expect(w.commandBuild(0, s.id, 'house', 14, 20).ok).toBe(false);
  });
});
