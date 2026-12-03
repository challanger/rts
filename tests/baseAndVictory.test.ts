import { EconomyController } from '../src/core/ai';
import { planRing } from '../src/core/aiRing';
import { POPULATION_HARD_CAP } from '../src/core/config';
import { isComplete } from '../src/core/entities';
import { giveTestBase, TEST_BASE } from '../src/core/testBase';
import { BLANK, run, worldFromAscii } from './helpers';

const trees = (extra: Record<string, string>, x0: number, y0: number, x1: number, y1: number): void => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) extra[`${x},${y}`] = 'T';
};

describe('the test base', () => {
  it('gives blue the army, buildings, walls and farms and leaves its stockpile alone', () => {
    const w = worldFromAscii(BLANK(90, 70, { '30,35': '0', '70,35': '1' }), { teams: [0, 1] });
    const before = JSON.stringify(w.getTeam(0).resources);
    giveTestBase(w, 0);
    expect(JSON.stringify(w.getTeam(0).resources)).toBe(before);
    expect(w.teamVillagers(0).length).toBe(TEST_BASE.townspeople);
    expect(w.teamArchers(0).length).toBe(TEST_BASE.archers);
    expect(w.teamSwordsmen(0).length).toBe(TEST_BASE.swordsmen);
    expect(w.teamBuildings(0, 'archery').length).toBe(1);
    expect(w.teamBuildings(0, 'armory').length).toBe(1);
    expect(w.teamBuildings(0, 'tower').length).toBe(2);
    expect(w.teamBuildings(0, 'gate').length).toBe(1);
    expect(w.teamBuildings(0, 'wall').length).toBeGreaterThan(90);
    const houses = w.teamBuildings(0, 'house').length;
    expect(w.teamBuildings(0, 'farm').length).toBe(houses);
    expect(w.populationCap(0)).toBeGreaterThanOrEqual(w.populationUsed(0));
    expect(w.populationUsed(0)).toBe(45);
    expect(w.populationUsed(0)).toBeLessThanOrEqual(POPULATION_HARD_CAP);
  });
});

describe('the gate', () => {
  it('is put where there is a way out, not onto a dead end of trees', () => {
    const extra: Record<string, string> = { '30,35': '0', '70,35': '1' };
    trees(extra, 46, 20, 50, 50); // a thick band of trees on the side facing the middle of the map (east), x 44..
    const w = worldFromAscii(BLANK(90, 70, extra), { teams: [0, 1] });
    const hall = w.teamBuildings(0, 'townhall')[0];
    const ring = planRing(w, hall, 14);
    expect(ring.side === 'E').toBe(false);
    const out = { N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, E: { x: 1, y: 0 }, W: { x: -1, y: 0 } }[ring.side];
    const outside = { x: ring.gate.x + out.x * 2, y: ring.gate.y + out.y * 2 };
    expect(w.findPathToTile(outside, { x: 45, y: 35 }) !== null || w.findPathToTile(outside, { x: 60, y: 10 }) !== null).toBe(true);
  });
});

describe('losing the town hall', () => {
  const base = () => {
    const w = worldFromAscii(BLANK(90, 70, { '20,20': '0', '60,40': '1', '50,34': 'T', '50,36': 'T' }), { teams: [0, 1] });
    w.enableVictory();
    w.getTeam(1).resources.wood = 2000;
    w.getTeam(1).resources.stone = 1000;
    w.setController(1, new EconomyController());
    return w;
  };

  it('the computer builds a new one, and only one at a time', () => {
    const w = base();
    run(w, 5);
    w.removeBuilding(w.teamBuildings(1, 'townhall')[0].id);
    expect(w.teamBuildings(1, 'townhall').length).toBe(0);
    run(w, 3);
    expect(w.teamBuildings(1, 'townhall').length).toBe(1);
    const again = w.canPlaceBuilding(1, 'townhall', 70, 10);
    expect(again.ok).toBe(false);
    for (let t = 0; t < 200 && !w.teamBuildings(1, 'townhall').every(isComplete); t += 5) run(w, 5);
    expect(w.teamBuildings(1, 'townhall').every(isComplete)).toBe(true);
    expect(w.teamBuildings(1, 'townhall').length).toBe(1);
  });

  it('a team is defeated when the hall and every townsperson are gone, and the other side wins', () => {
    const w = base();
    run(w, 2);
    expect(w.isDefeated(1)).toBe(false);
    expect(w.winner()).toBe(null);
    w.removeBuilding(w.teamBuildings(1, 'townhall')[0].id);
    run(w, 1);
    expect(w.isDefeated(1)).toBe(false); // the people can still rebuild
    for (const v of w.teamVillagers(1)) w.applyDamage(v.id, 9999);
    run(w, 1);
    expect(w.isDefeated(1)).toBe(true);
    expect(w.isDefeated(0)).toBe(false);
    expect(w.winner()).toBe(0);
  });

  it('soldiers alone do not keep a team alive', () => {
    const w = base();
    w.addUnit(1, 'archer', 55, 40);
    w.removeBuilding(w.teamBuildings(1, 'townhall')[0].id);
    for (const v of w.teamVillagers(1)) w.applyDamage(v.id, 9999);
    run(w, 1);
    expect(w.isDefeated(1)).toBe(true);
  });
});

describe('a computer team that cannot make townspeople', () => {
  const lone = () => {
    const w = worldFromAscii(BLANK(90, 70, { '20,20': '0', '60,40': '1' }), { teams: [0, 1] });
    w.enableVictory();
    for (const v of w.teamVillagers(1)) w.villagers.delete(v.id);
    return w;
  };

  it('is defeated with no townspeople and not enough food to train one', () => {
    const w = lone();
    w.getTeam(1).resources.food = 0;
    run(w, 1);
    expect(w.isDefeated(1)).toBe(true);
    expect(w.winner()).toBe(0);
  });

  it('is still alive while it can pay for a townsperson, or one is in training', () => {
    const w = lone();
    w.getTeam(1).resources.food = 500;
    run(w, 1);
    expect(w.isDefeated(1)).toBe(false);
    const w2 = lone();
    w2.getTeam(1).resources.food = 500;
    w2.trainVillager(1);
    w2.getTeam(1).resources.food = 0;
    run(w2, 1);
    expect(w2.isDefeated(1)).toBe(false);
  });

  it('does not apply to the human team', () => {
    const w = lone();
    for (const v of w.teamVillagers(0)) w.villagers.delete(v.id);
    w.getTeam(0).resources.food = 0;
    run(w, 1);
    expect(w.isDefeated(0)).toBe(false);
  });
});

describe('harvesting near the enemy', () => {
  it('computer townspeople pass up trees inside an enemy base while there are trees elsewhere, and use them when there are none', () => {
    const extra: Record<string, string> = { '20,20': '1', '70,40': '0' };
    for (let i = 0; i < 6; i++) extra[`${66 + i},46`] = 'T'; // right beside the enemy hall
    for (let i = 0; i < 6; i++) extra[`${30 + i},30`] = 'T'; // far from it
    const w = worldFromAscii(BLANK(90, 70, extra), { teams: [0, 1] });
    const ctl = new EconomyController();
    const hall = w.teamBuildings(1, 'townhall')[0];
    const nodes = (ctl as unknown as { nodesFor: (w: unknown, h: unknown, n: string, l: boolean) => { id: number }[] }).nodesFor(w, hall, 'wood', false);
    const near = (id: number) => w.resources.get(id)!.x >= 60;
    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.some((n) => near(n.id))).toBe(false);
    for (const r of [...w.resources.values()]) if (r.x < 60) r.amount = 0; // nothing else left
    const later = (ctl as unknown as { nodesFor: (w: unknown, h: unknown, n: string, l: boolean) => { id: number }[] }).nodesFor(w, hall, 'wood', false);
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((n) => near(n.id))).toBe(true);
  });
});

describe('when the game is won', () => {
  it('everything stands still', () => {
    const w = worldFromAscii(BLANK(90, 70, { '20,20': '0', '60,40': '1' }), { teams: [0, 1] });
    w.enableVictory();
    for (const v of w.teamVillagers(1)) w.villagers.delete(v.id);
    w.getTeam(1).resources.food = 0;
    const mine = w.teamVillagers(0)[0];
    w.commandMove(0, [mine.id], { x: 40, y: 20 });
    run(w, 1);
    expect(w.winner()).toBe(0);
    const at = { x: mine.x, y: mine.y, t: w.time };
    run(w, 10);
    expect(mine.x).toBe(at.x);
    expect(mine.y).toBe(at.y);
    expect(w.time).toBe(at.t);
  });
});
