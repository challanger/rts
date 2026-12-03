import { World } from '../src/core/World';
import { BLANK, worldFromAscii } from './helpers';

// The renderers show an enemy building's progress bars only where `isVisible` is true for its centre.
describe('progress bars and the fog', () => {
  it('an enemy building under construction is in the fog until one of our people is near', () => {
    const w: World = worldFromAscii(BLANK(80, 40, { '8,20': '0', '70,20': '1' }), { teams: [0, 1] });
    w.enableFog();
    w.addUnit(1, 'villager', 60, 20);
    const b = w.teamBuildings(1, 'townhall')[0];
    expect(w.isVisible(0, b.x + b.w / 2, b.y + b.h / 2)).toBe(false);
    const s = w.addUnit(0, 'villager', 66, 20);
    w.updateVision();
    expect(w.isVisible(0, b.x + b.w / 2, b.y + b.h / 2)).toBe(true);
    s.hp = 0;
    w.villagers.delete(s.id);
    w.updateVision();
    expect(w.isVisible(0, b.x + b.w / 2, b.y + b.h / 2)).toBe(false);
  });
});
