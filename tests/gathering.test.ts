import { VILLAGER } from '../src/core/config';
import type { Villager } from '../src/core/entities';
import type { ResourceNode } from '../src/core/entities';
import type { World } from '../src/core/World';
import { BLANK, run, withVillagers, worldFromAscii } from './helpers';

const first = (w: World): Villager => [...w.villagers.values()][0];
const node = (w: World, kind: string): ResourceNode => [...w.resources.values()].find((r) => r.kind === kind)!;

describe('gathering', () => {
  it('a villager harvests wood and delivers it to the town hall', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '12,5': 'T' }));
    const v = first(w);
    const before = w.getTeam(0).resources.wood;
    expect(w.commandGather(0, [v.id], node(w, 'tree').id).ok).toBeTruthy();
    run(w, 40);
    expect(w.getTeam(0).resources.wood > before).toBeTruthy();
    expect(w.getTeam(0).gathered.wood > 0).toBeTruthy();
  });

  it('carries up to capacity then returns', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '12,5': 'T' }));
    const v = first(w);
    node(w, 'tree').amount = 5 * VILLAGER.carryCapacity; // more than one load
    w.commandGather(0, [v.id], node(w, 'tree').id);
    let sawReturn = false;
    for (let i = 0; i < 400 && !sawReturn; i++) {
      w.update(0.1);
      if (v.state === 'returning') {
        sawReturn = true;
        expect(v.carrying.amount).toBe(VILLAGER.carryCapacity);
      }
    }
    expect(sawReturn).toBeTruthy();
  });

  for (const [ch, kind, type] of [
    ['G', 'gold', 'gold'],
    ['S', 'stone', 'stone'],
    ['B', 'berries', 'food'],
  ] as const) {
    it(`harvests ${kind} into ${type}`, () => {
      const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '11,6': ch }));
      const before = w.getTeam(0).resources.get(type);
      w.commandGather(0, [first(w).id], node(w, kind).id);
      run(w, 40);
      expect(w.getTeam(0).resources.get(type) > before).toBeTruthy();
    });
  }

  it('fishes from the shore (fish tile is water, unwalkable)', () => {
    const rows = BLANK(30, 30, { '5,5': '0' }).map((r, y) => (y >= 4 && y <= 8 ? r.slice(0, 14) + '~~~~~~~~~~~~~~~~'.slice(0, 16) : r));
    rows[6] = rows[6].slice(0, 14) + 'F' + rows[6].slice(15); // pod on the water's edge, shore at x=13
    const w = worldFromAscii(rows);
    const before = w.getTeam(0).resources.food;
    const fish = node(w, 'fish');
    expect(w.commandGather(0, [first(w).id], fish.id).ok).toBeTruthy();
    run(w, 45);
    expect(w.getTeam(0).resources.food > before).toBeTruthy();
  });

  it('removes a depleted node, frees its tile and sends the villager to a neighbouring tree', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '11,5': 'T', '11,8': 'T' }));
    const [a, b] = [...w.resources.values()];
    a.amount = 3;
    const v = first(w);
    w.commandGather(0, [v.id], a.id);
    run(w, 10);
    expect(w.resources.has(a.id)).toBe(false);
    expect(w.isWalkable(a.x, a.y)).toBe(true);
    expect(v.targetId).toBe(b.id);
  });

  it('goes idle when nothing is left to harvest', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '11,5': 'T' }));
    const t = node(w, 'tree');
    t.amount = 2;
    const v = first(w);
    w.commandGather(0, [v.id], t.id);
    run(w, 60);
    expect(v.state).toBe('idle');
    expect(w.getTeam(0).resources.wood >= 202).toBeTruthy(); // the 2 wood made it home
  });

  it('respects gatherer slots, spilling extras to another node', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '11,5': 'G', '11,9': 'G' }));
    withVillagers(w, 0, 3);
    const golds = [...w.resources.values()];
    golds[0].maxGatherers = 1;
    const vs = [...w.villagers.values()];
    w.commandGather(0, vs.map((v) => v.id), golds[0].id);
    expect(golds[0].gatherers.size).toBe(1);
    expect(golds[1].gatherers.size).toBe(2);
  });

  it('switching resource type discards the old load', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '11,5': 'T', '11,9': 'G' }));
    const v = first(w);
    v.carrying = { type: 'wood', amount: 5, source: 'tree' };
    w.commandGather(0, [v.id], node(w, 'gold').id);
    expect(v.carrying.type).toBe(null);
  });

  it('rejects commands for resources that do not exist', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    expect(w.commandGather(0, [first(w).id], 9999).ok).toBe(false);
  });

  it('unreachable (buried) trees fall back to a reachable one', () => {
    const rows = BLANK(30, 30, { '5,5': '0' });
    const put = (x: number, y: number, c: string) => (rows[y] = rows[y].slice(0, x) + c + rows[y].slice(x + 1));
    for (let y = 14; y <= 16; y++) for (let x = 14; x <= 16; x++) put(x, y, 'T');
    const w = worldFromAscii(rows);
    const buried = [...w.resources.values()].find((r) => r.x === 15 && r.y === 15)!;
    const v = first(w);
    expect(w.commandGather(0, [v.id], buried.id).ok).toBeTruthy();
    expect(v.targetId).not.toBe(buried.id);
  });
});

describe('farms', () => {
  it('a villager farms food and returns it to the town hall', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    w.getTeam(0).resources.wood = 500;
    w.placeBuilding(0, 'farm', 10, 5);
    const farm = [...w.buildings.values()].find((b) => b.type === 'farm')!;
    const before = w.getTeam(0).resources.food;
    expect(w.commandGather(0, [first(w).id], farm.id).ok).toBeTruthy();
    run(w, 40);
    expect(w.getTeam(0).resources.food > before).toBeTruthy();
  });

  it('allows only one farmer per farm', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    w.getTeam(0).resources.wood = 500;
    w.placeBuilding(0, 'farm', 10, 5);
    const farm = [...w.buildings.values()].find((b) => b.type === 'farm')!;
    const vs = [...w.villagers.values()];
    expect(w.commandGather(0, vs.map((v) => v.id), farm.id).ok).toBeTruthy();
    expect(farm.farm!.gatherers.size).toBe(1);
    expect(vs.filter((v) => v.state === 'idle').length).toBe(vs.length - 1);
  });

  it('a depleted farm disappears and frees the farmer', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    w.getTeam(0).resources.wood = 500;
    w.placeBuilding(0, 'farm', 10, 5);
    const farm = [...w.buildings.values()].find((b) => b.type === 'farm')!;
    farm.farm!.amount = 3;
    const v = first(w);
    w.commandGather(0, [v.id], farm.id);
    run(w, 30);
    expect(w.buildings.has(farm.id)).toBe(false);
    expect(v.state).toBe('idle');
  });
});

describe('where villagers stand while working', () => {
  const stateAt = (w: World, v: Villager, until: (v: Villager) => boolean, max = 300) => {
    for (let i = 0; i < max && !until(v); i++) w.update(0.1);
  };

  it('a farmer walks onto the farm and works from inside it', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    w.getTeam(0).resources.wood = 500;
    w.placeBuilding(0, 'farm', 10, 5);
    const farm = [...w.buildings.values()].find((b) => b.type === 'farm')!;
    const v = first(w);
    w.commandGather(0, [v.id], farm.id);
    stateAt(w, v, (x) => x.state === 'gathering');
    expect(v.state).toBe('gathering');
    expect(Math.floor(v.x) >= farm.x && Math.floor(v.x) < farm.x + farm.w).toBe(true);
    expect(Math.floor(v.y) >= farm.y && Math.floor(v.y) < farm.y + farm.h).toBe(true);
  });

  it('farmland can be walked over, but nothing can be built on it', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0' }));
    w.getTeam(0).resources.wood = 500;
    w.placeBuilding(0, 'farm', 10, 5);
    expect(w.isWalkable(10, 5)).toBe(true);
    expect(w.canPlaceBuilding(0, 'house', 10, 5).ok).toBe(false);
    w.placeBuilding(0, 'house', 20, 5);
    expect(w.isWalkable(20, 5)).toBe(false); // other buildings still block
  });

  it('a berry picker stands to the side of the bush, close to it', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '14,12': 'B' }));
    const bush = node(w, 'berries');
    const v = first(w);
    w.commandGather(0, [v.id], bush.id);
    stateAt(w, v, (x) => x.state === 'gathering');
    stateAt(w, v, () => false, 20); // settle into place
    const dx = Math.floor(v.x) - bush.x;
    const dy = Math.floor(v.y) - bush.y;
    expect([`${1},${-1}`, `${-1},${1}`]).toContain(`${dx},${dy}`); // left or right of the bush on screen
    expect(Math.hypot(v.x - (bush.x + 0.5), v.y - (bush.y + 0.5))).toBeLessThan(1.2); // right next to it
    expect(v.state).toBe('gathering');
  });

  it('falls back to any neighbouring tile when both sides of the bush are blocked', () => {
    const w = worldFromAscii(BLANK(30, 30, { '5,5': '0', '14,12': 'B', '15,11': 'T', '13,13': 'T' }));
    const bush = node(w, 'berries');
    const v = first(w);
    expect(w.commandGather(0, [v.id], bush.id).ok).toBe(true);
    stateAt(w, v, (x) => x.state === 'gathering');
    expect(v.state).toBe('gathering');
  });
});
