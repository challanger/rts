import { ControlGroups } from '../src/game/controlGroups';

describe('control groups', () => {
  it('store units and bring them back, replacing the old contents', () => {
    const g = new ControlGroups(6);
    const alive = () => true;
    expect(g.get(0, alive)).toEqual([]);
    g.assign(0, [3, 4, 5]);
    expect(g.get(0, alive)).toEqual([3, 4, 5]);
    g.assign(0, [9]);
    expect(g.get(0, alive)).toEqual([9]);
    g.assign(1, [1, 1, 2]);
    expect(g.get(1, alive)).toEqual([1, 2]); // no duplicates
  });

  it('forget units that have died, and ignore groups that do not exist', () => {
    const g = new ControlGroups(3);
    g.assign(2, [1, 2, 3]);
    expect(g.get(2, (id) => id !== 2)).toEqual([1, 3]);
    expect(g.get(2, () => true)).toEqual([1, 3]); // the dead one is gone for good
    g.assign(7, [1]);
    expect(g.get(7, () => true)).toEqual([]);
  });
});
