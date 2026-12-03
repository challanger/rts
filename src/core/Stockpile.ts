import type { Cost, ResourceType } from './types';

export const RESOURCE_TYPES: readonly ResourceType[] = ['wood', 'gold', 'stone', 'food'];

export class Stockpile {
  wood = 0;
  gold = 0;
  stone = 0;
  food = 0;

  constructor(init: Cost = {}) {
    for (const t of RESOURCE_TYPES) this[t] = init[t] ?? 0;
  }

  get(type: ResourceType): number {
    return this[type];
  }

  add(type: ResourceType, amount: number): void {
    if (amount < 0) throw new Error('Use spend() to remove resources');
    this[type] += amount;
  }

  canAfford(cost: Cost): boolean {
    return RESOURCE_TYPES.every((t) => this[t] >= (cost[t] ?? 0));
  }

  /** Atomically deducts the cost. Returns false (and changes nothing) if it can't be afforded. */
  spend(cost: Cost): boolean {
    if (!this.canAfford(cost)) return false;
    for (const t of RESOURCE_TYPES) this[t] -= cost[t] ?? 0;
    return true;
  }

  /** The first resource that's short, for UI messages. */
  firstShortfall(cost: Cost): ResourceType | null {
    return RESOURCE_TYPES.find((t) => this[t] < (cost[t] ?? 0)) ?? null;
  }
}
