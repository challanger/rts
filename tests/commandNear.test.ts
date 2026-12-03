import { BLANK, run, worldFromAscii } from './helpers';

/** A walled-in square (x 40..46, y 20..26) that nobody can get into. */
const enclosed = () => {
  const w = worldFromAscii(BLANK(70, 50, { '10,22': '0', '60,40': '1' }), { teams: [0, 1] });
  w.getTeam(1).resources.wood = 9999;
  for (let i = 40; i <= 46; i++) for (const [x, y] of [[i, 20], [i, 26], [40, i - 20], [46, i - 20]]) if (y >= 20 && y <= 26 && !w.buildingAtTile(x, y)) w.placeBuilding(1, 'wall', x, y);
  return w;
};

const outside = (v: { x: number; y: number }): boolean => v.x < 40 || v.x > 47 || v.y < 20 || v.y > 27;

describe('ordering people to ground they cannot reach', () => {
  it('walks to the nearest point that can be reached along the way and waits there', () => {
    const w = enclosed();
    const v = w.teamVillagers(0)[0];
    const r = w.commandMove(0, [v.id], { x: 43, y: 23 }); // open ground inside the enclosure
    expect(r.ok).toBe(true);
    run(w, 60);
    expect(v.state).toBe('idle');
    expect(Math.hypot(v.x - 43, v.y - 23)).toBeGreaterThan(2);
    expect(Math.hypot(v.x - 43, v.y - 23)).toBeLessThan(5); // it came right up to the wall
    expect(outside(v)).toBe(true);
  });

  it('still refuses water and other blocked ground', () => {
    const w = worldFromAscii(BLANK(70, 50, { '10,22': '0', '60,40': '1', '30,22': '~' }), { teams: [0, 1] });
    expect(w.commandMove(0, [w.teamVillagers(0)[0].id], { x: 30, y: 22 }).ok).toBe(false);
  });

  it('a soldier ordered to attack a building inside walls breaks through the wall to get at it', () => {
    const w = enclosed();
    w.placeBuilding(1, 'house', 42, 22);
    const target = w.teamBuildings(1, 'house')[0];
    w.getTeam(0).resources.food = 500;
    w.getTeam(0).resources.wood = 500;
    w.addUnit(0, 'swordsman', 20, 22);
    const id = w.teamSwordsmen(0)[0].id;
    expect(w.commandAttack(0, [id], target.id).ok).toBe(true);
    const walls = [...w.buildings.values()].filter((b) => b.type === 'wall').length;
    let wallHit = false;
    for (let t = 0; t < 600 && w.buildings.has(target.id); t++) {
      run(w, 0.5);
      if ([...w.buildings.values()].some((b) => b.type === 'wall' && b.hp < b.maxHp) || [...w.buildings.values()].filter((b) => b.type === 'wall').length < walls) wallHit = true;
    }
    expect(wallHit).toBe(true); // it went for the wall first
    expect(w.buildings.has(target.id)).toBe(false); // then through the gap and on to the house
    expect([...w.buildings.values()].filter((b) => b.type === 'wall').length).toBeLessThan(walls);
  });

  it('a soldier ordered to a spot inside walls breaks the wall down and walks in', () => {
    const w = enclosed();
    w.addUnit(0, 'swordsman', 20, 23);
    const s = w.teamSwordsmen(0)[0];
    expect(w.commandMove(0, [s.id], { x: 43, y: 23 }).ok).toBe(true);
    for (let t = 0; t < 600 && !(s.x > 41 && s.x < 46 && s.y > 21 && s.y < 26); t += 5) run(w, 5);
    expect(s.x > 41 && s.x < 46 && s.y > 21 && s.y < 26).toBe(true);
    run(w, 20);
    expect(Math.hypot(s.x - 43.5, s.y - 23.5)).toBeLessThan(1.5);
    expect(s.state).toBe('idle');
  });

  it('a villager (who cannot fight) still just goes as near as it can', () => {
    const w = enclosed();
    const v = w.teamVillagers(0)[0];
    w.commandMove(0, [v.id], { x: 43, y: 23 });
    run(w, 60);
    expect(outside(v)).toBe(true);
    expect([...w.buildings.values()].filter((b) => b.type === 'wall').every((b) => b.hp === b.maxHp)).toBe(true);
  });

  it('an enemy wall can be attacked', () => {
    const w = enclosed();
    const wall = w.buildingAtTile(40, 23)!;
    w.addUnit(0, 'swordsman', 36, 23);
    expect(w.commandAttack(0, [w.teamSwordsmen(0)[0].id], wall.id).ok).toBe(true);
  });
});

describe('ordering people shut in by their own wall to unexplored ground outside', () => {
  it('walks to the nearest point it can reach instead of refusing the order', () => {
    const w = worldFromAscii(BLANK(70, 50, { '10,22': '0', '60,40': '1' }), { teams: [0, 1] });
    w.getTeam(0).resources.wood = 9999;
    w.enableFog();
    const hall = w.teamBuildings(0, 'townhall')[0];
    const cx = Math.floor(hall.x + 1), cy = Math.floor(hall.y + 1);
    for (let i = -5; i <= 5; i++) for (const [x, y] of [[cx + i, cy - 5], [cx + i, cy + 5], [cx - 5, cy + i], [cx + 5, cy + i]]) if (!w.buildingAtTile(x, y)) w.placeBuilding(0, 'wall', x, y); // no gate at all
    const v = w.teamVillagers(0)[0];
    run(w, 1);
    const far = { x: 50, y: 30 }; // never seen
    expect(w.isExplored(0, far.x, far.y)).toBe(false);
    const r = w.commandMove(0, [v.id], far);
    expect(r.ok).toBe(true);
    run(w, 40);
    expect(v.state).toBe('idle');
    expect(v.x).toBeGreaterThan(cx + 2); // came over to the wall on the side facing the target
  });
});
