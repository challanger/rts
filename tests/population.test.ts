import { BUILDINGS, POPULATION_HARD_CAP, START_VILLAGERS } from '../src/core/config';
import { BLANK, run, worldFromAscii } from './helpers';

const base = () => worldFromAscii(BLANK(40, 40, { '5,5': '0' }));

describe('population', () => {
  it('starts with the town hall providing 5 and the starting villagers counted', () => {
    const w = base();
    expect(w.populationCap(0)).toBe(5);
    expect(w.populationUsed(0)).toBe(START_VILLAGERS);
    expect(START_VILLAGERS).toBe(1);
  });

  it('a house adds 5', () => {
    const w = base();
    w.getTeam(0).resources.add('wood', 1000);
    expect(w.placeBuilding(0, 'house', 10, 10).ok).toBeTruthy();
    expect(w.populationCap(0)).toBe(10);
  });

  it('caps at 50 and refuses houses that would exceed it', () => {
    const w = base();
    w.getTeam(0).resources.add('wood', 10_000);
    let built = 0;
    for (let i = 0; i < 20; i++) {
      const r = w.placeBuilding(0, 'house', 10 + (i % 8) * 3, 10 + Math.floor(i / 8) * 3);
      if (r.ok) built++;
    }
    expect(built).toBe((POPULATION_HARD_CAP - BUILDINGS.townhall.population) / BUILDINGS.house.population); // 9 houses
    expect(w.populationCap(0)).toBe(POPULATION_HARD_CAP);
    const extra = w.canPlaceBuilding(0, 'house', 30, 30);
    expect(extra.ok).toBe(false);
    expect((extra as { reason: string }).reason).toMatch(/Population limit/);
  });

  it('queued villagers reserve population', () => {
    const w = base();
    w.getTeam(0).resources.add('food', 10_000);
    // 1 existing + 4 queued fills the cap of 5
    for (let i = 0; i < 4; i++) expect(w.trainVillager(0).ok).toBeTruthy();
    expect(w.populationUsed(0)).toBe(START_VILLAGERS + 4);
    expect(w.trainVillager(0).ok).toBe(false); // 5/5 already, queued ones count
    run(w, 6 * 4 + 1);
    expect(w.populationUsed(0)).toBe(START_VILLAGERS + 4);
    expect(w.trainVillager(0).ok).toBe(false); // still 5/5
  });
});
