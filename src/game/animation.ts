import type { VillagerState } from '../core/entities';
import type { GatherKind, ResourceType } from '../core/types';

/**
 * Pure animation maths (no Phaser, no DOM) so it is unit-tested and shared by the game and the preview.
 * Positions are pixels relative to the villager's feet, +x right, +y down, for a villager facing right;
 * a left-facing villager gets everything mirrored.
 *
 * The working arm and the tool it holds are one rigid piece that swings about the shoulder. Its angle is
 * measured from "hanging straight down": 0 = down, PI/2 = straight out in front, PI = straight up,
 * and positive swings the hand forward (the direction is (sin a, cos a) in screen coordinates).
 */

export type Tool = 'axe' | 'pickaxe' | 'rake' | 'net' | 'basket' | 'hammer' | 'spear' | 'bow' | 'sword';

export function toolFor(kind: GatherKind | null): Tool | null {
  switch (kind) {
    case 'tree':
      return 'axe';
    case 'stone':
    case 'gold':
      return 'pickaxe';
    case 'farm':
      return 'rake';
    case 'fish':
      return 'net';
    case 'berries':
      return 'basket';
    default:
      return null;
  }
}

/** Seconds per full work motion. */
export const CYCLE: Record<Tool, number> = { axe: 0.55, pickaxe: 0.6, rake: 0.85, net: 1.8, basket: 0.8, hammer: 0.7, spear: 1, bow: 1.2, sword: 1.1 };

export interface NetPose {
  x: number;
  y: number;
  scale: number;
  alpha: number;
  angle: number;
}

/** Tools that are held in the hand (the net is thrown, so the hand holds only its rope). */
export type HeldTool = Exclude<Tool, 'net'>;

export interface ArmPose {
  /** What the hand holds, or null for an empty hand. */
  tool: HeldTool | null;
  /** Swing angle about the shoulder, see the file comment. */
  angle: number;
}

export interface Pose {
  /** 1 = facing right, -1 = facing left (mirror the body and arm sprites). */
  flip: 1 | -1;
  /** Vertical offset of the whole body in px (+ is down). */
  bobY: number;
  arm: ArmPose;
  net: NetPose | null;
  /** Where the hand is right now (for drawing the net's rope). Already mirrored for `flip`. */
  hand: { x: number; y: number };
  /** The arm (and spear) is drawn this far from the shoulder: a spear thrust pushes it forward. Already mirrored. */
  armShift: { x: number; y: number };
}

/** Shoulder joint, from the feet, for a right-facing villager. */
export const SHOULDER = { x: 4.6, y: -16.5 };
/** Shoulder to hand, in px. The tool continues past the hand. */
export const ARM_LEN = 7;
/** The arm is pre-drawn at this many evenly spaced angles around the full circle. */
export const ARM_STEPS = 32;

/** Hand position for a swing angle (right-facing). */
export function handAt(angle: number): { x: number; y: number } {
  return { x: SHOULDER.x + ARM_LEN * Math.sin(angle), y: SHOULDER.y + ARM_LEN * Math.cos(angle) };
}

/** Which pre-drawn arm frame (0..ARM_STEPS-1) is closest to an angle. */
export function armFrame(angle: number): number {
  const turn = (((angle / (2 * Math.PI)) % 1) + 1) % 1;
  return Math.round(turn * ARM_STEPS) % ARM_STEPS;
}

export interface PoseInput {
  state: VillagerState;
  targetKind: GatherKind | null;
  /** World clock in seconds. */
  time: number;
  id: number;
  facing: 1 | -1;
  /** Spearmen carry a spear and fight; everybody else is a villager. */
  role?: 'villager' | 'spearman' | 'archer' | 'swordsman';
  /** How far into the current spear thrust or bow shot, 0..1 (the hit lands at 0.5). */
  swing?: number;
  /** Vector from the villager's feet to the thing being worked, in px (used to aim the net). */
  targetDx?: number;
  targetDy?: number;
}

/** Arm angle with the net held back, ready to throw. */
const NET_BACK = -1.0;
const HAND = handAt(NET_BACK);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;

/** Axe / pickaxe swing as an angle from straight up (clockwise = forward): slow wind-up, fast strike, recover. p in [0,1). */
export function chopAngle(p: number, raised = -0.9): number {
  if (p < 0.55) return lerp(0.3, raised, easeOut(p / 0.55));
  if (p < 0.7) return lerp(raised, 1.6, easeIn((p - 0.55) / 0.15));
  return lerp(1.6, 0.3, (p - 0.7) / 0.3);
}

/** The cast net is drawn at this fraction of the net sprite's full size. */
export const NET_SIZE = 2 / 3;

/** Net: where the cast net is and how open it is at phase p. */
export function netAt(p: number, end: { x: number; y: number }, hand: { x: number; y: number } = HAND): NetPose {
  if (p < 0.3) return { x: hand.x, y: hand.y, scale: 0.35 * NET_SIZE, alpha: 1, angle: 0 }; // held, arm drawn back
  if (p < 0.55) {
    const t = easeOut((p - 0.3) / 0.25); // thrown in an arc, opening up as it flies
    return { x: lerp(hand.x, end.x, t), y: lerp(hand.y, end.y, t) - 18 * Math.sin(Math.PI * t), scale: NET_SIZE * lerp(0.35, 1, t), alpha: 1, angle: t * 3 };
  }
  if (p < 0.8) return { x: end.x, y: end.y, scale: NET_SIZE * lerp(1, 0.92, (p - 0.55) / 0.25), alpha: 0.95, angle: 3 }; // floating on the water
  const t = (p - 0.8) / 0.2; // hauled back in, closing
  return { x: lerp(end.x, hand.x, t), y: lerp(end.y, hand.y, t), scale: NET_SIZE * lerp(0.92, 0.35, t), alpha: 1, angle: 3 + t };
}

const WALKING: ReadonlySet<VillagerState> = new Set(['moving', 'toResource', 'returning', 'fleeing', 'chasing', 'toPost']);

/** Spear held upright against the shoulder, tip up and a little forward. */
const SPEAR_UP = Math.PI - 0.25;

/** The arm of a swordsman: blade held low, raised overhead, brought down in a slash that lands at 0.5, then recovered. */
function swordsmanPose(i: PoseInput, pose: Pose, setArm: (angle: number, tool: HeldTool | null) => void): Pose {
  const f = i.facing;
  if (i.state === 'attacking') {
    const p = Math.min(0.999, Math.max(0, i.swing ?? 0));
    const angle = p < 0.35 ? lerp(1.2, 2.7, easeOut(p / 0.35)) : p < 0.5 ? lerp(2.7, 0.7, easeIn((p - 0.35) / 0.15)) : lerp(0.7, 1.2, (p - 0.5) / 0.5);
    const shift = p < 0.35 ? lerp(0, -2, p / 0.35) : p < 0.5 ? lerp(-2, 5, easeIn((p - 0.35) / 0.15)) : lerp(5, 0, (p - 0.5) / 0.5);
    setArm(angle, 'sword');
    pose.armShift = { x: shift * f, y: 0 };
    pose.bobY = p > 0.4 && p < 0.6 ? 1 : 0;
    return pose;
  }
  if (i.state === 'chasing' || WALKING.has(i.state)) {
    const rate = i.state === 'chasing' ? 14 : 10;
    pose.bobY = -Math.abs(Math.sin(i.time * rate + i.id)) * 1.6;
    setArm((i.state === 'chasing' ? 1.3 : 0.9) + 0.12 * Math.sin(i.time * rate * 0.5 + i.id), 'sword');
    return pose;
  }
  pose.bobY = Math.sin(i.time * 2 + i.id) * 0.4;
  setArm(0.8 + 0.03 * Math.sin(i.time * 2 + i.id), 'sword');
  return pose;
}

/** The arm of an archer: bow held low, raised level to aim, a small kick back when the arrow is loosed (at 0.5). */
function archerPose(i: PoseInput, pose: Pose, setArm: (angle: number, tool: HeldTool | null) => void): Pose {
  const f = i.facing;
  if (i.state === 'attacking') {
    const p = Math.min(0.999, Math.max(0, i.swing ?? 0));
    setArm(lerp(1.1, 1.55, easeOut(Math.min(1, p / 0.3))), 'bow'); // raise the bow
    const kick = p < 0.5 ? 0 : p < 0.62 ? lerp(0, -3, (p - 0.5) / 0.12) : lerp(-3, 0, (p - 0.62) / 0.38);
    pose.armShift = { x: kick * f, y: 0 };
    pose.bobY = 0;
    return pose;
  }
  if (WALKING.has(i.state)) {
    const rate = i.state === 'chasing' ? 14 : 10;
    pose.bobY = -Math.abs(Math.sin(i.time * rate + i.id)) * 1.6;
    setArm(0.7 + 0.15 * Math.sin(i.time * rate * 0.5 + i.id), 'bow');
    return pose;
  }
  pose.bobY = Math.sin(i.time * 2 + i.id) * 0.4;
  setArm(0.6 + 0.03 * Math.sin(i.time * 2 + i.id), 'bow');
  return pose;
}

/** The arm of a spearman: spear upright when standing or walking, levelled when chasing, thrust when attacking. */
function spearmanPose(i: PoseInput, pose: Pose, setArm: (angle: number, tool: HeldTool | null) => void): Pose {
  const f = i.facing;
  if (i.state === 'attacking') {
    const p = Math.min(0.999, Math.max(0, i.swing ?? 0));
    // draw back, thrust at the 0.5 mark where the hit lands, then recover
    const shift = p < 0.35 ? lerp(0, -4, easeOut(p / 0.35)) : p < 0.5 ? lerp(-4, 8, easeIn((p - 0.35) / 0.15)) : lerp(8, 0, (p - 0.5) / 0.5);
    setArm(1.4 + 0.1 * Math.sin(p * Math.PI), 'spear');
    pose.armShift = { x: shift * f, y: 0 };
    pose.bobY = p > 0.4 && p < 0.6 ? 1 : 0;
    return pose;
  }
  if (i.state === 'chasing') {
    const rate = 14;
    pose.bobY = -Math.abs(Math.sin(i.time * rate + i.id)) * 1.6;
    setArm(1.5, 'spear');
    return pose;
  }
  if (WALKING.has(i.state)) {
    const rate = i.state === 'fleeing' ? 16 : 10;
    pose.bobY = -Math.abs(Math.sin(i.time * rate + i.id)) * 1.6;
    setArm(SPEAR_UP + 0.08 * Math.sin(i.time * rate * 0.5 + i.id), 'spear');
    return pose;
  }
  pose.bobY = Math.sin(i.time * 2 + i.id) * 0.4;
  setArm(SPEAR_UP + 0.02 * Math.sin(i.time * 2 + i.id), 'spear');
  return pose;
}

export function villagerPose(i: PoseInput): Pose {
  const f = i.facing;
  const pose: Pose = { flip: f, bobY: 0, arm: { tool: null, angle: 0.08 }, net: null, hand: { x: handAt(0.08).x * f, y: handAt(0.08).y }, armShift: { x: 0, y: 0 } };
  const setArm = (angle: number, tool: HeldTool | null) => {
    pose.arm = { tool, angle };
    const h = handAt(angle);
    pose.hand = { x: h.x * f, y: h.y };
  };

  if (i.role === 'spearman') return spearmanPose(i, pose, setArm);
  if (i.role === 'archer') return archerPose(i, pose, setArm);
  if (i.role === 'swordsman') return swordsmanPose(i, pose, setArm);
  if (WALKING.has(i.state)) {
    const rate = i.state === 'fleeing' ? 16 : 10;
    pose.bobY = -Math.abs(Math.sin(i.time * rate + i.id)) * 1.6;
    setArm((i.state === 'fleeing' ? 0.8 : 0.5) * Math.sin(i.time * rate * 0.5 + i.id + Math.PI / 2), null); // arm swings as they walk
    return pose;
  }
  if (i.state === 'idle') {
    pose.bobY = Math.sin(i.time * 2 + i.id) * 0.4; // gentle breathing while waiting for orders
    setArm(0.08 + 0.04 * Math.sin(i.time * 2 + i.id), null);
    return pose;
  }
  if (i.state === 'building' || i.state === 'demolishing') {
    const period = CYCLE.hammer;
    const p = ((((i.time + i.id * 0.37) % period) + period) % period) / period;
    setArm(Math.PI - chopAngle(p, -0.5), 'hammer'); // raise the hammer over the shoulder, then strike down
    pose.bobY = p > 0.66 && p < 0.8 ? 1.2 : 0;
    return pose;
  }
  if (i.state !== 'gathering') return pose;

  const tool = toolFor(i.targetKind);
  if (!tool) return pose;

  const period = CYCLE[tool];
  const p = ((((i.time + i.id * 0.37) % period) + period) % period) / period;

  if (tool === 'axe' || tool === 'pickaxe') {
    setArm(Math.PI - chopAngle(p, tool === 'axe' ? -0.9 : -1.15), tool); // whole arm + tool swings over the shoulder
    pose.bobY = p > 0.66 && p < 0.8 ? 1.5 : 0; // dips into the blow
  } else if (tool === 'basket') {
    // Reach into the bush with the hand, pluck, and bring the berries back to the body.
    const reach = 0.5 - 0.5 * Math.cos(2 * Math.PI * p); // 0..1..0
    setArm(0.35 + 0.9 * reach, tool);
    pose.bobY = 1.2 + 1.2 * reach; // stooping over the bush
  } else if (tool === 'rake') {
    setArm(0.95 + 0.3 * Math.cos(2 * Math.PI * p), tool); // reach out, drag back
    pose.bobY = 0.8 * Math.sin(4 * Math.PI * p);
  } else {
    const dx = i.targetDx ?? 30 * f;
    const dy = i.targetDy ?? 0;
    const len = Math.max(1, Math.hypot(dx, dy));
    const reach = Math.min(70, Math.max(22, len));
    // The arm winds back, whips forward to throw, holds the rope while the net floats, then hauls it in.
    let a = NET_BACK;
    if (p >= 0.3 && p < 0.55) a = lerp(NET_BACK, 2.0, easeOut((p - 0.3) / 0.25));
    else if (p >= 0.55 && p < 0.8) a = lerp(2.0, 1.4, (p - 0.55) / 0.25);
    else if (p >= 0.8) a = lerp(1.4, NET_BACK, (p - 0.8) / 0.2);
    setArm(a, null);
    pose.net = netAt(p, { x: (dx / len) * reach, y: (dy / len) * reach }, { x: HAND.x * f, y: HAND.y });
    pose.net.angle *= f;
    pose.bobY = p > 0.28 && p < 0.5 ? 1 : 0; // lean into the throw
  }
  return pose;
}

/** Icon shown above a villager's head while hauling a load home. */
export type CarryIcon = 'wood' | 'gold' | 'stone' | 'berries' | 'fish' | 'wheat';

export function carryIcon(type: ResourceType | null, source: GatherKind | null): CarryIcon | null {
  if (!type) return null;
  if (type === 'food') return source === 'berries' ? 'berries' : source === 'fish' ? 'fish' : 'wheat';
  return type;
}

/** Keep facing the same way unless there is a clear horizontal movement/target direction. */
export function nextFacing(prev: 1 | -1, dx: number): 1 | -1 {
  if (Math.abs(dx) < 0.5) return prev;
  return dx > 0 ? 1 : -1;
}
