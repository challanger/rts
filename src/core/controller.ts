import type { TeamId } from './types';
import type { World } from './World';

/**
 * Drives a team that isn't the human player. It receives the same World API (trainVillager,
 * placeBuilding, commandGather, ...) as the UI does, so AI opponents need no special engine support.
 * Register with world.setController(teamId, controller).
 */
export interface TeamController {
  update(world: World, teamId: TeamId, dt: number): void;
}

/** Placeholder opponent for phase 1: sits at its town hall. */
export class PassiveController implements TeamController {
  update(): void {
    /* intentionally does nothing */
  }
}
