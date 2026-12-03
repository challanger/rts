export type TeamId = number;
export type EntityId = number;

export type ResourceType = 'wood' | 'gold' | 'stone' | 'food';
/** What a node on the map is. Several kinds can yield the same ResourceType (berries/fish/farm -> food). */
export type ResourceKind = 'tree' | 'stone' | 'gold' | 'berries' | 'fish';
export type GatherKind = ResourceKind | 'farm';
export type BuildingType = 'townhall' | 'house' | 'farm' | 'archery' | 'armory' | 'wall' | 'gate' | 'tower';

export type Cost = Partial<Record<ResourceType, number>>;

/** Tile coordinates (integers) or continuous tile-space positions, depending on context. */
export interface Vec2 {
  x: number;
  y: number;
}

/** Axis-aligned rectangle in tile units. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Result = { ok: true } | { ok: false; reason: string };
export const OK: Result = { ok: true };
export const fail = (reason: string): Result => ({ ok: false, reason });
