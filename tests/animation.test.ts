import { ARM_STEPS, CYCLE, NET_SIZE, SHOULDER, armFrame, carryIcon, handAt, chopAngle, netAt, nextFacing, toolFor, villagerPose, type PoseInput } from '../src/game/animation';

const base: PoseInput = { state: 'gathering', targetKind: 'tree', time: 0, id: 1, facing: 1 };
/** Sample a full cycle of a pose property. */
const sample = (input: Partial<PoseInput>, n = 200) => {
  const tool = toolFor(input.targetKind ?? 'tree')!;
  return Array.from({ length: n }, (_, k) => villagerPose({ ...base, ...input, time: (k / n) * CYCLE[tool] - base.id * 0.37 }));
};

describe('toolFor', () => {
  it('maps work to tools', () => {
    expect(toolFor('tree')).toBe('axe');
    expect(toolFor('stone')).toBe('pickaxe');
    expect(toolFor('gold')).toBe('pickaxe');
    expect(toolFor('farm')).toBe('rake');
    expect(toolFor('fish')).toBe('net');
    expect(toolFor('berries')).toBe('basket');
    expect(toolFor(null)).toBeNull();
  });
});

describe('villagerPose', () => {
  it('shows the right tool while gathering, and none otherwise', () => {
    expect(villagerPose({ ...base, targetKind: 'tree' }).arm.tool).toBe('axe');
    expect(villagerPose({ ...base, targetKind: 'gold' }).arm.tool).toBe('pickaxe');
    expect(villagerPose({ ...base, targetKind: 'stone' }).arm.tool).toBe('pickaxe');
    expect(villagerPose({ ...base, targetKind: 'farm' }).arm.tool).toBe('rake');
    for (const state of ['idle', 'moving', 'toResource', 'returning', 'fleeing'] as const) {
      const p = villagerPose({ ...base, state });
      expect(p.arm.tool).toBeNull();
      expect(p.net).toBeNull();
    }
  });

  it('fishing shows a net, not a handheld tool', () => {
    const p = villagerPose({ ...base, targetKind: 'fish', targetDx: 40, targetDy: 10 });
    expect(p.arm.tool).toBeNull();
    expect(p.net).not.toBeNull();
  });

  it('chopping swings the arm and axe together up over the shoulder, then forward and down', () => {
    const angles = sample({ targetKind: 'tree' }).map((p) => p.arm.angle);
    expect(Math.max(...angles)).toBeGreaterThan(Math.PI + 0.7); // raised overhead, behind the head
    expect(Math.min(...angles)).toBeLessThan(1.7); // strike: out in front
  });

  it('the hand stays attached to the shoulder at arm length', () => {
    for (const p of sample({ targetKind: 'tree' }, 50)) {
      expect(Math.hypot(p.hand.x - SHOULDER.x, p.hand.y - SHOULDER.y)).toBeCloseTo(7, 6);
    }
  });

  it('is periodic', () => {
    const a = villagerPose({ ...base, targetKind: 'gold', time: 3.2 });
    const b = villagerPose({ ...base, targetKind: 'gold', time: 3.2 + CYCLE.pickaxe * 4 });
    expect(a.arm.angle).toBeCloseTo(b.arm.angle, 6);
  });

  it('raking reaches out and drags back', () => {
    const xs = sample({ targetKind: 'farm' }).map((p) => p.arm.angle);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.4);
  });

  it('mirrors for a villager facing left', () => {
    const r = villagerPose({ ...base, time: 0.3, facing: 1 });
    const l = villagerPose({ ...base, time: 0.3, facing: -1 });
    expect(l.flip).toBe(-1);
    expect(l.arm.angle).toBeCloseTo(r.arm.angle, 9); // the arm sprite is mirrored by the renderer, same swing angle
    expect(l.hand.x).toBeCloseTo(-r.hand.x, 9);
  });

  it('idle villagers only breathe, walking ones hop', () => {
    const idle = Array.from({ length: 50 }, (_, k) => villagerPose({ ...base, state: 'idle', time: k * 0.1 }).bobY);
    expect(Math.max(...idle.map(Math.abs))).toBeLessThan(0.5);
    const walk = Array.from({ length: 50 }, (_, k) => villagerPose({ ...base, state: 'moving', time: k * 0.1 }).bobY);
    expect(Math.min(...walk)).toBeLessThan(-0.5);
    expect(Math.max(...walk)).toBeLessThanOrEqual(0);
  });
});

describe('net throw', () => {
  const end = { x: 40, y: 8 };
  it('starts at the hand, flies out opening up, lands on the target, then is hauled back', () => {
    const held = netAt(0.1, end);
    expect(held.scale).toBeLessThan(0.5);
    const landed = netAt(0.6, end);
    expect(landed.x).toBeCloseTo(end.x, 6);
    expect(landed.y).toBeCloseTo(end.y, 6);
    expect(landed.scale).toBeGreaterThan(0.9 * NET_SIZE);
    expect(landed.scale).toBeLessThan(0.7); // a third smaller than the original full-size net
    const back = netAt(0.999, end);
    expect(Math.hypot(back.x - held.x, back.y - held.y)).toBeLessThan(2);
    expect(back.scale).toBeLessThan(0.5);
  });

  it('arcs above the line between hand and target mid-flight', () => {
    const mid = netAt(0.42, end);
    const hand = netAt(0, end);
    const straightY = (hand.y + end.y) / 2;
    expect(mid.y).toBeLessThan(straightY);
  });

  it('is aimed at the fish in the pose', () => {
    const samples = sample({ targetKind: 'fish', targetDx: 48, targetDy: 0 }, 400).map((p) => p.net!);
    const farthest = Math.max(...samples.map((n) => n.x));
    expect(farthest).toBeGreaterThan(40);
    expect(Math.max(...samples.map((n) => n.scale))).toBeGreaterThan(0.9 * NET_SIZE);
  });
});

describe('chopAngle / nextFacing', () => {
  it('chopAngle is continuous at the phase boundaries', () => {
    for (const edge of [0.55, 0.7]) expect(Math.abs(chopAngle(edge - 1e-6) - chopAngle(edge + 1e-6))).toBeLessThan(0.01);
  });
  it('keeps facing on tiny movements, turns on clear ones', () => {
    expect(nextFacing(1, 0.1)).toBe(1);
    expect(nextFacing(1, -3)).toBe(-1);
    expect(nextFacing(-1, 3)).toBe(1);
  });
});

describe('berry picking', () => {
  it('shows a basket that reaches towards the bush and back', () => {
    const xs = [0, 0.25, 0.5, 0.75].map((t) => villagerPose({ ...base, targetKind: 'berries', time: t * CYCLE.basket }).hand.x);
    expect(villagerPose({ ...base, targetKind: 'berries' }).arm.tool).toBe('basket');
    expect(Math.max(...xs)).toBeGreaterThan(Math.min(...xs) + 3);
  });
});

describe('carryIcon', () => {
  it('picks an icon by load and where it came from', () => {
    expect(carryIcon('wood', 'tree')).toBe('wood');
    expect(carryIcon('gold', 'gold')).toBe('gold');
    expect(carryIcon('stone', 'stone')).toBe('stone');
    expect(carryIcon('food', 'berries')).toBe('berries');
    expect(carryIcon('food', 'fish')).toBe('fish');
    expect(carryIcon('food', 'farm')).toBe('wheat');
    expect(carryIcon(null, null)).toBeNull();
  });
});

describe('arm swing', () => {
  it('walking swings an empty hand, idle hangs it down', () => {
    const walk = Array.from({ length: 60 }, (_, k) => villagerPose({ ...base, state: 'moving', time: k * 0.05 }).arm);
    expect(walk.every((a) => a.tool === null)).toBe(true);
    expect(Math.max(...walk.map((a) => a.angle)) - Math.min(...walk.map((a) => a.angle))).toBeGreaterThan(0.6);
    expect(Math.abs(villagerPose({ ...base, state: 'idle' }).arm.angle)).toBeLessThan(0.2);
  });

  it('fishing winds the arm back, throws it forward, and hauls it in', () => {
    const arm = sample({ targetKind: 'fish', targetDx: 40, targetDy: 0 }, 400).map((p) => p.arm.angle);
    expect(Math.min(...arm)).toBeLessThan(-0.8);
    expect(Math.max(...arm)).toBeGreaterThan(1.8);
  });

  it('the net starts at the hand that holds the rope', () => {
    const p = villagerPose({ ...base, targetKind: 'fish', targetDx: 40, targetDy: 0, time: 0.05 - base.id * 0.37 });
    expect(Math.hypot(p.net!.x - p.hand.x, p.net!.y - p.hand.y)).toBeLessThan(0.5);
  });
});

describe('armFrame', () => {
  it('maps angles to pre-drawn frames, wrapping around the circle', () => {
    expect(armFrame(0)).toBe(0);
    expect(armFrame(Math.PI)).toBe(ARM_STEPS / 2);
    expect(armFrame(-Math.PI / 2)).toBe((ARM_STEPS * 3) / 4);
    expect(armFrame(2 * Math.PI + 0.001)).toBe(0);
    for (let a = -10; a < 10; a += 0.37) expect(armFrame(a)).toBeGreaterThanOrEqual(0);
  });
  it('handAt points where the angle says', () => {
    expect(handAt(0).y).toBeGreaterThan(SHOULDER.y); // hanging down
    expect(handAt(Math.PI).y).toBeLessThan(SHOULDER.y); // raised
    expect(handAt(Math.PI / 2).x).toBeGreaterThan(SHOULDER.x); // out in front
  });
});

describe('spearman poses', () => {
  const base = { time: 3, id: 5, facing: 1 as const, targetKind: null, role: 'spearman' as const };
  it('carries a spear upright when standing and walking', () => {
    for (const state of ['idle', 'moving', 'toPost'] as const) {
      const p = villagerPose({ ...base, state });
      expect(p.arm.tool).toBe('spear');
      expect(p.arm.angle).toBeGreaterThan(2.6);
    }
  });
  it('levels the spear to chase', () => {
    const p = villagerPose({ ...base, state: 'chasing' });
    expect(p.arm.tool).toBe('spear');
    expect(p.arm.angle).toBeLessThan(2);
    expect(p.arm.angle).toBeGreaterThan(1);
  });
  it('draws back, thrusts forward at the moment of the hit, then recovers', () => {
    const at = (swing: number) => villagerPose({ ...base, state: 'attacking', swing }).armShift.x;
    expect(at(0.3)).toBeLessThan(0); // drawn back
    expect(at(0.5)).toBeGreaterThan(5); // thrust: full reach when the spear lands (core hits at 0.5)
    expect(at(0.95)).toBeLessThan(at(0.5));
  });
  it('mirrors the thrust for a left-facing spearman', () => {
    const r = villagerPose({ ...base, state: 'attacking', swing: 0.5, facing: 1 }).armShift.x;
    const l = villagerPose({ ...base, state: 'attacking', swing: 0.5, facing: -1 }).armShift.x;
    expect(l).toBe(-r);
  });
  it('villagers still have no tool when idle', () => {
    expect(villagerPose({ ...base, role: 'villager', state: 'idle' }).arm.tool).toBe(null);
  });
});

describe('archer poses', () => {
  const base = { time: 3, id: 5, facing: 1 as const, targetKind: null, role: 'archer' as const };
  it('carries a bow whatever it is doing', () => {
    for (const state of ['idle', 'moving', 'chasing', 'attacking', 'toPost'] as const) expect(villagerPose({ ...base, state }).arm.tool).toBe('bow');
  });
  it('raises the bow to aim, and kicks back a little when the arrow is loosed', () => {
    const arm = (swing: number) => villagerPose({ ...base, state: 'attacking', swing }).arm.angle;
    expect(arm(0.3)).toBeGreaterThan(arm(0));
    expect(arm(0.4)).toBeGreaterThan(1.4);
    const kick = (swing: number) => villagerPose({ ...base, state: 'attacking', swing }).armShift.x;
    expect(kick(0.3)).toBe(0);
    expect(kick(0.62)).toBeLessThan(0);
    expect(kick(0.99)).toBeGreaterThan(kick(0.62));
  });
});

describe('swordsman poses', () => {
  const base = { time: 3, id: 5, facing: 1 as const, targetKind: null, role: 'swordsman' as const };
  it('carries a sword whatever it is doing', () => {
    for (const state of ['idle', 'moving', 'chasing', 'attacking', 'toPost'] as const) expect(villagerPose({ ...base, state }).arm.tool).toBe('sword');
  });
  it('raises the sword, then brings it down fast so it lands at the half-way mark', () => {
    const arm = (swing: number) => villagerPose({ ...base, state: 'attacking', swing }).arm.angle;
    expect(arm(0.35)).toBeGreaterThan(2.5); // overhead
    expect(arm(0.5)).toBeLessThan(1); // brought down
    expect(arm(0.95)).toBeGreaterThan(arm(0.5)); // recovering
  });
});
