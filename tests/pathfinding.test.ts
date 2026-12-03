import { findPath, type PathGrid } from '../src/core/pathfinding';

function grid(rows: string[]): PathGrid {
  return {
    width: rows[0].length,
    height: rows.length,
    isWalkable: (x, y) => rows[y]?.[x] === '.',
  };
}
const at = (x: number, y: number) => (px: number, py: number) => px === x && py === y;

describe('findPath', () => {
  it('returns [] when already at the goal', () => {
    expect(findPath(grid(['...']), { x: 1, y: 0 }, at(1, 0))).toEqual([]);
  });

  it('finds a straight path, excluding the start', () => {
    const p = findPath(grid(['.....']), { x: 0, y: 0 }, at(4, 0))!;
    expect(p.map((t) => t.x)).toEqual([1, 2, 3, 4]);
  });

  it('walks around obstacles', () => {
    const g = grid([
      '..#..',
      '..#..',
      '.....',
    ]);
    const p = findPath(g, { x: 0, y: 0 }, at(4, 0))!;
    expect(p.length > 0).toBeTruthy();
    expect(p.every((t) => g.isWalkable(t.x, t.y))).toBeTruthy();
    expect(p[p.length - 1]).toEqual({ x: 4, y: 0 });
  });

  it('returns null when the goal is walled off', () => {
    const g = grid([
      '.#.',
      '.#.',
    ]);
    expect(findPath(g, { x: 0, y: 0 }, at(2, 0))).toBe(null);
  });

  it('does not cut corners diagonally', () => {
    const g = grid([
      '.#',
      '#.',
    ]);
    expect(findPath(g, { x: 0, y: 0 }, at(1, 1))).toBe(null);
  });

  it('takes diagonals when open', () => {
    const p = findPath(grid(['...', '...', '...']), { x: 0, y: 0 }, at(2, 2))!;
    expect(p.length).toBe(2);
  });

  it('supports goal predicates (any tile next to a target)', () => {
    const g = grid(['.....']);
    const p = findPath(g, { x: 0, y: 0 }, (x) => x >= 3)!;
    expect(p[p.length - 1]).toEqual({ x: 3, y: 0 });
  });

  it('gives up after maxExpansions', () => {
    const g = grid(['..........']);
    expect(findPath(g, { x: 0, y: 0 }, at(9, 0), () => 0, 3)).toBe(null);
  });
});
