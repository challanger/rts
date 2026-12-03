import { START_RESOURCES, START_VILLAGERS, VILLAGER } from '../src/core/config';
import { BLANK, run, worldFromAscii } from './helpers';

const base = () => worldFromAscii(BLANK(30, 30, { '5,5': '0' }));

describe('training villagers', () => {
  it('costs food and queues a villager', () => {
    const w = base();
    expect(w.trainVillager(0).ok).toBeTruthy();
    expect(w.getTeam(0).resources.food).toBe(START_RESOURCES.food - 50);
    expect(w.villagers.size).toBe(START_VILLAGERS);
  });

  it('spawns the villager after the training time', () => {
    const w = base();
    w.trainVillager(0);
    run(w, VILLAGER.trainTime - 0.5);
    expect(w.villagers.size).toBe(START_VILLAGERS);
    run(w, 1);
    expect(w.villagers.size).toBe(START_VILLAGERS + 1);
    expect(w.populationQueued(0)).toBe(0);
  });

  it('fails without enough food and charges nothing', () => {
    const w = base();
    w.getTeam(0).resources.food = 49;
    const r = w.trainVillager(0);
    expect(r).toEqual({ ok: false, reason: 'Not enough food' });
    expect(w.getTeam(0).resources.food).toBe(49);
  });

  it('fails when population is full, telling the player to build houses', () => {
    const w = base();
    w.getTeam(0).resources.food = 10_000;
    for (let i = 0; i < 5; i++) w.trainVillager(0);
    run(w, 40);
    for (let i = 0; i < 2; i++) w.trainVillager(0);
    const r = w.trainVillager(0);
    expect(r.ok).toBe(false);
    expect((r as { reason: string }).reason).toMatch(/houses/);
  });
});

describe('where new villagers appear', () => {
  it('stand clear of the town hall, on the side facing the camera, not on its edge', () => {
    const w = worldFromAscii(BLANK(30, 30, { '15,15': '0' }));
    const hall = w.teamBuildings(0, 'townhall')[0];
    for (let i = 0; i < 4; i++) {
      w.getTeam(0).resources.food = 500;
      w.trainVillager(0);
    }
    for (let t = 0; t < 40; t += 0.1) w.update(0.1);
    const vs = w.teamVillagers(0);
    expect(vs.length).toBe(5);
    for (const v of vs) {
      const tx = Math.floor(v.x);
      const ty = Math.floor(v.y);
      const gap = Math.max(hall.x - tx, tx - (hall.x + hall.w - 1), hall.y - ty, ty - (hall.y + hall.h - 1));
      expect(gap).toBe(2); // one free tile between the villager and the hall
      expect(tx >= hall.x + hall.w || ty >= hall.y + hall.h).toBe(true);
    }
  });
});
