import { ENEMY_CLEARANCE } from '../src/core/config';
import type { World } from '../src/core/World';
import { BLANK, worldFromAscii } from './helpers';

const make = (): World => worldFromAscii(BLANK(40, 30, { '5,5': '0', '35,25': '1' }), { teams: [0, 1] });

describe('people of different teams', () => {
  it('a walker goes round someone standing in the way, and does not push them', () => {
    const w = make();
    const standing = w.addUnit(0, 'villager', 20.5, 15.5);
    const walker = w.addUnit(1, 'villager', 14.5, 15.5);
    const x0 = standing.x, y0 = standing.y;
    expect(w.commandMove(1, [walker.id], { x: 27, y: 15 }).ok).toBe(true);
    let closest = Infinity;
    for (let i = 0; i < 400; i++) {
      w.update(0.05);
      closest = Math.min(closest, Math.hypot(walker.x - standing.x, walker.y - standing.y));
    }
    expect(standing.x).toBe(x0);
    expect(standing.y).toBe(y0);
    expect(closest).toBeGreaterThanOrEqual(ENEMY_CLEARANCE - 0.2);
    expect(Math.hypot(walker.x - 27.5, walker.y - 15.5)).toBeLessThan(0.6); // and still got there
  });

  it('two enemies walking head on pass each other without overlapping', () => {
    const w = make();
    const a = w.addUnit(0, 'villager', 10.5, 15.5);
    const b = w.addUnit(1, 'villager', 20.5, 15.5);
    w.commandMove(0, [a.id], { x: 20, y: 15 });
    w.commandMove(1, [b.id], { x: 10, y: 15 });
    let closest = Infinity;
    for (let i = 0; i < 400; i++) {
      w.update(0.05);
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y));
    }
    expect(closest).toBeGreaterThanOrEqual(ENEMY_CLEARANCE - 0.2);
    expect(Math.hypot(a.x - 20.5, a.y - 15.5)).toBeLessThan(1.2);
    expect(Math.hypot(b.x - 10.5, b.y - 15.5)).toBeLessThan(1.2);
  });

  it('people of the same team still get nudged apart when standing', () => {
    const w = make();
    const a = w.addUnit(0, 'villager', 20.5, 15.5);
    const b = w.addUnit(0, 'villager', 20.6, 15.5);
    for (let i = 0; i < 40; i++) w.update(0.05);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(0.49);
  });

  it('standing enemies that end up on top of each other slide apart, but only just far enough', () => {
    const w = make();
    const a = w.addUnit(0, 'villager', 20.5, 15.5);
    const b = w.addUnit(1, 'villager', 20.7, 15.5);
    for (let i = 0; i < 40; i++) w.update(0.05);
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    expect(d).toBeGreaterThanOrEqual(0.49);
    expect(d).toBeLessThan(0.6);
  });

  it('takes a short, smooth way round: no dithering and not much longer than the straight line', () => {
    const w = make();
    const standing = w.addUnit(0, 'villager', 20.5, 15.5);
    const walker = w.addUnit(1, 'villager', 12.5, 15.5);
    w.commandMove(1, [walker.id], { x: 29, y: 15 });
    let length = 0, flips = 0, lastSide = 0, px = walker.x, py = walker.y, ticks = 0;
    while (walker.state === 'moving' && ticks++ < 600) {
      w.update(0.05);
      length += Math.hypot(walker.x - px, walker.y - py);
      px = walker.x; py = walker.y;
      const side = Math.sign(walker.y - standing.y) * (Math.abs(walker.y - standing.y) > 0.05 ? 1 : 0);
      if (side !== 0 && lastSide !== 0 && side !== lastSide) flips++;
      if (side !== 0) lastSide = side;
    }
    expect(walker.state).toBe('idle');
    const straight = Math.hypot(29.5 - 12.5, 0);
    expect(length).toBeLessThan(straight + 3);
    expect(flips).toBeLessThanOrEqual(1);
    expect(ticks).toBeLessThan(200);
  });

  it('stops beside an enemy standing on the very spot it was sent to, instead of circling', () => {
    const w = make();
    const standing = w.addUnit(0, 'villager', 25.5, 15.5);
    const walker = w.addUnit(1, 'villager', 15.5, 15.5);
    w.commandMove(1, [walker.id], { x: Math.floor(standing.x), y: Math.floor(standing.y) });
    for (let i = 0; i < 300; i++) w.update(0.05);
    expect(walker.state).toBe('idle');
    const d = Math.hypot(walker.x - standing.x, walker.y - standing.y);
    expect(d).toBeGreaterThanOrEqual(ENEMY_CLEARANCE - 0.2);
    expect(d).toBeLessThan(1.6);
  });

  it('a group walking through a crowd of enemies gets through, each keeping clear of every enemy', () => {
    const w = make();
    const enemies = [0, 1, 2, 3].map((i) => w.addUnit(0, 'villager', 20.5, 12.5 + i * 0.9));
    const walkers = [0, 1, 2].map((i) => w.addUnit(1, 'villager', 10.5, 13.5 + i));
    w.commandMove(1, walkers.map((v) => v.id), { x: 30, y: 15 });
    let closest = Infinity;
    for (let i = 0; i < 500; i++) {
      w.update(0.05);
      for (const a of walkers) for (const e of enemies) closest = Math.min(closest, Math.hypot(a.x - e.x, a.y - e.y));
    }
    expect(closest).toBeGreaterThanOrEqual(ENEMY_CLEARANCE - 0.2);
    for (const a of walkers) expect(a.x).toBeGreaterThan(27);
  });
});
