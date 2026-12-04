/**
 * Debug and testing aids. Each is off unless its environment variable is exactly `true` (see `.env.example`). Vite
 * reads them when the dev server starts or the game is built, so changing one needs a restart or a new deployment.
 * Kept apart from config.ts because `import.meta.env` only exists under Vite.
 */

/** The panel with the frame rate and how long each part of a frame takes. */
export const SHOW_FPS = import.meta.env.VITE_SHOW_FPS === 'true';

/** Draw no fog and show everything on the map, to watch the computer player (the rules still apply to both sides). */
export const REVEAL_MAP = import.meta.env.VITE_REVEAL_MAP === 'true';

/** The box along the bottom of the screen with the computer player's stock, population and current decision. */
export const DEBUG_BOX = import.meta.env.VITE_DEBUG_BOX === 'true';

/** Give team 0 (blue) a ready-made base: 15 townspeople, 15 archers, 15 swordsmen, archery range, armory, walls with a gate, 2 towers, houses and a farm per house. */
export const TEST_BLUE_BASE = import.meta.env.VITE_TEST_BLUE_BASE === 'true';

/** The 1x / 2x / 4x / 8x / 16x speed buttons at the top, and the `\` key that cycles the speed. */
export const SPEED_BUTTONS = import.meta.env.VITE_SPEED_BUTTONS === 'true';
