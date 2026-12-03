import type { TeamController } from '../src/core/controller';
import { BLANK, run, worldFromAscii } from './helpers';

const rows = () => BLANK(40, 40, { '5,5': '0', '34,34': '1', '10,5': 'T', '30,34': 'T' });

describe('multiple teams', () => {
  it('each team gets its own hall, villagers and stockpile', () => {
    const w = worldFromAscii(rows(), { teams: [0, 1] });
    expect(w.teamBuildings(0).length).toBe(1);
    expect(w.teamBuildings(1).length).toBe(1);
    expect(w.teamVillagers(0).length).toBe(1);
    expect(w.teamVillagers(1).length).toBe(1);
    w.getTeam(0).resources.food = 0;
    expect(w.getTeam(1).resources.food).toBe(200);
  });

  it('population is tracked per team', () => {
    const w = worldFromAscii(rows(), { teams: [0, 1] });
    w.trainVillager(1);
    expect(w.populationUsed(0)).toBe(1);
    expect(w.populationUsed(1)).toBe(2);
  });

  it("commands can't control another team's villagers", () => {
    const w = worldFromAscii(rows(), { teams: [0, 1] });
    const enemy = w.teamVillagers(1)[0];
    const tree = [...w.resources.values()][0];
    const r = w.commandGather(0, [enemy.id], tree.id);
    expect(r.ok).toBe(false);
    expect(enemy.state).toBe('idle');
  });

  it("a team's gatherers deliver to their own hall", () => {
    const w = worldFromAscii(rows(), { teams: [0, 1] });
    const tree = [...w.resources.values()].find((r) => r.x === 30)!;
    w.commandGather(1, [w.teamVillagers(1)[0].id], tree.id);
    const t0 = w.getTeam(0).resources.wood;
    run(w, 40);
    expect(w.getTeam(1).resources.wood > 200).toBeTruthy();
    expect(w.getTeam(0).resources.wood).toBe(t0);
  });

  it('runs a registered controller every tick, with the same API as the player', () => {
    const w = worldFromAscii(rows(), { teams: [0, 1] });
    const calls: number[] = [];
    const ai: TeamController = {
      update(world, teamId) {
        calls.push(teamId);
        if (world.populationUsed(teamId) < 2) world.trainVillager(teamId);
      },
    };
    w.setController(1, ai);
    run(w, 10);
    expect(calls.length > 0 && calls.every((id) => id === 1)).toBeTruthy();
    expect(w.teamVillagers(1).length).toBe(2);
    expect(w.teamVillagers(0).length).toBe(1);
  });
});

describe('farm ownership', () => {
  it("a team can't send villagers to work an opponent's farm", () => {
    const w = worldFromAscii(rows(), { teams: [0, 1] });
    w.getTeam(1).resources.wood = 500;
    expect(w.placeBuilding(1, 'farm', 30, 30).ok).toBeTruthy();
    const farm = [...w.buildings.values()].find((b) => b.type === 'farm')!;
    const mine = w.teamVillagers(0)[0];
    expect(w.commandGather(0, [mine.id], farm.id).ok).toBe(false);
    expect(farm.farm!.gatherers.size).toBe(0);
  });
});
