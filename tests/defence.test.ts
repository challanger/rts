import { buildingPictures, pictureName, wallMask } from '../src/game/buildingKeys';
import { ARCHER, BUILDINGS, GATE, TOWER } from '../src/core/config';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

const make = (): World => {
  const w = worldFromAscii(BLANK(60, 30, { '8,15': '0', '50,15': '1' }), { teams: [0, 1] });
  for (const t of [0, 1]) for (const k of ['food', 'wood', 'gold', 'stone'] as const) w.getTeam(t).resources.add(k, 1000);
  for (const h of w.teamBuildings(1, 'townhall')) w.removeBuilding(h.id); // the red hall would send its people around
  return w;
};

describe('walls', () => {
  it('cost 5 wood, take 3 s to build, 20 health', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    const wood = w.getTeam(0).resources.wood;
    expect(w.commandBuild(0, v.id, 'wall', 20, 5).ok).toBe(true);
    expect(w.getTeam(0).resources.wood).toBe(wood - 5);
    const wall = w.teamBuildings(0, 'wall')[0];
    expect(wall.maxHp).toBe(20);
    run(w, 40);
    expect(wall.progress).toBe(1);
  });

  it('block movement, so a path goes round them', () => {
    const w = make();
    for (let y = 10; y <= 20; y++) w.placeBuilding(0, 'wall', 25, y);
    expect(w.isWalkable(25, 15)).toBe(false);
    const path = w.findPathToTile({ x: 20, y: 15 }, { x: 30, y: 15 })!;
    expect(path).not.toBeNull();
    expect(path.every((p) => !(p.x === 25 && p.y >= 10 && p.y <= 20))).toBe(true);
    expect(path.some((p) => p.y < 10 || p.y > 20)).toBe(true);
  });

  it('a builder carries on with the next walls it was told to put up', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    for (let x = 14; x < 18; x++) expect(w.commandBuild(0, v.id, 'wall', x, 20).ok).toBe(true);
    expect(w.teamBuildings(0, 'wall').length).toBe(4);
    run(w, 60);
    expect(w.teamBuildings(0, 'wall').every((b) => b.progress === 1)).toBe(true);
  });

  it('are destroyed at 0 health like other buildings', () => {
    const w = make();
    w.placeBuilding(0, 'wall', 25, 10);
    const wall = w.teamBuildings(0, 'wall')[0];
    w.applyDamage(wall.id, 20);
    expect(w.buildings.has(wall.id)).toBe(false);
    expect(w.isWalkable(25, 10)).toBe(true);
  });
});

describe('gates', () => {
  it('cost 30 wood, are two tiles wide, blocked until built, then stand open', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    const wood = w.getTeam(0).resources.wood;
    expect(w.commandBuild(0, v.id, 'gate', 20, 5).ok).toBe(true);
    expect(w.getTeam(0).resources.wood).toBe(wood - BUILDINGS.gate.cost.wood!);
    const g = w.teamBuildings(0, 'gate')[0];
    expect([g.w, g.h]).toEqual([2, 1]);
    expect(w.isWalkable(20, 5)).toBe(false);
    expect(w.isWalkable(21, 5)).toBe(false);
    run(w, 30);
    expect(g.progress).toBe(1);
    expect(w.isWalkable(20, 5)).toBe(true);
    expect(w.isWalkable(21, 5)).toBe(true);
  });

  it('can be turned to run along y', () => {
    const w = make();
    expect(w.placeBuilding(0, 'gate', 20, 5, true).ok).toBe(true);
    const g = w.teamBuildings(0, 'gate')[0];
    expect([g.w, g.h, g.rotated]).toEqual([1, 2, true]);
    expect(w.isWalkable(20, 6)).toBe(true);
    expect(w.isWalkable(21, 5)).toBe(true); // not part of it
    expect(w.buildingAtTile(20, 6)).toBe(g);
    expect(w.canPlaceBuilding(0, 'wall', 20, 6).ok).toBe(false);
  });

  it('let people through while open: a path runs through a gate in a wall', () => {
    const w = make();
    for (let y = 5; y <= 25; y++) if (y !== 15 && y !== 16) w.placeBuilding(0, 'wall', 25, y);
    w.placeBuilding(0, 'gate', 25, 15, true);
    const path = w.findPathToTile({ x: 20, y: 15 }, { x: 30, y: 15 })!;
    expect(path.some((p) => p.x === 25 && (p.y === 15 || p.y === 16))).toBe(true);
  });

  it('shut when an enemy comes within the close radius, and open again when it leaves', () => {
    const w = make();
    w.placeBuilding(0, 'gate', 25, 15);
    const gate = w.teamBuildings(0, 'gate')[0];
    const e = w.addUnit(1, 'spearman', 25 + Math.ceil(GATE.closeRadius) + 3, 15);
    run(w, 0.3);
    expect(gate.open).toBe(true);
    e.x = 26 + GATE.closeRadius - 1; // measured from the middle of the two tiles
    e.y = 15.5;
    run(w, 0.3);
    expect(gate.open).toBe(false);
    expect(w.isWalkable(25, 15)).toBe(false);
    expect(w.isWalkable(26, 15)).toBe(false);
    e.x = 26 + GATE.closeRadius + 3;
    run(w, 0.3);
    expect(gate.open).toBe(true);
    expect(w.isWalkable(25, 15)).toBe(true);
  });

  it('ignore people of their own team when deciding to shut', () => {
    const w = make();
    w.placeBuilding(0, 'gate', 25, 15);
    w.addUnit(0, 'spearman', 27, 15);
    run(w, 0.5);
    expect(w.teamBuildings(0, 'gate')[0].open).toBe(true);
  });

  it('never shut on somebody standing in the gateway', () => {
    const w = make();
    w.placeBuilding(0, 'gate', 25, 15);
    const gate = w.teamBuildings(0, 'gate')[0];
    const own = w.addUnit(0, 'villager', 25, 15);
    own.x = 26.5; own.y = 15.5; // on the second tile of the gateway
    w.addUnit(1, 'spearman', 28, 15);
    run(w, 0.3);
    expect(gate.open).toBe(true);
    own.x = 23;
    run(w, 0.3);
    expect(gate.open).toBe(false);
  });
});

describe('watch towers', () => {
  const tower = (w: World) => {
    w.placeBuilding(0, 'tower', 25, 15);
    return w.teamBuildings(0, 'tower')[0];
  };

  it('cost wood and stone, 30 health, and are built by a villager', () => {
    const w = make();
    const v = w.teamVillagers(0)[0];
    const r = w.getTeam(0).resources;
    const [wood, stone] = [r.wood, r.stone];
    expect(w.commandBuild(0, v.id, 'tower', 20, 5).ok).toBe(true);
    expect([r.wood, r.stone]).toEqual([wood - 80, stone - 30]);
    expect(w.teamBuildings(0, 'tower')[0].maxHp).toBe(30);
    run(w, BUILDINGS.tower.buildTime + 15);
    expect(w.teamBuildings(0, 'tower')[0].progress).toBe(1);
  });

  it('reach slightly further than an archer', () => {
    expect(TOWER.range).toBeGreaterThan(ARCHER.reach);
    expect(TOWER.range - ARCHER.reach).toBeLessThanOrEqual(2);
  });

  it('shoot an enemy in range, and only in range', () => {
    const w = make();
    tower(w);
    const far = w.addUnit(1, 'villager', 25, 15 + Math.ceil(TOWER.range) + 2);
    run(w, 3);
    expect(far.hp).toBe(far.maxHp);
    const near = w.addUnit(1, 'swordsman', 25, 15 + 5);
    near.state = 'idle';
    const hp = near.hp;
    run(w, 0.1);
    expect(near.hp).toBeLessThan(hp);
  });

  it('fire two arrows at once at two different enemies', () => {
    const w = make();
    tower(w);
    const a = w.addUnit(1, 'swordsman', 25, 15 + 4);
    const b = w.addUnit(1, 'swordsman', 25 + 4, 15);
    const c = w.addUnit(1, 'swordsman', 25, 15 - 6);
    run(w, 0.1);
    expect(a.hp).toBe(a.maxHp - TOWER.damage);
    expect(b.hp).toBe(b.maxHp - TOWER.damage);
    expect(c.hp).toBe(c.maxHp); // the third one waits its turn
    expect(w.arrows.length).toBe(2);
  });

  it('put both arrows into a lone enemy', () => {
    const w = make();
    tower(w);
    const a = w.addUnit(1, 'swordsman', 25, 15 + 4);
    run(w, 0.1);
    expect(a.hp).toBe(a.maxHp - TOWER.damage * TOWER.arrows);
  });

  it('reload between volleys', () => {
    const w = make();
    tower(w);
    const a = w.addUnit(1, 'swordsman', 25, 15 + 4);
    run(w, TOWER.interval * 0.5);
    expect(a.hp).toBe(a.maxHp - 4);
    run(w, TOWER.interval);
    expect(a.hp).toBeLessThan(a.maxHp - 4);
  });

  it('kill a villager and do not shoot the dead', () => {
    const w = make();
    tower(w);
    const e = w.addUnit(1, 'villager', 25, 15 + 3);
    run(w, 6);
    expect(w.villagers.has(e.id)).toBe(false);
  });

  it('never shoot their own side, and do nothing while unfinished', () => {
    const w = make();
    tower(w);
    const mine = w.addUnit(0, 'swordsman', 25, 15 + 4);
    run(w, 3);
    expect(mine.hp).toBe(mine.maxHp);
    const w2 = make();
    w2.commandBuild(0, w2.teamVillagers(0)[0].id, 'tower', 20, 5);
    const e = w2.addUnit(1, 'swordsman', 20, 9);
    e.state = 'idle';
    run(w2, 1);
    expect(e.hp).toBe(e.maxHp);
  });

  it('can be destroyed', () => {
    const w = make();
    const t = tower(w);
    w.applyDamage(t.id, 30);
    expect(w.buildings.has(t.id)).toBe(false);
  });
});

describe('wall pictures', () => {
  it('a wall joins the walls, towers and gate ends beside it, and nothing else', () => {
    const w = make();
    w.placeBuilding(0, 'wall', 20, 10);
    const lone = w.teamBuildings(0, 'wall')[0];
    expect(wallMask(w, lone)).toBe(0);
    w.placeBuilding(0, 'wall', 21, 10); // east
    w.placeBuilding(0, 'tower', 20, 11); // south
    expect(wallMask(w, lone)).toBe(2 | 4);
    w.placeBuilding(0, 'gate', 18, 10); // covers 18-19, west of the wall, along x
    expect(wallMask(w, lone)).toBe(2 | 4 | 8);
    w.placeBuilding(0, 'gate', 20, 8, true); // covers y 8-9 above it, along y: joins from the north
    expect(wallMask(w, lone) & 1).toBe(1);
    w.placeBuilding(0, 'gate', 22, 8); // beside the wall's far end but along x above (22-23, 8): not adjacent
    const side = w.teamBuildings(0, 'wall').find((b) => b.x === 21)!;
    expect(wallMask(w, side) & 1).toBe(0); // (21, 9) is empty
  });

  it('does not join across a gate that runs the other way', () => {
    const w = make();
    w.placeBuilding(0, 'wall', 20, 10);
    w.placeBuilding(0, 'gate', 20, 11); // along x, below the wall: the wall is at its side
    expect(wallMask(w, w.teamBuildings(0, 'wall')[0])).toBe(0);
  });
});

describe('tower pictures', () => {
  it('a tower is drawn with palisade running to the walls beside it, one picture per shape', () => {
    const w = make();
    w.placeBuilding(0, 'tower', 20, 10);
    const t = w.teamBuildings(0, 'tower')[0];
    expect(pictureName(w, t)).toBe('tower-0');
    w.placeBuilding(0, 'wall', 21, 10);
    w.placeBuilding(0, 'wall', 20, 9);
    expect(pictureName(w, t)).toBe(`tower-${1 | 2}`);
    const names = buildingPictures().map((p) => p.name);
    for (let m = 0; m < 16; m++) expect(names).toContain(`tower-${m}`);
    expect(names).not.toContain('tower');
  });
});
