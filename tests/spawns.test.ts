import { assignStartPoints } from '../src/core/spawns';
import { seededRng } from './helpers';

const points = [0, 1, 2, 3].map((i) => ({ teamId: i, x: i * 10, y: i * 10 }));

describe('dealing out starting points', () => {
  it('gives every team a different point', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const m = assignStartPoints(points, [0, 1, 2], seededRng(seed));
      const used = [...m.values()].map((p) => p.teamId);
      expect(new Set(used).size).toBe(3);
      expect(used.every((u) => u >= 0 && u < 4)).toBe(true);
    }
  });

  it('is random: over many games each team ends up at every point', () => {
    const seen = [new Set<number>(), new Set<number>()];
    for (let seed = 1; seed <= 200; seed++) {
      const m = assignStartPoints(points, [0, 1], seededRng(seed));
      seen[0].add(m.get(0)!.teamId);
      seen[1].add(m.get(1)!.teamId);
    }
    expect(seen[0].size).toBe(4);
    expect(seen[1].size).toBe(4);
  });

  it('refuses when there are more teams than points', () => {
    expect(() => assignStartPoints(points, [0, 1, 2, 3, 4])).toThrow(/starting points/);
  });
});
