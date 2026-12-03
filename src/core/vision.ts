import type { Building, Villager } from './entities';
import type { UnitRole } from './config';
import type { BuildingType, EntityId } from './types';
import { isComplete } from './entities';

/** How far (tiles) each thing sees. Numbers were chosen, not specified. */
export const VISION = {
  unit: { villager: 7, spearman: 8, swordsman: 8, archer: 9 } as Record<UnitRole, number>,
  building: { townhall: 12, tower: 12, house: 6, farm: 5, archery: 6, armory: 6, wall: 3, gate: 4 } as Record<BuildingType, number>,
  /** A site still being built only sees this far. */
  site: 3,
  /** Seconds between updates of what is visible. */
  every: 0.2,
};

export const unitSight = (role: UnitRole): number => VISION.unit[role];
export const buildingSight = (b: Pick<Building, 'type' | 'progress'>): number => (isComplete(b) ? VISION.building[b.type] : VISION.site);

/**
 * What one team can see. `explored` tiles have been seen at some point and stay known; `visible` tiles are within
 * sight of one of the team's people or buildings right now. Enemy people are shown only on visible tiles; enemy
 * buildings once seen stay remembered (`seenBuildings`).
 */
export class TeamVision {
  readonly explored: Uint8Array;
  readonly visible: Uint8Array;
  readonly seenBuildings = new Set<EntityId>();

  constructor(readonly width: number, readonly height: number) {
    this.explored = new Uint8Array(width * height);
    this.visible = new Uint8Array(width * height);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }
  isVisible(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.visible[y * this.width + x] === 1;
  }
  isExplored(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.explored[y * this.width + x] === 1;
  }

  /** Reveal a disc of `r` tiles about (cx, cy), in tile units (a tile counts when its centre is inside). */
  reveal(cx: number, cy: number, r: number): void {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.height - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) {
          const i = y * this.width + x;
          this.visible[i] = 1;
          this.explored[i] = 1;
        }
      }
    }
  }

  refresh(people: Iterable<Villager>, buildings: Iterable<Building>): void {
    this.visible.fill(0);
    for (const v of people) this.reveal(v.x, v.y, unitSight(v.role));
    for (const b of buildings) this.reveal(b.x + b.w / 2, b.y + b.h / 2, buildingSight(b) + Math.max(b.w, b.h) / 2);
  }
}
