import { BUILDINGS, START_RESOURCES } from '../src/core/config';
import { isComplete } from '../src/core/entities';
import { BLANK, withVillagers, worldFromAscii } from './helpers';

const reason = (r: { ok: boolean }) => (r as unknown as { reason: string }).reason;

const base = () => withVillagers(worldFromAscii(BLANK(30, 30, { '5,5': '0' })), 0, 2);
const run = (w: ReturnType<typeof base>, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.1) w.update(0.1);
};
const builder = (w: ReturnType<typeof base>) => w.teamVillagers(0)[0];
const site = (w: ReturnType<typeof base>, type: string) => [...w.buildings.values()].find((b) => b.type === type)!;

describe('villagers construct buildings', () => {
  it('pays up front, creates an unfinished site and sends the villager', () => {
    const w = base();
    const v = builder(w);
    expect(w.commandBuild(0, v.id, 'house', 12, 12).ok).toBeTruthy();
    expect(w.getTeam(0).resources.wood).toBe(START_RESOURCES.wood - BUILDINGS.house.cost.wood!);
    const b = site(w, 'house');
    expect(b.progress).toBe(0);
    expect(isComplete(b)).toBe(false);
    expect(v.state).toBe('toBuild');
    expect(v.buildId).toBe(b.id);
  });

  it('progresses only while the villager is building, finishing after buildTime', () => {
    const w = base();
    const v = builder(w);
    w.commandBuild(0, v.id, 'house', 12, 12);
    const b = site(w, 'house');
    run(w, 4);
    expect(v.state === 'toBuild' || v.state === 'building').toBe(true);
    // walk until building starts, then measure progress
    while (v.state === 'toBuild') w.update(0.1);
    const start = b.progress;
    run(w, 3);
    expect(b.progress).toBeGreaterThan(start);
    expect(b.progress).toBeLessThan(1);
    run(w, BUILDINGS.house.buildTime);
    expect(isComplete(b)).toBe(true);
    expect(v.state).toBe('idle');
    expect(v.buildId).toBeNull();
  });

  it('a house adds population only when finished', () => {
    const w = base();
    const v = builder(w);
    const cap = w.populationCap(0);
    w.commandBuild(0, v.id, 'house', 12, 12);
    expect(w.populationCap(0)).toBe(cap);
    run(w, 40);
    expect(w.populationCap(0)).toBe(cap + BUILDINGS.house.population);
  });

  it('the builder of a farm starts working it straight away', () => {
    const w = base();
    const v = builder(w);
    w.commandBuild(0, v.id, 'farm', 12, 12);
    const b = site(w, 'farm');
    expect(b.farm).toBe(undefined); // not harvestable while under construction
    run(w, 40);
    expect(isComplete(b)).toBe(true);
    expect(b.farm !== undefined).toBe(true);
    expect(v.targetId).toBe(b.id);
    expect(['toResource', 'gathering']).toContain(v.state);
    const food = w.getTeam(0).resources.food;
    run(w, 60);
    expect(w.getTeam(0).resources.food).toBeGreaterThan(food); // delivered food from the farm
  });

  it('an unfinished farm blocks walking and cannot be harvested', () => {
    const w = base();
    const v = builder(w);
    w.commandBuild(0, v.id, 'farm', 12, 12);
    const b = site(w, 'farm');
    expect(w.isWalkable(12, 12)).toBe(false);
    const other = w.teamVillagers(0)[1];
    expect(reason(w.commandGather(0, [other.id], b.id))).toMatch(/Nothing to harvest/);
    run(w, 40);
    expect(w.isWalkable(12, 12)).toBe(true);
  });

  it('two builders finish faster than one', () => {
    const solo = base();
    solo.commandBuild(0, builder(solo).id, 'farm', 12, 12);
    const duo = base();
    duo.commandBuild(0, builder(duo).id, 'farm', 12, 12);
    duo.commandContinueBuild(0, [duo.teamVillagers(0)[1].id], site(duo, 'farm').id);
    const timeToFinish = (w: ReturnType<typeof base>) => {
      let t = 0;
      while (!isComplete(site(w, 'farm')) && t < 120) {
        w.update(0.1);
        t += 0.1;
      }
      return t;
    };
    expect(timeToFinish(duo)).toBeLessThan(timeToFinish(solo));
  });

  it('an abandoned site stays unfinished until a villager continues it', () => {
    const w = base();
    const v = builder(w);
    w.commandBuild(0, v.id, 'house', 12, 12);
    while (v.state === 'toBuild') w.update(0.1);
    run(w, 3);
    const b = site(w, 'house');
    const part = b.progress;
    expect(part).toBeGreaterThan(0);
    w.commandMove(0, [v.id], { x: 20, y: 20 }); // called away
    expect(v.buildId).toBeNull();
    run(w, 20);
    expect(b.progress).toBeCloseTo(part, 6);
    expect(w.commandContinueBuild(0, [v.id], b.id).ok).toBeTruthy();
    run(w, 40);
    expect(isComplete(b)).toBe(true);
  });

  it('rejects bad requests without spending anything', () => {
    const w = base();
    const v = builder(w);
    expect(reason(w.commandBuild(0, 9999, 'house', 12, 12))).toMatch(/villager/);
    expect(reason(w.commandBuild(0, v.id, 'house', 5, 5))).toMatch(/in the way/);
    w.getTeam(0).resources.wood = 10;
    expect(reason(w.commandBuild(0, v.id, 'farm', 12, 12))).toMatch(/wood/);
    expect(w.getTeam(0).resources.wood).toBe(10);
    expect(w.buildings.size).toBe(1); // only the town hall
  });

  it('cannot plan houses past the population hard cap while earlier ones are unfinished', () => {
    const w = base();
    w.getTeam(0).resources.wood = 9999;
    const v = builder(w);
    let placed = 0;
    for (let i = 0; i < 12; i++) {
      const r = w.commandBuild(0, v.id, 'house', 10 + (i % 8) * 3, 10 + Math.floor(i / 8) * 3);
      if (r.ok) placed++;
    }
    expect(placed).toBe(9); // 5 + 9*5 = 50
  });
});
