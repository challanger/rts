import type { TeamId } from './types';
import type { World } from './World';

/**
 * Every tile a person standing at (sx, sy) can walk to right now (4-connected, round trees, water and buildings), as a
 * flag per tile (index y * width + x). One sweep costs a few thousand steps; a failed route search costs far more, so ask
 * this first. With `through`, other teams' finished walls and gates count as open ground.
 */
export function reachableFrom(world: World, sx: number, sy: number, through?: TeamId): Uint8Array {
  if (through !== undefined) return world.passingDefences(through, () => reachableFrom(world, sx, sy));
  const { width, height } = world.map;
  const seen = new Uint8Array(width * height);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return seen;
  const queue: number[] = [sy * width + sx];
  seen[sy * width + sx] = 1;
  const push = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height || seen[y * width + x] || !world.isWalkable(x, y)) return;
    seen[y * width + x] = 1;
    queue.push(y * width + x);
  };
  for (let i = 0; i < queue.length; i++) {
    const x = queue[i] % width, y = Math.floor(queue[i] / width);
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
  return seen;
}
