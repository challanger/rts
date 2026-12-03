import { BUILDINGS, START_RESOURCES } from '../src/core/config';
import { BLANK, worldFromAscii } from './helpers';

const reason = (r: { ok: boolean }) => (r as unknown as { reason: string }).reason;

describe('placing buildings', () => {
  const base = () =>
    worldFromAscii(BLANK(30, 30, { '5,5': '0', '20,20': '~', '21,20': '~', '20,21': '~', '21,21': '~' }));

  it('builds a farm, spending wood', () => {
    const w = base();
    expect(w.placeBuilding(0, 'farm', 12, 12).ok).toBeTruthy();
    expect(w.getTeam(0).resources.wood).toBe(START_RESOURCES.wood - BUILDINGS.farm.cost.wood!);
    expect([...w.buildings.values()].filter((b) => b.type === 'farm').length).toBe(1);
  });

  it('refuses when it is too expensive and spends nothing', () => {
    const w = base();
    w.getTeam(0).resources.wood = 10;
    expect(reason(w.placeBuilding(0, 'house', 12, 12))).toMatch(/wood/);
    expect(w.getTeam(0).resources.wood).toBe(10);
  });

  it('refuses water, overlaps, out-of-bounds, and a second town hall', () => {
    const w = base();
    expect(reason(w.canPlaceBuilding(0, 'house', 20, 20))).toMatch(/grass/);
    expect(reason(w.canPlaceBuilding(0, 'house', 5, 5))).toMatch(/in the way/); // on the hall
    expect(reason(w.canPlaceBuilding(0, 'farm', 29, 29))).toMatch(/Outside/); // a 2x2 farm hangs off the edge
    expect(w.canPlaceBuilding(0, 'house', 29, 29).ok).toBeTruthy(); // a 1x1 house fits
    expect(reason(w.canPlaceBuilding(0, 'townhall', 12, 12))).toMatch(/already have a town hall/);
  });

  it('refuses to build on top of a villager', () => {
    const w = base();
    const v = [...w.villagers.values()][0];
    expect(reason(w.canPlaceBuilding(0, 'house', Math.floor(v.x), Math.floor(v.y)))).toMatch(/Villagers|in the way/);
  });

  it('buildings block movement', () => {
    const w = base();
    w.placeBuilding(0, 'house', 12, 12);
    expect(w.isWalkable(12, 12)).toBe(false);
    expect(w.isWalkable(14, 12)).toBe(true);
  });
});

describe('hit points while building', () => {
  it('a site has hit points in proportion to how much of it is built, and keeps damage taken', () => {
    const w = worldFromAscii(BLANK(40, 30, { '5,5': '0', '30,20': '1' }), { teams: [0, 1] });
    w.getTeam(0).resources.wood = 1000;
    const v = w.teamVillagers(0)[0];
    expect(w.commandBuild(0, v.id, 'tower', 12, 12).ok).toBe(true);
    const b = w.teamBuildings(0, 'tower').find((t) => t.progress < 1)!;
    expect(b.hp).toBe(0);
    w.advanceConstruction(b, BUILDINGS.tower.buildTime / 2);
    expect(b.hp).toBeCloseTo(b.maxHp / 2, 5); // half built, half the hit points
    b.hp -= 10;
    w.advanceConstruction(b, BUILDINGS.tower.buildTime / 4);
    expect(b.hp).toBeCloseTo(b.maxHp * 0.75 - 10, 5); // damage taken stays taken
    w.advanceConstruction(b, BUILDINGS.tower.buildTime);
    expect(b.progress).toBe(1);
    expect(b.hp).toBeLessThanOrEqual(b.maxHp);
    expect(b.hp).toBeCloseTo(b.maxHp - 10, 5);
  });
});

describe('a finished building', () => {
  it('has exactly full hit points however it was built up (no health bar)', () => {
    const w = worldFromAscii(BLANK(40, 30, { '5,5': '0', '30,20': '1' }), { teams: [0, 1] });
    w.getTeam(0).resources.wood = 1000;
    const v = w.teamVillagers(0)[0];
    expect(w.commandBuild(0, v.id, 'wall', 12, 12).ok).toBe(true);
    const b = w.teamBuildings(0, 'wall').find((t) => t.progress < 1)!;
    while (b.progress < 1) w.advanceConstruction(b, 0.0137);
    expect(b.hp).toBe(b.maxHp);
  });
});
