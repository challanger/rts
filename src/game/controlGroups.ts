import type { EntityId } from '../core/types';

/** Numbered groups of units the player can store and bring back with one press. Units that have died drop out of a group. */
export class ControlGroups {
  private readonly slots: EntityId[][] = [];

  constructor(readonly count = 6) {}

  /** Remember these units as group `index` (replacing what was there). An empty list clears the group. */
  assign(index: number, ids: Iterable<EntityId>): void {
    if (index < 0 || index >= this.count) return;
    this.slots[index] = [...new Set(ids)];
  }

  /** The units of group `index` that are still alive. */
  get(index: number, alive: (id: EntityId) => boolean): EntityId[] {
    const live = (this.slots[index] ?? []).filter(alive);
    this.slots[index] = live;
    return live;
  }
}
