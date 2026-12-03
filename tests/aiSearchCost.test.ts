import { EconomyController } from '../src/core/ai';
import { reachableFrom } from '../src/core/reach';
import { SPEARMAN } from '../src/core/config';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

/** Red in the open; a strip of grass on the far side is cut off by a lake, so it can never be walked to. */
const lakeMap = (): string[] => {
  const rows = BLANK(60, 40, { '10,20': '1', '3,3': '0' });
  return rows.map((row, y) => {
    const cells = row.split('');
    if (y >= 0 && y < 40) cells[40] = '~';
    return cells.join('');
  });
};

/** Counts the route searches a world makes. */
const countSearches = (w: World): { n: () => number } => {
  let n = 0;
  for (const k of ['findPathToTile', 'findPathToRect'] as const) {
    const orig = w[k].bind(w) as (...a: never[]) => unknown;
    (w as unknown as Record<string, unknown>)[k] = (...a: never[]) => {
      n++;
      return orig(...a);
    };
  }
  return { n: () => n };
};

describe('route searches that cannot succeed', () => {
  it('reachableFrom stops at water', () => {
    const w = worldFromAscii(lakeMap(), { teams: [0, 1] });
    const reach = reachableFrom(w, 10, 10);
    expect(reach[10 * 60 + 10]).toBe(1);
    expect(reach[10 * 60 + 50]).toBe(0);
  });

  it('a computer player with unreachable ground left to explore does not keep searching for it', () => {
    const w = worldFromAscii(lakeMap(), { teams: [0, 1] });
    for (const r of w.resources.values()) r.amount *= 30;
    w.setController(1, new EconomyController());
    const c = countSearches(w);
    run(w, 200);
    // a few hundred at most; the old code made a dozen failing map-wide searches per idle villager per tick
    expect(c.n()).toBeLessThan(2500);
  });

  it('a guard that cannot reach its post does not search every tick', () => {
    const w = worldFromAscii(lakeMap(), { teams: [0, 1] });
    w.getTeam(1).resources.add('food', 1000);
    w.getTeam(1).resources.add('wood', 1000);
    w.trainSpearman(1);
    run(w, SPEARMAN.trainTime + 2);
    const g = w.teamSoldiers(1)[0];
    expect(g !== undefined).toBe(true);
    g.post = { x: 50, y: 20 }; // across the lake
    const c = countSearches(w);
    run(w, 20);
    expect(c.n()).toBeLessThan(20); // 2 s between tries, not one per tick
  });
});
