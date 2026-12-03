import { VILLAGER } from '../src/core/config';
import { BLANK, run, withVillagers, worldFromAscii } from './helpers';

describe('idle villagers', () => {
  it('stand still and wait for an assignment', () => {
    const w = worldFromAscii(BLANK(30, 30, { '15,15': '0' }));
    const before = [...w.villagers.values()].map((v) => ({ id: v.id, x: v.x, y: v.y }));
    run(w, 120);
    for (const b of before) {
      const v = w.villagers.get(b.id)!;
      expect(v.state).toBe('idle');
      expect(v.path.length).toBe(0);
      expect([v.x, v.y]).toEqual([b.x, b.y]);
    }
  });

  it('newly trained villagers wait at the town hall', () => {
    const w = worldFromAscii(BLANK(30, 30, { '15,15': '0' }));
    w.trainVillager(0);
    run(w, 7);
    const trained = [...w.villagers.values()].pop()!;
    const { x, y } = trained;
    run(w, 30);
    expect(trained.state).toBe('idle');
    expect([trained.x, trained.y]).toEqual([x, y]);
  });

  it('go back to waiting after finishing a move', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    const v = [...w.villagers.values()][0];
    w.commandMove(0, [v.id], { x: 12, y: 12 });
    run(w, 20);
    const { x, y } = v;
    run(w, 20);
    expect(v.state).toBe('idle');
    expect([v.x, v.y]).toEqual([x, y]);
  });
});

describe('commandMove', () => {
  it('walks to the tile and goes idle', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    const v = [...w.villagers.values()][0];
    expect(w.commandMove(0, [v.id], { x: 20, y: 20 }).ok).toBeTruthy();
    for (let i = 0; i < 300 && v.state !== 'idle'; i++) w.update(0.1);
    expect(v.state).toBe('idle');
    expect(Math.floor(v.x)).toBe(20);
    expect(Math.floor(v.y)).toBe(20);
  });

  it("rejects blocked destinations", () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '20,20': 'T' }));
    expect(w.commandMove(0, [[...w.villagers.keys()][0]], { x: 20, y: 20 }).ok).toBe(false);
  });
});

describe('under attack', () => {
  it('a gathering villager drops the task, runs to the town hall and delivers its load', () => {
    const w = worldFromAscii(BLANK(40, 40, { '5,5': '0', '25,5': 'T' }));
    const v = [...w.villagers.values()][0];
    const tree = [...w.resources.values()][0];
    w.commandGather(0, [v.id], tree.id);
    run(w, 12); // walk out and chop a little
    expect(v.state).toBe('gathering');
    const carried = v.carrying.amount;
    expect(carried > 0).toBeTruthy();
    const woodBefore = w.getTeam(0).resources.wood;

    w.onVillagerAttacked(v.id);
    expect(v.state).toBe('fleeing');
    expect(v.targetId).toBe(null);
    expect(tree.gatherers.size).toBe(0);

    run(w, 15);
    expect(v.state).toBe('idle');
    expect(w.getTeam(0).resources.wood).toBe(woodBefore + carried);
    const hall = [...w.buildings.values()][0];
    expect(Math.abs(v.x - (hall.x + 1.5)) <= 3.5 && Math.abs(v.y - (hall.y + 1.5)) <= 3.5).toBeTruthy();
  });

  it('does not resume the old task after fleeing', () => {
    const w = worldFromAscii(BLANK(40, 40, { '5,5': '0', '12,5': 'T' }));
    const v = [...w.villagers.values()][0];
    w.commandGather(0, [v.id], [...w.resources.values()][0].id);
    run(w, 4);
    w.onVillagerAttacked(v.id);
    run(w, 30);
    expect(v.state).toBe('idle');
  });
});

describe('villagers do not stand on top of each other', () => {
  const minGap = (w: ReturnType<typeof worldFromAscii>) => {
    const vs = [...w.villagers.values()];
    let m = Infinity;
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) m = Math.min(m, Math.hypot(vs[i].x - vs[j].x, vs[i].y - vs[j].y));
    return m;
  };

  it('idle villagers placed on the same spot slide apart', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    withVillagers(w, 0, 4);
    for (const v of w.villagers.values()) { v.x = 12.5; v.y = 12.5; }
    for (let i = 0; i < 20; i++) w.update(0.1);
    expect(minGap(w)).toBeGreaterThanOrEqual(0.49);
  });

  it('villagers working the same tree end up apart', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '14,12': 'T' }));
    withVillagers(w, 0, 4);
    w.getTeam(0).resources.wood = 0;
    const tree = [...w.resources.values()][0];
    tree.amount = 10_000;
    tree.maxGatherers = 4;
    w.commandGather(0, [...w.villagers.keys()], tree.id);
    let mostWorking = 0;
    for (let i = 0; i < 300; i++) {
      w.update(0.1);
      const working = [...w.villagers.values()].filter((v) => v.state === 'gathering');
      mostWorking = Math.max(mostWorking, working.length);
      if (i % 10 !== 0) continue;
      for (let a = 0; a < working.length; a++) {
        for (let b = a + 1; b < working.length; b++) {
          expect(Math.hypot(working[a].x - working[b].x, working[a].y - working[b].y)).toBeGreaterThanOrEqual(0.45);
        }
      }
    }
    expect(mostWorking).toBeGreaterThan(1);
  });

  it('never pushes anyone into a wall or onto a tree', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '13,12': 'T', '15,12': 'T', '14,11': 'T' }));
    withVillagers(w, 0, 4);
    for (const v of w.villagers.values()) { v.x = 14.5; v.y = 12.5; }
    for (let i = 0; i < 40; i++) w.update(0.1);
    for (const v of w.villagers.values()) expect(w.isWalkable(Math.floor(v.x), Math.floor(v.y))).toBe(true);
  });

  it('walking villagers are not pushed around by each other', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    withVillagers(w, 0, 2);
    const [a, b] = [...w.villagers.values()];
    a.x = b.x = 12.5; a.y = b.y = 12.5;
    w.commandMove(0, [a.id, b.id], { x: 20, y: 12 });
    const startX = a.x;
    w.update(0.1);
    expect(a.x).toBeGreaterThan(startX); // moved on along its path
  });
});

describe('nobody stands on top of anybody else', () => {
  const gaps = (w: ReturnType<typeof worldFromAscii>) => {
    const vs = [...w.villagers.values()];
    let m = Infinity;
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) m = Math.min(m, Math.hypot(vs[i].x - vs[j].x, vs[i].y - vs[j].y));
    return m;
  };

  it('standing people of different teams slide apart', () => {
    const w = worldFromAscii(BLANK(40, 30, { '5,5': '0', '30,20': '1' }), { teams: [0, 1] });
    w.addUnit(0, 'swordsman', 15.5, 15.5);
    w.addUnit(1, 'swordsman', 15.5, 15.5);
    for (let i = 0; i < 30; i++) w.update(0.1);
    const [a, b] = [w.teamSwordsmen(0)[0], w.teamSwordsmen(1)[0]];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(0.49);
  });

  it('a crowd of soldiers attacking one building spread round it, none on top of another', () => {
    const w = worldFromAscii(BLANK(40, 30, { '5,5': '0', '30,20': '1' }), { teams: [0, 1] });
    w.getTeam(1).resources.wood = 500;
    w.placeBuilding(1, 'house', 20, 12);
    const house = w.teamBuildings(1, 'house')[0];
    house.hp = house.maxHp = 100000;
    for (let i = 0; i < 8; i++) w.addUnit(0, 'swordsman', 14 + (i % 2) * 0.1, 13 + i * 0.1);
    w.commandAttack(0, w.teamSwordsmen(0).map((u) => u.id), house.id);
    for (let i = 0; i < 400; i++) w.update(0.1);
    expect(gaps(w) >= 0.45).toBe(true);
    expect(w.teamSwordsmen(0).filter((u) => u.state === 'attacking').length).toBeGreaterThanOrEqual(6); // and they are still fighting, not jittering in and out of reach
  });

  it('a group sent to one tile ends up standing apart', () => {
    const w = worldFromAscii(BLANK(40, 30, { '5,5': '0', '30,20': '1' }), { teams: [0, 1] });
    for (let i = 0; i < 6; i++) w.addUnit(0, 'spearman', 10 + i * 0.3, 10);
    w.commandMove(0, w.teamSpearmen(0).map((u) => u.id), { x: 25, y: 15 });
    for (let i = 0; i < 400; i++) w.update(0.1);
    expect(gaps(w) >= 0.45).toBe(true);
  });
});
