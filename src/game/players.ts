/** How many players a game can have: you (team 0) plus one to three computer players. */
export const PLAYER_COUNTS = [2, 3, 4] as const;
export const DEFAULT_PLAYERS = 2;

/** Clamp anything to a valid player count. */
export const validPlayers = (n: unknown): number => (typeof n === 'number' && n >= 2 && n <= 4 ? Math.floor(n) : DEFAULT_PLAYERS);

/** Team ids of a game with this many players: 0 is the human, the others are computer players. */
export const teamIdsFor = (players: number): number[] => Array.from({ length: validPlayers(players) }, (_, i) => i);

/** The colour names of the teams, in team order (matching TEAM_COLORS). */
export const TEAM_COLOR_NAMES = ['Blue', 'Red', 'Green', 'Yellow'];

/** A team is named by its colour; yours is marked: "Blue (you)", "Red", "Green", "Yellow". */
export const teamName = (teamId: number, _players = 2): string => (TEAM_COLOR_NAMES[teamId] ?? `Team ${teamId + 1}`) + (teamId === 0 ? ' (you)' : '');
