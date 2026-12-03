import type { BuildingType, EntityId, GatherKind, ResourceKind, ResourceType, TeamId, Vec2 } from './types';
import type { SoldierMode, UnitRole } from './config';
import type { Stockpile } from './Stockpile';

/** Anything villagers can harvest: map resource nodes and farms. */
export interface Gatherable {
  id: EntityId;
  kind: GatherKind;
  type: ResourceType;
  /** Footprint in tiles (1x1 for nodes). */
  x: number;
  y: number;
  w: number;
  h: number;
  amount: number;
  gatherRate: number;
  /** 0 = unlimited. */
  maxGatherers: number;
  gatherers: Set<EntityId>;
}

export interface ResourceNode extends Gatherable {
  kind: ResourceKind;
}

export interface TrainingItem {
  remaining: number;
  unit: UnitRole;
}

export interface Building {
  id: EntityId;
  teamId: TeamId;
  type: BuildingType;
  x: number;
  y: number;
  w: number;
  h: number;
  trainQueue: TrainingItem[];
  /** Construction progress, 0 (just placed) to 1 (finished). Starting buildings are born finished. */
  progress: number;
  hp: number;
  maxHp: number;
  /** A building turned a quarter round (only gates: running along y instead of x). */
  rotated: boolean;
  /** Gate: standing open (walkable) or shut. Always true for other buildings. */
  open: boolean;
  /** Watch tower: seconds until it can fire again. */
  cooldown: number;
  /** How far it has been pulled down, 0 (standing) to 1 (gone). */
  demolish: number;
  /** Where units trained here go (set by the player): a spot on the ground, or a resource / farm to work. */
  rally?: { x: number; y: number; gatherId?: EntityId };
  /** Present on farms once they are finished. Shares the building's id. */
  farm?: Gatherable;
}

export type VillagerState = 'idle' | 'moving' | 'toResource' | 'gathering' | 'returning' | 'fleeing' | 'toBuild' | 'building' | 'toDemolish' | 'demolishing' | 'chasing' | 'attacking' | 'toPost';

export const isComplete = (b: Pick<Building, 'progress'>): boolean => b.progress >= 1;

/** What a spearman is fighting. `explicit` targets (ordered by the player) are chased until one of them dies. */
/** What a soldier does once the wall it is breaking through is down. */
export type AfterBreach = { kind: 'move'; tile: Vec2 } | { kind: 'attack'; id: EntityId };

export interface Fight {
  id: EntityId;
  explicit: boolean;
}

/** A person: a villager, spearman or archer (`role`). Soldiers use the fields at the bottom as well. */
export interface Villager {
  id: EntityId;
  teamId: TeamId;
  role: UnitRole;
  hp: number;
  maxHp: number;
  /** Continuous tile-space position; tile (i,j) has its centre at (i+0.5, j+0.5). */
  x: number;
  y: number;
  state: VillagerState;
  /** Remaining tiles to walk through. */
  path: Vec2[];
  /** `source` is what the load was harvested from (drives the carried icon). */
  carrying: { type: ResourceType | null; amount: number; source: GatherKind | null };
  targetId: EntityId | null;
  targetKind: GatherKind | null;
  /** The construction site this villager is walking to or building. */
  buildId: EntityId | null;
  /** Buildings still to pull down after the one being worked on (the building itself is `buildId`). */
  demolishQueue: EntityId[];
  gatherProgress: number;
  moveGoal: Vec2 | null;
  /** Centre of the node most recently worked, so a replacement is searched for near it. */
  lastTarget: Vec2 | null;
  // ── soldiers only ──
  mode: SoldierMode;
  fight: Fight | null;
  /** While sliding round an enemy that is in the way: which one, and which side (1 or -1) the person is passing on. */
  avoid?: { id: EntityId; side: 1 | -1 } | null;
  /** Seconds spent sliding round enemies without getting on (after a while the route is replanned round them). */
  avoidTime?: number;
  /** Where a guard stands; it walks back here after a chase. */
  post: Vec2;
  /** Seconds into the current thrust, and whether this thrust has landed yet. */
  attackTimer: number;
  hitDone: boolean;
  /** Direction (unit vector) the person is facing while fighting. */
  facing: Vec2 | null;
  /** Seconds until the path to a moving target is recomputed. */
  repath: number;
  /** No route searches before this time: the last one found nothing, so asking again at once only burns time. */
  pathWait: number;
  /** An enemy that was given up on and is left alone until `ignoreUntil` (simulation time). */
  ignoreId: EntityId | null;
  ignoreUntil: number;
  /** Set while breaking through an enemy wall to get at somewhere (or something) on the other side. */
  after: AfterBreach | null;
}

export interface Team {
  id: TeamId;
  name: string;
  color: number;
  isHuman: boolean;
  resources: Stockpile;
  /** Lifetime total delivered to a drop-off (useful for scoring later). */
  gathered: Stockpile;
}
