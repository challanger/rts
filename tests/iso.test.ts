import { HALF_H, HALF_W, ISO_TOP, buildingDepth, depthOf, unitDepth, tileToWorld, worldSize, worldToTile } from '../src/game/iso';

describe('isometric projection', () => {
  it('puts tile (0,0) at the top and moves right/left along the two axes', () => {
    const origin = tileToWorld(0, 0, 10);
    expect(origin).toEqual({ x: 10 * HALF_W, y: ISO_TOP });
    const east = tileToWorld(1, 0, 10);
    expect(east.x - origin.x).toBe(HALF_W);
    expect(east.y - origin.y).toBe(HALF_H);
    const south = tileToWorld(0, 1, 10);
    expect(south.x - origin.x).toBe(-HALF_W);
    expect(south.y - origin.y).toBe(HALF_H);
  });

  it('round-trips tile -> world -> tile, including fractional tiles', () => {
    for (const [tx, ty] of [[0, 0], [5, 9], [63.5, 0.25], [12.75, 40.5]]) {
      const w = tileToWorld(tx, ty, 64);
      const t = worldToTile(w.x, w.y, 64);
      expect(t.x).toBeCloseTo(tx, 9);
      expect(t.y).toBeCloseTo(ty, 9);
    }
  });

  it('never produces negative world coordinates inside the map', () => {
    const [w, h] = [64, 48];
    for (const [tx, ty] of [[0, h], [w, 0], [0, 0], [w, h]]) {
      const p = tileToWorld(tx, ty, h);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
    }
    expect(tileToWorld(w, h, h).x).toBeLessThanOrEqual(worldSize(w, h).width);
  });

  it('the pixel under a diamond centre maps back to that tile', () => {
    const c = tileToWorld(7.5, 3.5, 20); // centre of tile (7,3)
    const t = worldToTile(c.x, c.y + HALF_H * 0.4, 20);
    expect([Math.floor(t.x), Math.floor(t.y)]).toEqual([7, 3]);
  });

  it('sorts things further down the screen in front', () => {
    expect(depthOf(5, 5)).toBeGreaterThan(depthOf(4, 5));
    expect(depthOf(2, 8)).toBeGreaterThan(depthOf(2, 7.5));
  });
});

describe('unit depth around buildings', () => {
  const hall = { x: 10, y: 10, w: 3, h: 3 };
  const inFront = (x: number, y: number) => unitDepth(x, y, [hall]) > buildingDepth(hall);

  it('draws units in the courtyard and in front of the walls above the building', () => {
    expect(inFront(11.5, 11.5)).toBe(true); // inside the fort
    expect(inFront(11.5, 13.4)).toBe(true); // just past the front-left wall
    expect(inFront(13.4, 11.5)).toBe(true); // just past the front-right wall
    expect(inFront(13.2, 13.2)).toBe(true); // in front of the gate corner
  });

  it('keeps units behind the building hidden behind it', () => {
    expect(inFront(11.5, 9.4)).toBe(false); // behind the back wall
    expect(inFront(9.4, 11.5)).toBe(false);
    expect(inFront(8, 8)).toBe(false);
  });

  it('leaves units far from any building on their plain depth, and ignores no buildings', () => {
    expect(unitDepth(30, 30, [hall])).toBe(depthOf(30, 30));
    expect(unitDepth(5, 5, [])).toBe(depthOf(5, 5));
  });
});
