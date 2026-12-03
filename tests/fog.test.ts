import { EconomyController } from '../src/core/ai';
import { VISION } from '../src/core/vision';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

const make = (extra: Record<string, string> = {}, fog = true): World => {
  const w = worldFromAscii(BLANK(80, 40, { '8,20': '0', '70,20': '1', ...extra }), { teams: [0, 1] });
  if (fog) w.enableFog();
  return w;
};

describe('fog of war', () => {
  it('shows everything when it is off', () => {
    const w = make({}, false);
    expect(w.fogEnabled).toBe(false);
    expect(w.isExplored(0, 79, 39)).toBe(true);
    expect(w.isVisible(0, 79, 39)).toBe(true);
  });

  it('starts with only the area round your own buildings and people known', () => {
    const w = make();
    expect(w.isVisible(0, 8, 20)).toBe(true);
    expect(w.isExplored(0, 8 + VISION.building.townhall, 20)).toBe(true);
    expect(w.isExplored(0, 40, 20)).toBe(false);
    expect(w.isExplored(0, 70, 20)).toBe(false); // the enemy base
    expect(w.isExplored(1, 70, 20)).toBe(true); // but red knows its own
  });

  it('exploring is remembered, seeing is only for now', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    w.commandMove(0, [v.id], { x: 30, y: 20 });
    run(w, 20);
    expect(w.isVisible(0, 30, 20)).toBe(true);
    expect(w.isExplored(0, 22, 20)).toBe(true); // passed on the way
    w.commandMove(0, [v.id], { x: 8, y: 30 });
    run(w, 25);
    expect(w.isVisible(0, 30, 20)).toBe(false);
    expect(w.isExplored(0, 30, 20)).toBe(true);
  });

  it('enemy people are seen only inside your sight; their buildings stay remembered once seen', () => {
    const w = make();
    const e = w.addUnit(1, 'villager', 30, 20);
    const house = w.placeBuilding(1, 'house', 31, 22);
    const b = w.teamBuildings(1, 'house')[0] ?? house;
    expect(w.canSeePerson(0, e)).toBe(false);
    expect(w.canSeeBuilding(0, b)).toBe(false);
    const scout = w.addUnit(0, 'villager', 28, 20);
    w.updateVision();
    expect(w.canSeePerson(0, e)).toBe(true);
    expect(w.canSeeBuilding(0, b)).toBe(true);
    w.villagers.delete(scout.id);
    w.updateVision();
    expect(w.canSeePerson(0, e)).toBe(false);
    expect(w.canSeeBuilding(0, b)).toBe(true); // remembered
  });

  it('soldiers cannot be sent at, and do not notice, what they cannot see', () => {
    const w = make();
    const e = w.addUnit(1, 'villager', 30, 20);
    const s = w.addUnit(0, 'spearman', 8, 26);
    expect(w.commandAttack(0, [s.id], e.id).ok).toBe(false);
    const g = w.addUnit(0, 'spearman', 20, 20);
    const e2 = w.addUnit(1, 'villager', 20 + VISION.unit.spearman + 1, 20); // beyond sight, but inside what a guard would notice if it could
    w.updateVision();
    expect(w.canSeePerson(0, e2)).toBe(false);
    run(w, 3);
    expect(g.fight).toBeNull();
  });
});

describe('ordering a move into the fog', () => {
  it('walks to unexplored ground, and goes as near as it can when something unseen is in the way', () => {
    const w = make({ '40,20': 'T', '41,20': 'T' });
    const v = w.teamVillagers(0)[0];
    expect(w.isExplored(0, 30, 20)).toBe(false);
    expect(w.commandMove(0, [v.id], { x: 30, y: 20 }).ok).toBe(true);
    run(w, 40);
    expect(Math.hypot(v.x - 30.5, v.y - 20.5)).toBeLessThan(0.6);
    // the tile is a tree nobody has seen: no "can't move there", it ends up beside it
    expect(w.commandMove(0, [v.id], { x: 40, y: 20 }).ok).toBe(true);
    run(w, 40);
    expect(Math.hypot(v.x - 40.5, v.y - 20.5)).toBeLessThan(2.5);
    expect(w.isExplored(0, 40, 20)).toBe(true); // now it has been seen
    expect(w.commandMove(0, [v.id], { x: 40, y: 20 }).ok).toBe(false); // known to be a tree
  });
});

describe('computer player under the fog', () => {
  it('only works nodes it has seen, and scouts when it knows of none', () => {
    const w = worldFromAscii(BLANK(80, 40, { '8,20': '0', '70,20': '1', '70,38': 'T', '71,38': 'T', '72,38': 'T', '60,8': 'G' }), { teams: [0, 1] });
    for (const r of w.resources.values()) r.amount *= 30;
    w.enableFog();
    w.setController(1, new EconomyController());
    run(w, 1);
    const gatherers = () => w.teamVillagers(1).filter((v) => v.targetKind !== null && v.state !== 'idle');
    // the trees at (70,38) are 17 tiles from the hall: outside the sight of the hall, so not known yet
    expect(w.isExplored(1, 70, 38)).toBe(false);
    expect(gatherers().length).toBe(0);
    run(w, 60);
    expect(w.isExplored(1, 70, 38)).toBe(true); // a scout went and looked
    run(w, 60);
    expect(w.teamVillagers(1).some((v) => v.targetKind === 'tree')).toBe(true);
  });
});

describe('showing where a unit is going', () => {
  it('reports the move goal, the resource, the site and the target', async () => {
    const { unitDestination } = await import('../src/core/destination');
    const w = make({ '14,20': 'T' }, false);
    const v = w.teamVillagers(0)[0];
    expect(unitDestination(w, v)).toBeNull();
    w.commandMove(0, [v.id], { x: 20, y: 24 });
    expect(unitDestination(w, v)).toEqual({ x: 20.5, y: 24.5, kind: 'move' });
    const tree = [...w.resources.values()][0];
    w.commandGather(0, [v.id], tree.id);
    expect(unitDestination(w, v)).toEqual({ x: 14.5, y: 20.5, kind: 'gather' });
    w.placeBuilding(0, 'house', 20, 24);
    const h = w.teamBuildings(0, 'house')[0];
    w.commandDemolish(0, [v.id], [h.id]);
    expect(unitDestination(w, v)?.kind).toBe('demolish');
    const s = w.addUnit(0, 'spearman', 18, 18);
    const e = w.addUnit(1, 'villager', 30, 18);
    w.commandAttack(0, [s.id], e.id);
    expect(unitDestination(w, s)).toEqual({ x: e.x, y: e.y, kind: 'attack' });
  });
});
