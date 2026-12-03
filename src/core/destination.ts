import type { Villager } from './entities';
import type { World } from './World';

export type DestinationKind = 'move' | 'gather' | 'build' | 'demolish' | 'attack';

/** Where a person is heading or working, for showing the player ("tile" coordinates, the middle of the thing). Null when idle or just going home. */
export function unitDestination(world: World, v: Villager): { x: number; y: number; kind: DestinationKind } | null {
  const centre = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  if (v.fight && (v.state === 'chasing' || v.state === 'attacking' || v.state === 'moving' || v.state === 'toPost' || v.state === 'idle')) {
    const t = world.villagers.get(v.fight.id);
    if (t) return { x: t.x, y: t.y, kind: 'attack' };
    const b = world.buildings.get(v.fight.id);
    if (b) return { ...centre(b), kind: 'attack' };
  }
  switch (v.state) {
    case 'moving':
    case 'toPost': {
      const goal = v.moveGoal ?? v.path[v.path.length - 1];
      return goal ? { x: goal.x + 0.5, y: goal.y + 0.5, kind: 'move' } : null;
    }
    case 'toResource':
    case 'gathering': {
      const g = world.getGatherable(v.targetId);
      return g ? { ...centre(g), kind: 'gather' } : null;
    }
    case 'toBuild':
    case 'building':
    case 'toDemolish':
    case 'demolishing': {
      const b = v.buildId === null ? undefined : world.buildings.get(v.buildId);
      return b ? { ...centre(b), kind: v.state === 'toBuild' || v.state === 'building' ? 'build' : 'demolish' } : null;
    }
    default:
      return null;
  }
}
