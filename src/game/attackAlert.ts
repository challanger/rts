import type { TeamId } from '../core/types';
import type { World } from '../core/World';
import { playHorn } from './sound';

/** Seconds (real time) before the horn sounds again, so a long fight does not blare all the time. */
const HORN_GAP_MS = 12000;

/** Blows the horn when one of your people or buildings is hit by an enemy. Call `poll()` every frame. */
export class AttackHorn {
  private seen: number;
  private lastHorn = -Infinity;

  constructor(
    private readonly world: World,
    private readonly team: TeamId,
    private readonly horn: () => void = playHorn,
  ) {
    this.seen = world.attacksOn(team);
  }

  poll(now: number = performance.now()): void {
    const n = this.world.attacksOn(this.team);
    if (n === this.seen) return;
    this.seen = n;
    if (now - this.lastHorn < HORN_GAP_MS) return;
    this.lastHorn = now;
    this.horn();
  }
}

/** Under attack and in the "lit" half of the flash (about five flashes a second): the minimap draws this person or building bright. */
export const flashing = (world: World, id: number, now: number = performance.now()): boolean => world.isUnderAttack(id) && Math.floor(now / 180) % 2 === 0;
