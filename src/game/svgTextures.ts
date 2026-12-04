import Phaser from 'phaser';
import type { HeldTool } from './animation';
import type { Sprite } from './isoArt';
import { armSprite } from './villagerArt';

/** Anchor of each canvas-drawn sprite as a fraction of its size, for Image.setOrigin. */
const origins = new Map<string, { x: number; y: number }>();

export function originOf(key: string): { x: number; y: number } {
  return origins.get(key) ?? { x: 0.5, y: 0.5 };
}

/** Adds a canvas-drawn sprite (isoArt.ts / villagerArt.ts) as a texture and remembers where its anchor is. */
export function addSpriteTexture(scene: Phaser.Scene, key: string, s: Sprite): void {
  if (scene.textures.exists(key)) return;
  scene.textures.addCanvas(key, s.canvas);
  origins.set(key, { x: s.ox / s.canvas.width, y: s.oy / s.canvas.height });
}

/** Texture key of a villager arm frame, drawn the first time it is needed (there are 32 angles per tool). */
export function armTexture(scene: Phaser.Scene, team: number, color: number, tool: HeldTool | null, frame: number): string {
  const key = `arm-${team}-${tool ?? 'hand'}-${frame}`;
  // Check first: drawing the sprite makes a new canvas, far too costly to do for every person on every frame.
  if (!scene.textures.exists(key)) addSpriteTexture(scene, key, armSprite(color, tool, frame));
  return key;
}
