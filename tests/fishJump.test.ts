import { FISH_JUMP, fishJump, fishJumpGap } from '../src/game/fishJump';

describe('fish jumping', () => {
  it('each pod jumps now and then, for about a second, and is under water in between', () => {
    for (const id of [1, 2, 3, 40, 999]) {
      const gap = fishJumpGap(id);
      expect(gap).toBeGreaterThanOrEqual(FISH_JUMP.minGap);
      expect(gap).toBeLessThanOrEqual(FISH_JUMP.maxGap);
      let up = 0;
      for (let t = 0; t < 60; t += 0.05) if (fishJump(t, id)) up++;
      const jumps = 60 / gap;
      expect(up * 0.05).toBeGreaterThan((jumps - 1) * FISH_JUMP.duration);
      expect(up * 0.05).toBeLessThan((jumps + 1) * FISH_JUMP.duration);
    }
  });

  it('rises and falls in an arc, nose up then nose down, with ripples at both ends', () => {
    const id = 5;
    const gap = fishJumpGap(id);
    // find the start of a leap
    let start = 0;
    while (!(fishJump(start, id) && fishJump(start, id)!.t < 0.01)) start += 0.01;
    const f = (u: number) => fishJump(start + u * FISH_JUMP.duration, id)!;
    expect(f(0.5).dy).toBeLessThan(f(0.1).dy);
    expect(f(0.5).dy).toBeLessThan(f(0.9).dy);
    expect(f(0.1).angle).toBeLessThan(0);
    expect(f(0.9).angle).toBeGreaterThan(0);
    expect(f(0.9).dx).toBeGreaterThan(f(0.1).dx);
    expect(f(0.1).splashes.length).toBe(1);
    expect(f(0.5).splashes.length).toBe(0);
    expect(f(0.9).splashes[0].dx).toBeGreaterThan(0);
    expect(gap).toBeGreaterThan(FISH_JUMP.duration);
  });

  it('pods are out of step with each other', () => {
    const starts = [1, 2, 3, 4, 5, 6].map((id) => fishJump(0, id) !== null);
    const times = new Set([1, 2, 3, 4, 5, 6].map((id) => fishJumpGap(id).toFixed(3)));
    expect(times.size).toBeGreaterThan(3);
    expect(starts.length).toBe(6);
  });
});
