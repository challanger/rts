import Phaser from 'phaser';
import { TREE_KINDS, bushSprite, fishLeapSprite, fishPodSprite, fishSplashSprite, rocksSprite, treeSprite } from '../isoArt';
import { TEAM_COLORS } from '../config';
import { addSpriteTexture } from '../svgTextures';
import { parseTiledMap, type TiledMap } from '../../core/tiled';
import { MAPS, mapById } from '../maps';
import { showMenus, takeStartMap } from '../menus';
import { showLoading } from '../loading';
import { CARRY_ICONS, HUD_ICONS, carryIconSprite, hudIconSprite, idleMarkerSprite, netSprite, villagerBodySprite, queueIconSprite } from '../villagerArt';

/** Loads the Tiled map, draws the sprites (isoArt.ts, villagerArt.ts) into textures, then starts the game. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    const label = this.add.text(this.scale.width / 2, this.scale.height / 2, 'Loading…', { color: '#ffffff', fontFamily: 'sans-serif', fontSize: '20px' });
    label.setOrigin(0.5);

    // The map data only: tiles.png is the Tiled editor palette, the game draws its own isometric art.
    for (const m of MAPS) this.load.tilemapTiledJSON(m.id, `assets/maps/${m.id}.json`);
  }

  create(): void {
    try {
      addSpriteTexture(this, 'queue-villager', queueIconSprite('villager'));
      addSpriteTexture(this, 'queue-spearman', queueIconSprite('spearman'));
      addSpriteTexture(this, 'queue-archer', queueIconSprite('archer'));
      addSpriteTexture(this, 'queue-swordsman', queueIconSprite('swordsman'));
      TEAM_COLORS.forEach((color, team) => {
        addSpriteTexture(this, `villager-${team}`, villagerBodySprite(color));
        addSpriteTexture(this, `spearman-${team}`, villagerBodySprite(color, 'spearman'));
        addSpriteTexture(this, `archer-${team}`, villagerBodySprite(color, 'archer'));
        addSpriteTexture(this, `swordsman-${team}`, villagerBodySprite(color, 'swordsman'));
      });
      for (let k = 0; k < TREE_KINDS; k++) addSpriteTexture(this, `tree-${k}`, treeSprite(k));
      addSpriteTexture(this, 'rocks-stone', rocksSprite(false));
      addSpriteTexture(this, 'rocks-gold', rocksSprite(true));
      addSpriteTexture(this, 'bush', bushSprite());
      addSpriteTexture(this, 'fishpod', fishPodSprite());
      addSpriteTexture(this, 'fish-leap', fishLeapSprite());
      addSpriteTexture(this, 'fish-splash', fishSplashSprite());
      addSpriteTexture(this, 'net', netSprite());
      for (const icon of CARRY_ICONS) addSpriteTexture(this, `carry-${icon}`, carryIconSprite(icon));
      addSpriteTexture(this, 'idle-marker', idleMarkerSprite());
      for (const icon of HUD_ICONS) addSpriteTexture(this, `hud-${icon}`, hudIconSprite(icon));
      const start = (level: string, players: number): void => {
        showLoading(`Loading ${mapById(level)!.name}…`, () => this.scene.start('Game', { level, players }));
      };
      const again = takeStartMap(); // "Play again" reloads the page straight into the same map
      if (again && mapById(again.mapId)) start(again.mapId, again.players);
      else showMenus(MAPS.map((m) => ({ ...m, map: parseTiledMap(this.cache.tilemap.get(m.id).data as TiledMap) })), start);
    } catch (err) {
      this.add.text(16, 16, String(err), { color: '#ff8080', fontFamily: 'sans-serif', fontSize: '16px' });
      throw err;
    }
  }
}
