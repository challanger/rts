/** The maps you can play, in the order the map screen shows them. `file` is in public/assets/maps (made by tools/generate-level.ts and tools/generate-maps.ts). */
export interface MapInfo {
  id: string;
  name: string;
  description: string;
}

export const GAME_TITLE = 'Kingdoms Rising';
export const GAME_SUBTITLE = 'Gather, build, defend - and conquer';

export const MAPS: readonly MapInfo[] = [
  { id: 'level1', name: 'Lakeside', description: 'Large map with big forests, a river and lakes. Room to grow before the fighting starts.' },
  { id: 'level2', name: 'Open Plains', description: 'Small and open with few trees and a lake in the middle. The enemy is close: expect an early fight.' },
  { id: 'level3', name: 'River Fords', description: 'A wide river splits the map and only two fords cross it. Hold the crossings, or wall them off.' },
  { id: 'level4', name: 'Deep Forest', description: 'Thick woods with a clearing for each start and a rich glade in the middle. Wood is everywhere, space is not.' },
];

export const mapById = (id: string): MapInfo | undefined => MAPS.find((m) => m.id === id);
