/**
 * Isometric projection. The core simulation stays on a square grid; only drawing and picking are isometric.
 * A tile is a 64x32 diamond. Tile (tx, ty) maps so that +tx goes down-right on screen and +ty down-left.
 * "World px" are the Phaser world coordinates: always positive, with headroom above row 0 for tall sprites.
 */
export const HALF_W = 32;
export const HALF_H = 16;
/** Empty space above the top corner of the map so tall sprites (towers, trees) at the top edge are not cut off. */
export const ISO_TOP = 180;
/** Empty space below the map for the same reason. */
export const ISO_BOTTOM = 60;

export interface Px {
  x: number;
  y: number;
}

/** World px of the top corner of tile (tx, ty). Fractional tiles are fine: (tx+0.5, ty+0.5) is the tile centre. */
export function tileToWorld(tx: number, ty: number, mapHeight: number): Px {
  return { x: (tx - ty) * HALF_W + mapHeight * HALF_W, y: (tx + ty) * HALF_H + ISO_TOP };
}

/** Inverse of tileToWorld (fractional tile coordinates; floor them to get the tile under the point). */
export function worldToTile(wx: number, wy: number, mapHeight: number): Px {
  const u = (wx - mapHeight * HALF_W) / HALF_W; // tx - ty
  const v = (wy - ISO_TOP) / HALF_H; // tx + ty
  return { x: (u + v) / 2, y: (v - u) / 2 };
}

export function worldSize(mapWidth: number, mapHeight: number): { width: number; height: number } {
  return { width: (mapWidth + mapHeight) * HALF_W, height: (mapWidth + mapHeight) * HALF_H + ISO_TOP + ISO_BOTTOM };
}

/** Draw order: things further down the screen (larger tx+ty) are in front. */
export function depthOf(tx: number, ty: number): number {
  return 100 + tx + ty;
}

/** Depth for overlays that must sit above every sprite. */
export const OVERLAY_DEPTH = 1_000_000;

/** Depth of a building's sprite (anchored at its top corner, so it sorts by its front corner, a hair behind a unit standing there). */
export function buildingDepth(b: { x: number; y: number; w: number; h: number }): number {
  return depthOf(b.x + b.w, b.y + b.h) - 0.5;
}

/**
 * Depth for a unit at tile (x, y). Plain depthOf() puts a unit that stands beside or in front of a big building
 * behind it (the building's single depth is its far corner). A unit is in front of a building when it is inside
 * the footprint (the courtyard) or past its front edge in x or y; only units with x < b.x or y < b.y while still
 * inside the other range are truly behind it.
 */
export function unitDepth(x: number, y: number, buildings: Iterable<{ x: number; y: number; w: number; h: number }>): number {
  let d = depthOf(x, y);
  for (const b of buildings) {
    const inFront = x >= b.x + b.w || y >= b.y + b.h || (x >= b.x && y >= b.y);
    if (inFront) d = Math.max(d, buildingDepth(b) + 0.25);
  }
  return d;
}
