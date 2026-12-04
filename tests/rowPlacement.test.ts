import { nextInRow } from '../src/core/rowPlacement';
import { isComplete } from '../src/core/entities';
import { BLANK, run, worldFromAscii } from './helpers';

const setup = () => {
  const w = worldFromAscii(BLANK(30, 30, { '4,4': '0' }));
  w.getTeam(0).resources.add('wood', 1000);
  return w;
};

describe('building a row', () => {
  it('suggests the spot beside the building and carries on in the same direction', () => {
    const w = setup();
    expect(nextInRow(w, 0, 'house', { x: 10, y: 10 })).toEqual({ x: 11, y: 10 });
    expect(nextInRow(w, 0, 'house', { x: 10, y: 11 }, false, { x: 10, y: 10 })).toEqual({ x: 10, y: 12 });
  });

  it('suggests nothing when another cannot be paid for', () => {
    const w = setup();
    const r = w.getTeam(0).resources;
    r.spend({ wood: r.wood });
    expect(nextInRow(w, 0, 'house', { x: 10, y: 10 })).toBeNull();
  });

  it.each(['house', 'farm'] as const)('a builder finishes a queued row of %ss, first one first', (type) => {
    const w = setup();
    const v = w.teamVillagers(0)[0];
    expect(w.commandBuild(0, v.id, type, 10, 10).ok).toBe(true);
    const first = v.buildId;
    const spot = nextInRow(w, 0, type, { x: 10, y: 10 })!;
    expect(w.commandBuild(0, v.id, type, spot.x, spot.y, false, true).ok).toBe(true);
    expect(v.buildId).toBe(first);
    run(w, 90);
    expect(w.teamBuildings(0, type).filter(isComplete)).toHaveLength(2);
  });
});
