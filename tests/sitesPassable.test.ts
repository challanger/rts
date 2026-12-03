import { isComplete } from '../src/core/entities';
import { BLANK, run, worldFromAscii } from './helpers';

/** A full-height line of unfinished wall at x = 30 splits the map in two. */
const split = () => {
  const w = worldFromAscii(BLANK(60, 40, { '10,20': '0', '55,35': '1' }), { teams: [0, 1] });
  w.getTeam(0).resources.wood = 9999;
  const add = (w as unknown as { addBuilding: (t: number, k: string, x: number, y: number, finished: boolean) => unknown }).addBuilding.bind(w);
  for (let y = 0; y < 40; y++) add(0, 'wall', 30, y, false); // sites, nothing built yet
  return w;
};

describe('structures that are not finished yet', () => {
  it('can be walked through', () => {
    const w = split();
    expect(w.buildings.size).toBeGreaterThan(30);
    expect([...w.buildings.values()].every((b) => !isComplete(b) || b.type === 'townhall')).toBe(true);
    const v = w.teamVillagers(0)[0];
    expect(w.commandMove(0, [v.id], { x: 50, y: 20 }).ok).toBe(true);
    run(w, 60);
    expect(Math.hypot(v.x - 50.5, v.y - 20.5)).toBeLessThan(1.5);
  });

  it('are not a place to stop: an order to stand on one is refused, and a unit left on one walks off', () => {
    const w = split();
    const v = w.teamVillagers(0)[0];
    expect(w.commandMove(0, [v.id], { x: 30, y: 20 }).ok).toBe(false);
    v.x = 30.5; v.y = 20.5; v.state = 'idle'; v.path = []; // left standing on the site
    run(w, 10);
    expect(w.buildingAtTile(Math.floor(v.x), Math.floor(v.y)) === undefined).toBe(true);
    expect(Math.abs(v.x - 30.5)).toBeLessThan(3);
  });

  it('set a unit down beside them when they are finished around it', () => {
    const w = split();
    const v = w.teamVillagers(0)[0];
    v.x = 30.5; v.y = 20.5; v.state = 'idle'; v.path = [];
    const wall = w.buildingAtTile(30, 20)!;
    wall.progress = 1; wall.hp = wall.maxHp;
    run(w, 1);
    expect(w.buildingAtTile(Math.floor(v.x), Math.floor(v.y)) === undefined).toBe(true);
  });

  it('show no health bar until damaged (hp stays in step with the progress)', () => {
    const w = split();
    const b = w.buildingAtTile(30, 5)!;
    expect(b.hp).toBeLessThan(b.maxHp);
    expect(b.hp).toBeCloseTo(b.maxHp * b.progress, 6);
  });
});
