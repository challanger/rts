import type { ResourceKind, TeamId } from './types';

export type Terrain = 'grass' | 'water';

export interface ResourcePlacement {
  kind: ResourceKind;
  x: number;
  y: number;
  /** Overrides the default amount for this kind. */
  amount?: number;
}

/** Where a team's town hall is centred (tile coordinates). */
export interface SpawnPoint {
  teamId: TeamId;
  x: number;
  y: number;
}

export interface GameMapData {
  width: number;
  height: number;
  /** Row-major, length width*height. */
  terrain: Terrain[];
  resources: ResourcePlacement[];
  spawns: SpawnPoint[];
}

/** Static level data, independent of Tiled and of Phaser. */
export class GameMap {
  readonly width: number;
  readonly height: number;
  readonly resources: readonly ResourcePlacement[];
  readonly spawns: readonly SpawnPoint[];
  private readonly terrain: readonly Terrain[];

  constructor(data: GameMapData) {
    if (data.terrain.length !== data.width * data.height) {
      throw new Error(`terrain has ${data.terrain.length} tiles, expected ${data.width * data.height}`);
    }
    this.width = data.width;
    this.height = data.height;
    this.terrain = data.terrain;
    this.resources = data.resources;
    this.spawns = data.spawns;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  terrainAt(x: number, y: number): Terrain {
    return this.terrain[y * this.width + x];
  }

  /** Terrain only; entities that block movement are tracked by World. */
  isTerrainWalkable(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.terrainAt(x, y) === 'grass';
  }
}
