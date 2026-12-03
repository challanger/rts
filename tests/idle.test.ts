import { nextIdle } from '../src/game/idle';

describe('nextIdle', () => {
  it('returns null when nobody is idle', () => {
    expect(nextIdle([], null)).toBeNull();
    expect(nextIdle([], 4)).toBeNull();
  });

  it('starts with the first idle villager', () => {
    expect(nextIdle([9, 4, 7], null)).toBe(4);
  });

  it('steps to the next one on each call and wraps round', () => {
    let at: number | null = null;
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      at = nextIdle([7, 4, 9], at);
      seen.push(at!);
    }
    expect(seen).toEqual([4, 7, 9, 4, 7]);
  });

  it('copes with the last one having started work or gone', () => {
    expect(nextIdle([4, 9], 5)).toBe(9); // 5 is no longer idle: carry on after it
    expect(nextIdle([4, 9], 12)).toBe(4); // past the end: wrap
    expect(nextIdle([4], 4)).toBe(4); // only one idle: stays on it
  });
});
