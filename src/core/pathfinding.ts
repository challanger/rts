import type { Vec2 } from './types';

export interface PathGrid {
  readonly width: number;
  readonly height: number;
  isWalkable(x: number, y: number): boolean;
  /** Optional: tiles that may be walked through but not ended on (a goal there is skipped). */
  canStop?(x: number, y: number): boolean;
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** Minimal binary min-heap keyed on a numeric priority. */
class MinHeap {
  private pri: number[] = [];
  private val: number[] = [];
  get size(): number {
    return this.val.length;
  }
  push(priority: number, value: number): void {
    let i = this.val.length;
    this.pri.push(priority);
    this.val.push(value);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.pri[p] <= this.pri[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): number {
    const top = this.val[0];
    const lastP = this.pri.pop()!;
    const lastV = this.val.pop()!;
    if (this.val.length > 0) {
      this.pri[0] = lastP;
      this.val[0] = lastV;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.val.length && this.pri[l] < this.pri[m]) m = l;
        if (r < this.val.length && this.pri[r] < this.pri[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number): void {
    [this.pri[a], this.pri[b]] = [this.pri[b], this.pri[a]];
    [this.val[a], this.val[b]] = [this.val[b], this.val[a]];
  }
}

/**
 * A* over a tile grid with 8-way movement (no corner cutting).
 *
 * @param isGoal   goal predicate, so a goal can be "any tile next to this building"
 * @param heuristic must not overestimate the remaining cost (default 0 = Dijkstra)
 * @returns tiles to walk through, excluding the start; [] if already at a goal; null if unreachable
 */
export function findPath(
  grid: PathGrid,
  start: Vec2,
  isGoal: (x: number, y: number) => boolean,
  heuristic: (x: number, y: number) => number = () => 0,
  maxExpansions = Infinity,
): Vec2[] | null {
  const { width, height } = grid;
  if (start.x < 0 || start.y < 0 || start.x >= width || start.y >= height) return null;
  const goal = (x: number, y: number): boolean => isGoal(x, y) && (grid.canStop ? grid.canStop(x, y) : true);
  if (goal(start.x, start.y)) return [];

  const n = width * height;
  const g = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new MinHeap();

  const si = start.y * width + start.x;
  g[si] = 0;
  open.push(heuristic(start.x, start.y), si);

  let expansions = 0;
  while (open.size > 0) {
    const cur = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % width;
    const cy = (cur - cx) / width;

    if (goal(cx, cy)) {
      const path: Vec2[] = [];
      for (let i = cur; i !== si; i = from[i]) path.push({ x: i % width, y: Math.floor(i / width) });
      return path.reverse();
    }
    if (++expansions > maxExpansions) return null;

    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (!grid.isWalkable(nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!grid.isWalkable(cx + dx, cy) || !grid.isWalkable(cx, cy + dy))) continue;
      const ni = ny * width + nx;
      if (closed[ni]) continue;
      const ng = g[cur] + cost;
      if (ng < g[ni]) {
        g[ni] = ng;
        from[ni] = cur;
        open.push(ng + heuristic(nx, ny), ni);
      }
    }
  }
  return null;
}
