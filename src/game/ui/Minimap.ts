import Phaser from 'phaser';
import { MINIMAP_KIND_COLOR } from '../config';
import type { GameScene } from '../scenes/GameScene';
import { flashing } from '../attackAlert';

const TEXTURE_KEY = 'minimap-terrain';
const GRASS = '#4f8a38';
const WATER = '#2f73b8';

/** Land layout + resources + units + the camera's current view. Click or drag to move the camera. */
export class Minimap {
  x = 0;
  y = 0;
  width = 0;
  height = 0;
  private image: Phaser.GameObjects.Image | null = null;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly border: Phaser.GameObjects.Graphics;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly game: GameScene,
  ) {
    this.border = scene.add.graphics().setDepth(1);
    this.gfx = scene.add.graphics().setDepth(2);
  }

  /** (Re)position and re-bake the terrain at a new size. `size` is the width in px. */
  layout(x: number, y: number, size: number): void {
    const map = this.game.world.map;
    this.x = x;
    this.y = y;
    this.width = size;
    this.height = Math.round((size * map.height) / map.width);

    this.image?.destroy();
    if (this.scene.textures.exists(TEXTURE_KEY)) this.scene.textures.remove(TEXTURE_KEY);
    const tex = this.scene.textures.createCanvas(TEXTURE_KEY, this.width, this.height);
    if (!tex) return;
    const ctx = tex.context;
    const sx = this.width / map.width;
    const sy = this.height / map.height;
    for (let ty = 0; ty < map.height; ty++) {
      for (let tx = 0; tx < map.width; tx++) {
        ctx.fillStyle = map.terrainAt(tx, ty) === 'water' ? WATER : GRASS;
        ctx.fillRect(Math.floor(tx * sx), Math.floor(ty * sy), Math.ceil(sx), Math.ceil(sy));
      }
    }
    tex.refresh();
    this.image = this.scene.add.image(x, y, TEXTURE_KEY).setOrigin(0, 0).setDepth(0);

    // a dark line against the map, then a light frame round it, so it stands out from the black of unexplored ground
    this.border.clear().lineStyle(3, 0x000000, 0.9).strokeRect(x - 1.5, y - 1.5, this.width + 3, this.height + 3);
    this.border.lineStyle(2, 0xe6e2c4, 1).strokeRect(x - 4, y - 4, this.width + 8, this.height + 8);
  }

  contains(px: number, py: number): boolean {
    return px >= this.x - 5 && px <= this.x + this.width + 5 && py >= this.y - 5 && py <= this.y + this.height + 5;
  }

  /** Move the main camera so the clicked minimap point is centred. */
  navigate(px: number, py: number): void {
    const map = this.game.world.map;
    const tx = Phaser.Math.Clamp(((px - this.x) / this.width) * map.width, 0, map.width);
    const ty = Phaser.Math.Clamp(((py - this.y) / this.height) * map.height, 0, map.height);
    this.game.centerOnTile(tx, ty);
  }

  redraw(): void {
    const g = this.gfx;
    const world = this.game.world;
    const map = world.map;
    const sx = this.width / map.width;
    const sy = this.height / map.height;
    g.clear();

    const me = this.game.humanTeam;
    const vis = world.visionForDisplay(me);
    if (vis) {
      // ground never seen is black, ground seen before but out of sight is veiled (one rectangle per run of tiles)
      for (const [level, alpha] of [[0, 1], [1, 0.45]] as const) {
        g.fillStyle(0x05070c, alpha);
        for (let ty = 0; ty < map.height; ty++) {
          let start = -1;
          for (let tx = 0; tx <= map.width; tx++) {
            const hit = tx < map.width && (level === 0 ? !vis.isExplored(tx, ty) : vis.isExplored(tx, ty) && !vis.isVisible(tx, ty));
            if (hit && start < 0) start = tx;
            if (!hit && start >= 0) {
              g.fillRect(this.x + start * sx, this.y + ty * sy, (tx - start) * sx + 0.5, sy + 0.5);
              start = -1;
            }
          }
        }
      }
    }
    if (vis) {
      // a light outline round the ground you know, so it stands out from the black
      g.lineStyle(1.5, 0xe6e2c4, 0.95);
      const ex = (x: number, y: number) => x >= 0 && y >= 0 && x < map.width && y < map.height && vis.isExplored(x, y);
      for (let ty = 0; ty < map.height; ty++) {
        for (let tx = 0; tx < map.width; tx++) {
          if (!ex(tx, ty)) continue;
          const x0 = this.x + tx * sx, y0 = this.y + ty * sy, x1 = x0 + sx, y1 = y0 + sy;
          if (!ex(tx, ty - 1)) g.lineBetween(x0, y0, x1, y0);
          if (!ex(tx, ty + 1)) g.lineBetween(x0, y1, x1, y1);
          if (!ex(tx - 1, ty)) g.lineBetween(x0, y0, x0, y1);
          if (!ex(tx + 1, ty)) g.lineBetween(x1, y0, x1, y1);
        }
      }
    }
    for (const r of world.resources.values()) {
      if (!world.viewExplored(me, r.x, r.y)) continue;
      g.fillStyle(MINIMAP_KIND_COLOR[r.kind]).fillRect(this.x + r.x * sx, this.y + r.y * sy, Math.max(1.5, sx), Math.max(1.5, sy));
    }
    for (const b of world.buildings.values()) {
      if (!world.viewBuilding(me, b)) continue;
      const hit = flashing(world, b.id);
      const color = hit ? 0xffffff : world.getTeam(b.teamId).color;
      g.fillStyle(color).fillRect(this.x + b.x * sx, this.y + b.y * sy, b.w * sx, b.h * sy);
      g.lineStyle(hit ? 2 : 1, hit ? 0xff2020 : 0x000000, hit ? 1 : 0.8).strokeRect(this.x + b.x * sx, this.y + b.y * sy, b.w * sx, b.h * sy);
    }
    for (const v of world.villagers.values()) {
      if (!world.viewPerson(me, v)) continue;
      const mine = v.teamId === this.game.humanTeam;
      if (flashing(world, v.id)) {
        g.fillStyle(0xffffff).fillCircle(this.x + v.x * sx, this.y + v.y * sy, 3.6);
        g.lineStyle(2, 0xff2020, 1).strokeCircle(this.x + v.x * sx, this.y + v.y * sy, 3.6);
        continue;
      }
      g.fillStyle(world.getTeam(v.teamId).color).fillCircle(this.x + v.x * sx, this.y + v.y * sy, mine ? 2.2 : 1.6);
    }

    // The player's current view: the screen's four corners are a diamond on the ground
    const cam = this.game.cameras.main;
    const corners = [
      [0, 0],
      [cam.width, 0],
      [cam.width, cam.height],
      [0, cam.height],
    ].map(([px, py]) => {
      const w = this.game.toWorld(px, py);
      const t = this.game.worldToTilePos(w.x, w.y);
      return {
        x: Phaser.Math.Clamp(this.x + t.x * sx, this.x, this.x + this.width),
        y: Phaser.Math.Clamp(this.y + t.y * sy, this.y, this.y + this.height),
      };
    });
    g.lineStyle(2, 0xffffff, 1).strokePoints(corners, true, true);
  }
}
