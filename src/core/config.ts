import type { BuildingType, Cost, GatherKind, ResourceKind, ResourceType } from './types';

/** Population can never exceed this, no matter how many houses are built. */
export const POPULATION_HARD_CAP = 50;
export const START_VILLAGERS = 1;
export const START_RESOURCES: Record<ResourceType, number> = {
  wood: 200,
  gold: 100,
  stone: 100,
  food: 200,
};

export interface GatherSpec {
  type: ResourceType;
  defaultAmount: number;
  /** Units gathered per second per villager. */
  gatherRate: number;
  /** 0 = unlimited. */
  maxGatherers: number;
}

export const RESOURCE_KINDS: Record<ResourceKind, GatherSpec> = {
  tree: { type: 'wood', defaultAmount: 20, gatherRate: 1.6, maxGatherers: 4 },
  stone: { type: 'stone', defaultAmount: 400, gatherRate: 1.4, maxGatherers: 5 },
  gold: { type: 'gold', defaultAmount: 400, gatherRate: 1.4, maxGatherers: 5 },
  berries: { type: 'food', defaultAmount: 60, gatherRate: 2.0, maxGatherers: 3 },
  fish: { type: 'food', defaultAmount: 60, gatherRate: 2.0, maxGatherers: 3 },
};

export const FARM_SPEC: GatherSpec = { type: 'food', defaultAmount: 600, gatherRate: 1.2, maxGatherers: 1 };

export const GATHER_SPECS: Record<GatherKind, GatherSpec> = { ...RESOURCE_KINDS, farm: FARM_SPEC };

export interface BuildingSpec {
  w: number;
  h: number;
  cost: Cost;
  /** Population capacity this building provides. */
  population: number;
  /** Villagers can drop resources off here. */
  dropoff: boolean;
  /** Can the player construct it? */
  buildable: boolean;
  /** Seconds for one villager to construct it (more villagers are faster). */
  buildTime: number;
  /** Hit points; at 0 or below the building is destroyed. */
  maxHp: number;
}

export const BUILDINGS: Record<BuildingType, BuildingSpec> = {
  townhall: { w: 3, h: 3, cost: { wood: 275, stone: 100 }, population: 5, dropoff: true, buildable: true, buildTime: 30, maxHp: 40 }, // buildable only while the team has none (a replacement after the first is lost)
  house: { w: 1, h: 1, cost: { wood: 30 }, population: 5, dropoff: false, buildable: true, buildTime: 12, maxHp: 20 },
  farm: { w: 2, h: 2, cost: { wood: 60 }, population: 0, dropoff: false, buildable: true, buildTime: 15, maxHp: 20 },
  archery: { w: 2, h: 2, cost: { wood: 100 }, population: 0, dropoff: false, buildable: true, buildTime: 20, maxHp: 20 },
  armory: { w: 2, h: 2, cost: { wood: 120, stone: 40 }, population: 0, dropoff: false, buildable: true, buildTime: 25, maxHp: 20 },
  wall: { w: 1, h: 1, cost: { wood: 5 }, population: 0, dropoff: false, buildable: true, buildTime: 3, maxHp: 20 },
  gate: { w: 2, h: 1, cost: { wood: 30 }, population: 0, dropoff: false, buildable: true, buildTime: 8, maxHp: 20 },
  tower: { w: 1, h: 1, cost: { wood: 80, stone: 30 }, population: 0, dropoff: false, buildable: true, buildTime: 25, maxHp: 30 },
};

export const VILLAGER = {
  cost: { food: 50 } as Cost,
  /** Seconds to train one villager. */
  trainTime: 6,
  maxQueue: 5,
  /** Tiles per second. */
  speed: 2.5,
  carryCapacity: 20,
  /** When a node runs out, look for another of the same kind within this many tiles of it. */
  retargetRadius: 8,
  maxHp: 10,
};

/** Villagers that are standing still (idle, working, building) are nudged apart so nobody stands on top of anybody. */
/** People of different teams never overlap or push each other: a walker that would come closer than this to an enemy slides round it. */
export const ENEMY_CLEARANCE = 0.6;

export const SEPARATION = {
  /** Closest two standing villagers may be, in tiles. */
  distance: 0.5,
  /** How fast they slide apart, in tiles per second. */
  speed: 3,
};

export type UnitRole = 'villager' | 'spearman' | 'archer' | 'swordsman';
export type SoldierRole = 'spearman' | 'archer' | 'swordsman';
export type SoldierMode = 'guard' | 'attack';
export type SpearmanMode = SoldierMode;

export const isSoldier = (role: UnitRole): role is SoldierRole => role !== 'villager';

/** Everything that differs between the fighting units. */
export interface SoldierStats {
  cost: Cost;
  trainTime: number;
  maxHp: number;
  /** Damage per hit, and seconds per attack (the hit lands half way through). */
  damage: number;
  attackInterval: number;
  /** Tiles per second. */
  speed: number;
  /** Ranged units shoot from `reach` tiles away (also at buildings, measured to the nearest edge); melee units must touch buildings. */
  ranged: boolean;
  /** Centre-to-centre distance (tiles) at which it can hit a person. */
  reach: number;
  /** Guard mode: an enemy this close (tiles) is attacked. */
  guardRadius: number;
  /** Guard mode: gives up the chase when the enemy is further than this from it... */
  breakOff: number;
  /** ...or when the chase has taken it further than this from its post. */
  leash: number;
  /** After breaking off, the same enemy is ignored for this many seconds so it is not chased again at once. */
  ignoreFor: number;
  /** Attack mode: an enemy this close is attacked when there is no ordered target. */
  attackRadius: number;
}

/** The spear carrier: trained at the town hall, counts towards the population, fights up close. */
export const SPEARMAN: SoldierStats = {
  cost: { food: 50, wood: 25 },
  trainTime: 8,
  maxHp: 10,
  damage: 3,
  attackInterval: 1,
  speed: 2.5,
  ranged: false,
  // a spear reaches a little further than an arm
  reach: 1.3,
  guardRadius: 8,
  breakOff: 12,
  leash: 14,
  ignoreFor: 4,
  attackRadius: 5,
};

/** The archer: trained at the archery range, same behaviour as the spearman but it shoots from a distance. */
export const ARCHER: SoldierStats = {
  cost: { food: 40, wood: 30 },
  trainTime: 9,
  maxHp: 10,
  damage: 2,
  attackInterval: 1.2,
  speed: 2.5,
  ranged: true,
  reach: 5,
  guardRadius: 10,
  breakOff: 14,
  leash: 16,
  ignoreFor: 4,
  attackRadius: 6,
};

/** The swordsman: trained at the armory, the toughest and hardest-hitting fighter, but short-reached. Same behaviour as the spearman. */
export const SWORDSMAN: SoldierStats = {
  cost: { food: 50, gold: 30 },
  trainTime: 10,
  maxHp: 15,
  damage: 4,
  attackInterval: 1.1,
  speed: 2.5,
  ranged: false,
  reach: 1.2,
  guardRadius: 8,
  breakOff: 12,
  leash: 14,
  ignoreFor: 4,
  attackRadius: 5,
};

/** Guard mode: when one soldier spots an enemy, teammates this close to it (tiles) join in at once. */
export const GUARD_ALERT_RADIUS = 12;

export const SOLDIERS: Record<SoldierRole, SoldierStats> = { spearman: SPEARMAN, archer: ARCHER, swordsman: SWORDSMAN };

/** How long an arrow is in the air (seconds). It only looks that way: the damage is dealt when it is loosed. */
export const ARROW_FLIGHT = 0.3;

/** Which building trains which person. */
export const TRAINED_AT: Record<UnitRole, 'townhall' | 'archery' | 'armory'> = { villager: 'townhall', spearman: 'townhall', archer: 'archery', swordsman: 'armory' };

export const unitCost = (role: UnitRole): Cost => (role === 'villager' ? VILLAGER.cost : SOLDIERS[role].cost);
export const unitTrainTime = (role: UnitRole): number => (role === 'villager' ? VILLAGER.trainTime : SOLDIERS[role].trainTime);

/** Wooden walls, gates and watch towers. */
export const isDefence = (type: BuildingType): boolean => type === 'wall' || type === 'gate' || type === 'tower';

/** A gate stands open until an enemy person is closer than `closeRadius` tiles, and stays open while anyone is standing in it. */
export const GATE = { closeRadius: 5 };

/**
 * The watch tower fires `arrows` arrows at once, each at a different enemy person if there are several (all at the one
 * if there is only one), from further away than an archer can (archer reach 5). The damage lands when the arrows are loosed.
 */
export const TOWER = { range: 6.5, arrows: 2, damage: 2, interval: 1.5 };

/** How far a builder looks for the next unfinished wall, gate or tower once it has finished one. */
export const CHAIN_BUILD_RADIUS = 12;
/** How far a player's builder looks for the next unfinished building once it has finished one. */
export const ANY_BUILD_RADIUS = 30;

/** Pulling a building down: villagers do it, it takes half the time it took to build, and two thirds of the cost comes back (rounded down). */
export const DEMOLISH = { refund: 2 / 3, timeFactor: 0.5, minTime: 1.5 };

export function demolishRefund(type: BuildingType): Cost {
  const cost = BUILDINGS[type].cost;
  const out: Cost = {};
  for (const k of Object.keys(cost) as (keyof Cost)[]) out[k] = Math.floor((cost[k] ?? 0) * DEMOLISH.refund);
  return out;
}

/** Seconds one villager needs to pull the building down. */
export const demolishTime = (type: BuildingType): number => Math.max(DEMOLISH.minTime, BUILDINGS[type].buildTime * DEMOLISH.timeFactor);

/** Footprint of a building; a gate (2 wide) can be turned to run along y instead of x. */
export function buildingSize(type: BuildingType, rotated = false): { w: number; h: number } {
  const { w, h } = BUILDINGS[type];
  return rotated ? { w: h, h: w } : { w, h };
}
