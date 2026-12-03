/**
 * When a fish in a pod jumps. Pure: both renderers call `fishJump(time, id)` each frame.
 * Every pod jumps every 4.5 to 7.5 seconds (its own rhythm), the leap lasts a second: out of the water at the
 * left, up in an arc and back in on the right, with a ring of ripples at each end.
 */
export const FISH_JUMP = { minGap: 4.5, maxGap: 7.5, duration: 1.0, span: 22, height: 26 };

export interface FishJump {
  /** 0..1 through the leap. */
  t: number;
  /** Position relative to the pod's anchor, screen pixels (up is negative). */
  dx: number;
  dy: number;
  /** Rotation in radians, nose up while rising and down while falling (the sprite faces right). */
  angle: number;
  /** Ripple rings: where (dx) and how far they have grown, 0..1 (they fade as that reaches 1). */
  splashes: { dx: number; progress: number }[];
}

const hash = (n: number, k: number): number => {
  let h = (Math.imul(n + 1, 2654435761) ^ Math.imul(k + 7, 1597334677)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return (h % 10000) / 10000;
};

export const fishJumpGap = (id: number): number => FISH_JUMP.minGap + hash(id, 1) * (FISH_JUMP.maxGap - FISH_JUMP.minGap);

/** The leap in progress at `time` for the pod `id`, or null while the fish are under water. */
export function fishJump(time: number, id: number): FishJump | null {
  const gap = fishJumpGap(id);
  const phase = (time + hash(id, 2) * gap) % gap;
  if (phase >= FISH_JUMP.duration) return null;
  const t = phase / FISH_JUMP.duration;
  const x0 = -FISH_JUMP.span / 2, x1 = FISH_JUMP.span / 2;
  const splashes: FishJump['splashes'] = [];
  if (t < 0.4) splashes.push({ dx: x0, progress: t / 0.4 });
  if (t > 0.7) splashes.push({ dx: x1, progress: (t - 0.7) / 0.3 });
  return { t, dx: x0 + (x1 - x0) * t, dy: -2 - Math.sin(Math.PI * t) * FISH_JUMP.height, angle: -0.9 + 1.8 * t, splashes };
}
