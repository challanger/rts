import { EconomyController } from '../src/core/ai';
import { teamIdsFor, teamName, validPlayers } from '../src/game/players';
import { BLANK, run, worldFromAscii } from './helpers';

describe('player count', () => {
  it('is 2 to 4, anything else falls back to 2', () => {
    expect([validPlayers(2), validPlayers(3), validPlayers(4)]).toEqual([2, 3, 4]);
    expect([validPlayers(1), validPlayers(5), validPlayers(undefined), validPlayers(NaN)]).toEqual([2, 2, 2, 2]);
    expect(teamIdsFor(4)).toEqual([0, 1, 2, 3]);
    expect(teamIdsFor(3)).toEqual([0, 1, 2]);
  });

  it('names teams by colour and marks yours', () => {
    expect([0, 1, 2, 3].map((t) => teamName(t, 4))).toEqual(['Blue (you)', 'Red', 'Green', 'Yellow']);
    expect(teamName(1, 2)).toBe('Red');
  });
});

describe('a game with four teams', () => {
  const make = () => {
    const w = worldFromAscii(BLANK(60, 60, { '10,10': '0', '50,10': '1', '10,50': '2', '50,50': '3' }), { teams: [0, 1, 2, 3] });
    for (const t of [1, 2, 3]) w.setController(t, new EconomyController());
    w.enableVictory();
    return w;
  };

  it('has no winner until only one team is left', () => {
    const w = make();
    expect(w.winner() === null).toBe(true);
    w.surrender(1);
    w.surrender(2);
    expect(w.winner() === null).toBe(true);
    expect(w.isDefeated(1) && w.isDefeated(2) && !w.isDefeated(0)).toBe(true);
    w.surrender(3);
    expect(w.winner()).toBe(0);
  });

  it('runs with three computer players building up their economies', () => {
    const w = make();
    run(w, 240);
    for (const t of [1, 2, 3]) expect(w.teamVillagers(t).length > 3).toBe(true);
    expect(w.winner() === null).toBe(true);
  });
});
