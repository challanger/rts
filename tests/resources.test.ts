import { START_RESOURCES, VILLAGER } from '../src/core/config';
import type { ResourceNode } from '../src/core/entities';
import type { World } from '../src/core/World';
import { BLANK, run, worldFromAscii } from './helpers';

const nodes = (w: World, kind: string): ResourceNode[] => [...w.resources.values()].filter((r) => r.kind === kind);
const villagers = (w: World) => [...w.villagers.values()];

describe('resource amounts', () => {
  it('are the design amounts: tree 20, gold 400, stone 400, berries 60, fish 60', () => {
    const rows = BLANK(30, 30, { '5,5': '0', '12,5': 'T', '12,9': 'G', '12,13': 'S', '12,17': 'B' });
    rows[20] = rows[20].slice(0, 12) + '~F~~' + rows[20].slice(16);
    const w = worldFromAscii(rows);
    expect(nodes(w, 'tree')[0].amount).toBe(20);
    expect(nodes(w, 'gold')[0].amount).toBe(400);
    expect(nodes(w, 'stone')[0].amount).toBe(400);
    expect(nodes(w, 'berries')[0].amount).toBe(60);
    expect(nodes(w, 'fish')[0].amount).toBe(60);
  });
});

describe('trees', () => {
  it('yield exactly 20 wood, then are removed and the tile opens up', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '12,5': 'T' }));
    const tree = nodes(w, 'tree')[0];
    w.commandGather(0, [villagers(w)[0].id], tree.id);
    run(w, 60);
    expect(w.resources.has(tree.id)).toBe(false);
    expect(w.isWalkable(12, 5)).toBe(true);
    expect(w.getTeam(0).resources.wood).toBe(START_RESOURCES.wood + 20);
  });

  it('a villager with a full load drops it off, then walks to the next closest tree', () => {
    const w = worldFromAscii(BLANK(40, 40, { '5,5': '0', '14,5': 'T', '14,8': 'T', '14,11': 'T' }));
    const [a, near, far] = nodes(w, 'tree');
    const v = villagers(w)[0];
    a.amount = VILLAGER.carryCapacity; // exactly one load, so the tree runs out just as the villager is full
    w.commandGather(0, [v.id], a.id);

    for (let i = 0; i < 600 && w.resources.has(a.id); i++) w.update(0.1);
    expect(w.resources.has(a.id)).toBe(false);
    expect(v.carrying.amount).toBe(VILLAGER.carryCapacity);
    expect(v.state).toBe('returning'); // unload first, don't carry a full load to the next tree

    for (let i = 0; i < 600 && v.carrying.amount > 0; i++) w.update(0.1);
    expect(w.getTeam(0).resources.wood).toBe(START_RESOURCES.wood + VILLAGER.carryCapacity);
    expect(v.targetId).toBe(near.id); // nearest to the tree that ran out, not the farther one
    expect(v.targetId).not.toBe(far.id);
    expect(['toResource', 'gathering']).toContain(v.state);
  });

  it('keep working through a whole grove, one tree at a time', () => {
    const rows = BLANK(40, 40, { '5,5': '0' });
    const put = (x: number, y: number) => (rows[y] = rows[y].slice(0, x) + 'T' + rows[y].slice(x + 1));
    for (const [x, y] of [[14, 5], [15, 5], [14, 6], [15, 6], [16, 5]]) put(x, y);
    const w = worldFromAscii(rows);
    w.commandGather(0, [villagers(w)[0].id], nodes(w, 'tree')[0].id);
    run(w, 300);
    expect(nodes(w, 'tree').length).toBe(0);
    expect(w.getTeam(0).resources.wood).toBe(START_RESOURCES.wood + 100);
    expect(villagers(w)[0].state).toBe('idle');
  });

  it('do not send a villager to a tree that is far away; they deliver and wait', () => {
    const w = worldFromAscii(BLANK(60, 40, { '5,5': '0', '12,5': 'T', '40,5': 'T' }));
    const [near, far] = nodes(w, 'tree');
    const v = villagers(w)[0];
    w.commandGather(0, [v.id], near.id);
    run(w, 80);
    expect(v.state).toBe('idle');
    expect(v.targetId).toBeNull();
    expect(w.resources.has(far.id)).toBe(true);
    expect(w.getTeam(0).resources.wood).toBe(START_RESOURCES.wood + 20);
  });
});

describe('mines', () => {
  for (const [ch, kind, type] of [['G', 'gold', 'gold'], ['S', 'stone', 'stone']] as const) {
    it(`a ${kind} mine holds 400, then is removed`, () => {
      const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '12,6': ch }));
      const mine = nodes(w, kind)[0];
      w.commandGather(0, villagers(w).map((v) => v.id), mine.id);
      run(w, 400);
      expect(w.resources.has(mine.id)).toBe(false);
      expect(w.getTeam(0).resources.get(type)).toBe(START_RESOURCES[type] + 400);
      expect(villagers(w).every((v) => v.state === 'idle')).toBe(true);
    });
  }
});

describe('food sources', () => {
  it('a berry bush holds 60, then is removed', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '11,6': 'B' }));
    const bush = nodes(w, 'berries')[0];
    w.commandGather(0, [villagers(w)[0].id], bush.id);
    run(w, 120);
    expect(w.resources.has(bush.id)).toBe(false);
    expect(w.getTeam(0).resources.food).toBe(START_RESOURCES.food + 60);
  });

  it('a fish pod holds 60, then is removed (the water stays water)', () => {
    const rows = BLANK(30, 30, { '5,5': '0' }).map((r, y) => (y >= 4 && y <= 8 ? r.slice(0, 14) + '~'.repeat(16) : r));
    rows[6] = rows[6].slice(0, 14) + 'F' + rows[6].slice(15);
    const w = worldFromAscii(rows);
    const fish = nodes(w, 'fish')[0];
    w.commandGather(0, [villagers(w)[0].id], fish.id);
    run(w, 120);
    expect(w.resources.has(fish.id)).toBe(false);
    expect(w.getTeam(0).resources.food).toBe(START_RESOURCES.food + 60);
    expect(w.isWalkable(14, 6)).toBe(false);
  });
});

describe('choosing the next node', () => {
  it('prefers the nearby node that is closest to the town hall, not closest to the old node', () => {
    const w = worldFromAscii(BLANK(40, 20, { '5,5': '0', '20,5': 'T', '21,5': 'T', '19,9': 'T' }));
    const byPos = (x: number, y: number) => nodes(w, 'tree').find((t) => t.x === x && t.y === y)!;
    const [first, beyond, closer] = [byPos(20, 5), byPos(21, 5), byPos(19, 9)];
    const v = villagers(w)[0];
    w.commandGather(0, [v.id], first.id);
    for (let i = 0; i < 1500 && (v.targetId === first.id || v.targetId === null); i++) w.update(0.1);
    expect(w.resources.has(first.id)).toBe(false);
    expect(v.targetId).toBe(closer.id);
    expect(v.targetId).not.toBe(beyond.id); // adjacent to the depleted tree, but farther from home
  });
});

describe('carried load', () => {
  it('remembers what it was harvested from, and clears on drop-off', () => {
    const w = worldFromAscii(BLANK(30, 20, { '5,5': '0', '12,5': 'B' }));
    const v = villagers(w)[0];
    w.commandGather(0, [v.id], nodes(w, 'berries')[0].id);
    for (let i = 0; i < 400 && v.carrying.amount < 3; i++) w.update(0.1);
    expect(v.carrying.source).toBe('berries');
    expect(v.carrying.type).toBe('food');
    for (let i = 0; i < 2000 && v.carrying.amount > 0; i++) w.update(0.1);
    expect(v.carrying.source).toBeNull();
  });
});
