import type { Rect, Vec2 } from './types';

export function rectContains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/** True if tile (x,y) is outside the rect but touches it (including diagonally). */
export function isAdjacentToRect(x: number, y: number, r: Rect): boolean {
  if (rectContains(r, x, y)) return false;
  return x >= r.x - 1 && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h;
}

/** Octile distance from tile (x,y) to the nearest tile of the rect (0 inside). */
export function distToRect(x: number, y: number, r: Rect): number {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w - 1));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h - 1));
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

export function rectCenter(r: Rect): Vec2 {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function tileOf(p: Vec2): Vec2 {
  return { x: Math.floor(p.x), y: Math.floor(p.y) };
}

/**
 * The tiles of a straight row from (x0, y0) to (x1, y1), both included: it runs along whichever axis the two points
 * are further apart on (ties go along x), so a drag that wanders a little still gives a straight wall.
 */
export function lineTiles(x0: number, y0: number, x1: number, y1: number): Vec2[] {
  const out: Vec2[] = [];
  if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
    const step = x1 >= x0 ? 1 : -1;
    for (let x = x0; x !== x1 + step; x += step) out.push({ x, y: y0 });
  } else {
    const step = y1 >= y0 ? 1 : -1;
    for (let y = y0; y !== y1 + step; y += step) out.push({ x: x0, y });
  }
  return out;
}
