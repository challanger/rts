import { RESOURCE_KINDS } from './config';
import { GameMap, type ResourcePlacement, type SpawnPoint, type Terrain } from './GameMap';
import type { ResourceKind } from './types';

/**
 * Subset of the Tiled JSON map format that we read.
 *
 * Level conventions (see README):
 *  - tile layer  "terrain"   : every tile has custom property  terrain = "grass" | "water"
 *  - tile layer  "resources" : tiles with custom property  resource = tree|stone|gold|berries|fish
 *                              (optional int property  amount  overrides the default)
 *  - object layer "spawns"   : point objects with int property  team ; the point is the town hall centre
 */
export interface TiledProperty {
  name: string;
  type?: string;
  value: string | number | boolean;
}
export interface TiledTile {
  id: number;
  properties?: TiledProperty[];
}
export interface TiledTileset {
  firstgid: number;
  name?: string;
  source?: string;
  tiles?: TiledTile[];
}
export interface TiledObject {
  id?: number;
  name?: string;
  x: number;
  y: number;
  properties?: TiledProperty[];
}
export interface TiledLayer {
  name: string;
  type: string;
  data?: number[] | string;
  objects?: TiledObject[];
}
export interface TiledMap {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
  tilesets: TiledTileset[];
}

/** Tiled stores flip/rotation flags in the top bits of a gid. */
const GID_MASK = 0x0fffffff;

type Props = Record<string, string | number | boolean>;

function propsOf(list: TiledProperty[] | undefined): Props {
  const out: Props = {};
  for (const p of list ?? []) out[p.name] = p.value;
  return out;
}

export function parseTiledMap(json: TiledMap): GameMap {
  const { width, height } = json;
  if (!(width > 0 && height > 0)) throw new Error('Tiled map has invalid width/height');

  // gid -> custom tile properties
  const tileProps = new Map<number, Props>();
  for (const ts of json.tilesets) {
    if (ts.source && !ts.tiles) {
      throw new Error(`Tileset "${ts.source}" is external. In Tiled, use "Embed Tileset" so the map is self-contained.`);
    }
    for (const t of ts.tiles ?? []) tileProps.set(ts.firstgid + t.id, propsOf(t.properties));
  }

  const layer = (name: string, type: string, required: boolean): TiledLayer | undefined => {
    const l = json.layers.find((x) => x.name === name);
    if (!l) {
      if (required) throw new Error(`Map is missing required layer "${name}"`);
      return undefined;
    }
    if (l.type !== type) throw new Error(`Layer "${name}" must be a ${type}, found ${l.type}`);
    return l;
  };

  const tileData = (l: TiledLayer): number[] => {
    if (!Array.isArray(l.data)) {
      throw new Error(`Layer "${l.name}" uses encoded data. Set Tile Layer Format to CSV in Tiled's map properties.`);
    }
    if (l.data.length !== width * height) throw new Error(`Layer "${l.name}" has the wrong number of tiles`);
    return l.data;
  };

  // --- terrain ---
  const terrainLayer = layer('terrain', 'tilelayer', true)!;
  const terrain: Terrain[] = tileData(terrainLayer).map((raw, i) => {
    const gid = raw & GID_MASK;
    if (gid === 0) return 'grass'; // empty cell defaults to grass
    const t = tileProps.get(gid)?.terrain;
    if (t !== 'grass' && t !== 'water') {
      throw new Error(
        `Terrain tile at (${i % width},${Math.floor(i / width)}) needs custom property terrain = "grass" or "water"`,
      );
    }
    return t;
  });

  // --- resources ---
  const resources: ResourcePlacement[] = [];
  const resLayer = layer('resources', 'tilelayer', false);
  if (resLayer) {
    tileData(resLayer).forEach((raw, i) => {
      const gid = raw & GID_MASK;
      if (gid === 0) return;
      const x = i % width;
      const y = Math.floor(i / width);
      const props = tileProps.get(gid) ?? {};
      const kind = props.resource as ResourceKind | undefined;
      if (!kind || !(kind in RESOURCE_KINDS)) {
        throw new Error(`Resource tile at (${x},${y}) needs custom property resource = ${Object.keys(RESOURCE_KINDS).join('|')}`);
      }
      const needsWater = kind === 'fish';
      const isWater = terrain[i] === 'water';
      if (needsWater !== isWater) {
        throw new Error(`${kind} at (${x},${y}) must be placed on ${needsWater ? 'water' : 'grass'}`);
      }
      const amount = typeof props.amount === 'number' ? props.amount : undefined;
      resources.push({ kind, x, y, amount });
    });
  }

  // --- spawns ---
  const spawns: SpawnPoint[] = [];
  const spawnLayer = layer('spawns', 'objectgroup', true)!;
  for (const o of spawnLayer.objects ?? []) {
    const team = propsOf(o.properties).team;
    if (typeof team !== 'number') throw new Error(`Spawn object ${o.id ?? ''} needs an int property "team"`);
    if (spawns.some((s) => s.teamId === team)) throw new Error(`Team ${team} has more than one spawn`);
    spawns.push({ teamId: team, x: Math.floor(o.x / json.tilewidth), y: Math.floor(o.y / json.tileheight) });
  }
  spawns.sort((a, b) => a.teamId - b.teamId);
  if (spawns.length === 0) throw new Error('Map needs at least one spawn object');

  return new GameMap({ width, height, terrain, resources, spawns });
}
