import { ARM_LEN, ARM_STEPS, type CarryIcon, type HeldTool } from './animation';
import { buildingSprite, pixelate, type Sprite } from './isoArt';

/**
 * Pixel-art villagers, drawn with Canvas2D at start-up and run through the same pixelate() pass as the
 * isometric world art, so they share its pixel size and palette. The body has no working arm: the arm and
 * the tool it holds are one rigid piece, drawn at ARM_STEPS angles and swung about the shoulder by the
 * animation (see animation.ts).
 */

type Ctx = CanvasRenderingContext2D;

const SKIN = '#f0c48a';
const SKIN_D = '#9a6a3a';
const OUT = '#1d130a';
const WOOD = '#8a5a2b';
const hexs = (n: number) => '#' + n.toString(16).padStart(6, '0');
const shade = (n: number, f: number) => {
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)))));
  return `rgb(${c.join(',')})`;
};

function make(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function shape(ctx: Ctx, pts: [number, number][], fill: string, stroke = OUT): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  ctx.stroke();
}
const rect = (ctx: Ctx, x: number, y: number, w: number, h: number, fill: string, stroke = OUT) => shape(ctx, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill, stroke);
function ell(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string, stroke = OUT): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 7);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
}
function limb(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, c: string): void {
  ctx.lineCap = 'round';
  ctx.strokeStyle = OUT;
  ctx.lineWidth = w + 2;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = c;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

// ───────────── body (feet at (20, 41) in a 40x44 canvas) ─────────────
const BODY_W = 40;
const BODY_H = 44;
const FEET = { x: 20, y: 41 };

/** Peasant in a tunic of the team colour: belt, boots, brown hair. Faces forward, so mirroring is free. */
export type Kit = 'villager' | 'spearman' | 'archer' | 'swordsman';

export function villagerBodySprite(color: number, kit: Kit = 'villager'): Sprite {
  const helmet = kit === 'spearman';
  const [c, ctx] = make(BODY_W, BODY_H);
  ctx.translate(10, 12); // the figure is laid out with its feet at (10, 29)
  const tun = hexs(color);
  const tunD = shade(color, -0.4);
  const tunL = shade(color, 0.25);
  const cx = 10;
  const wd = 4.6;
  const shY = 11;
  const hemY = 22;
  const hy = 7;
  ell(ctx, cx, 29.5, 8, 2.6, 'rgba(0,0,0,.28)', 'rgba(0,0,0,0)');
  rect(ctx, cx - 3.4, hemY - 1, 2.6, 6, '#7a6648');
  rect(ctx, cx + 0.8, hemY - 1, 2.6, 6, '#7a6648');
  rect(ctx, cx - 4.2, 26, 3.6, 3.4, '#3b2a1a');
  rect(ctx, cx + 0.6, 26, 3.6, 3.4, '#3b2a1a');
  limb(ctx, cx - wd, shY + 1.5, cx - wd - 1, shY + 8, 3, tunL); // the resting arm
  ell(ctx, cx - wd - 1, shY + 8.6, 1.5, 1.5, SKIN, SKIN_D);
  shape(ctx, [[cx - wd, shY], [cx + wd, shY], [cx + wd + 1.2, hemY], [cx - wd - 1.2, hemY]], tun, tunD);
  const beltY = shY + (hemY - shY) * 0.6;
  rect(ctx, cx - wd - 0.4, beltY, wd * 2 + 0.8, 2, '#4a3220');
  rect(ctx, cx - 1.2, beltY - 0.3, 2.4, 2.6, '#d4b04a', '#7a5f1a');
  ell(ctx, cx, hy, 4.5, 4.5, SKIN, SKIN_D);
  shape(ctx, [[cx - 4.5, hy - 0.5], [cx - 4, hy - 4], [cx, hy - 5.3], [cx + 4, hy - 4], [cx + 4.5, hy - 0.5], [cx + 2.6, hy - 2.4], [cx - 2.6, hy - 2.4]], '#7b4f2a', '#3d2814');
  ctx.fillStyle = '#2a1c10';
  ctx.fillRect(cx - 2.6, hy + 0.6, 1.4, 1.4);
  ctx.fillRect(cx + 1.2, hy + 0.6, 1.4, 1.4);
  if (helmet) {
    // a steel cap with a nose guard and a plume in the team colour
    shape(ctx, [[cx - 5, hy - 0.8], [cx - 4.6, hy - 4.6], [cx, hy - 6.4], [cx + 4.6, hy - 4.6], [cx + 5, hy - 0.8], [cx + 3, hy - 1.8], [cx - 3, hy - 1.8]], '#b9c1c9', '#3f464c');
    rect(ctx, cx - 0.7, hy - 1.8, 1.4, 4, '#9aa3ab', '#3f464c');
    shape(ctx, [[cx - 1.2, hy - 6], [cx, hy - 9.4], [cx + 1.8, hy - 6.2]], tun, tunD);
  }
  if (kit === 'swordsman') {
    // a plain steel helm with a nose guard, and a round shield on the front of the body in the team colour
    shape(ctx, [[cx - 5.4, hy - 0.6], [cx - 4.8, hy - 4.8], [cx, hy - 6.8], [cx + 4.8, hy - 4.8], [cx + 5.4, hy - 0.6], [cx + 3, hy - 1.6], [cx - 3, hy - 1.6]], '#9aa3ab', '#2f363c');
    rect(ctx, cx - 0.7, hy - 1.6, 1.4, 4.2, '#7f8890', '#2f363c');
    ell(ctx, cx + 4.2, hy + 10, 4.6, 5.4, tun, tunD);
    ell(ctx, cx + 4.2, hy + 10, 1.5, 1.8, '#d9dde2', '#2f363c');
  }
  if (kit === 'archer') {
    // a green hood with a feather, and a quiver of arrows on the back
    shape(ctx, [[cx - 5.2, hy - 0.2], [cx - 4.8, hy - 4.8], [cx, hy - 6.6], [cx + 4.8, hy - 4.8], [cx + 5.2, hy - 0.2], [cx + 2.6, hy - 2], [cx - 2.6, hy - 2]], '#4f7d3a', '#223a18');
    shape(ctx, [[cx + 2.4, hy - 6], [cx + 6.5, hy - 9.5], [cx + 4.5, hy - 5]], '#e8e2c8', '#5a5640');
    rect(ctx, cx - 7.6, hy + 4, 2.6, 9, '#6b4423', '#2f1d0e');
    for (const dx of [-7.3, -6.3, -5.4]) rect(ctx, cx + dx, hy + 2.6, 0.7, 2, '#d6cfa8', '#5a5640');
  }
  return { canvas: pixelate(c, 2, 9), ox: FEET.x, oy: FEET.y };
}

// ───────────── working arm + tool ─────────────
/** Handheld tools (axe, pickaxe, rake) are drawn at this fraction of their original size. */
const TOOL_SCALE = 0.5;
/** The spear, sword and bow are drawn at this fraction of their original size. */
export const WEAPON_SCALE = 0.7;
const ARM_SIZE = 84;
const PIVOT = ARM_SIZE / 2;

/**
 * The right arm, with whatever it holds, swung to frame `frame` of ARM_STEPS. Anchored at the shoulder, so
 * place it at the villager's shoulder and it swings from there. Berry baskets stay upright at the hand.
 */
export function armSprite(color: number, tool: HeldTool | null, frame: number): Sprite {
  const angle = (frame / ARM_STEPS) * 2 * Math.PI;
  const [c, ctx] = make(ARM_SIZE, ARM_SIZE);
  ctx.translate(PIVOT, PIVOT);
  const L = ARM_LEN;
  if (tool === 'basket') {
    const hx = (L + 4) * Math.sin(angle);
    const hy = (L + 4) * Math.cos(angle) - 3;
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(hx, hy + 1, 4.8, Math.PI, 0);
    ctx.stroke();
    shape(ctx, [[hx - 6, hy + 2], [hx + 6, hy + 2], [hx + 4.6, hy + 10], [hx - 4.6, hy + 10]], '#b98a46', '#5a3d17');
    ctx.strokeStyle = '#7d5a26';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hx - 5.2, hy + 6);
    ctx.lineTo(hx + 5.2, hy + 6);
    ctx.stroke();
    ctx.fillStyle = '#c4163a';
    for (const [dx, dy] of [[-3, 1.4], [0, 0.4], [3, 1.4]]) {
      ctx.beginPath();
      ctx.arc(hx + dx, hy + dy, 1.8, 0, 7);
      ctx.fill();
    }
  }
  ctx.save();
  ctx.rotate(-angle); // drawn hanging straight down (+y), then rotated into place
  // Tool geometry is written relative to the hand (hanging straight down) and halved by TOOL_SCALE.
  const T = TOOL_SCALE;
  const smaller = tool === 'sword' || tool === 'bow' || tool === 'spear';
  if (smaller) { ctx.save(); ctx.translate(0, L); ctx.scale(WEAPON_SCALE, WEAPON_SCALE); ctx.translate(0, -L); } // soldiers' weapons are drawn smaller, about the hand
  const at = (x: number, y: number): [number, number] => [x * T, L + y * T];
  const pts = (list: [number, number][]) => list.map(([x, y]) => at(x, y));
  if (tool === 'axe') {
    limb(ctx, 0, L - 2, 0, L + 24 * T, 1.6, WOOD);
    shape(ctx, pts([[-0.5, 15], [-6.5, 14], [-7.5, 20], [-6.5, 26], [-0.5, 23.5]]), '#cfd6dc', '#4b5359'); // the blade leads the swing
  } else if (tool === 'pickaxe') {
    limb(ctx, 0, L - 2, 0, L + 24 * T, 1.6, WOOD);
    shape(ctx, pts([[-9, 25], [-5, 20.5], [0, 19.5], [5, 20.5], [9, 25], [5, 23.5], [0, 22.5], [-5, 23.5]]), '#aeb7bf', '#3f464c');
  } else if (tool === 'sword') {
    limb(ctx, 0, L - 5, 0, L + 1, 2.2, '#5b3a1e'); // grip
    limb(ctx, -4.5, L + 1, 4.5, L + 1, 1.8, '#c8b27a'); // crossguard
    shape(ctx, [[-1.8, L + 1.5], [1.8, L + 1.5], [1.4, L + 22], [0, L + 26], [-1.4, L + 22]], '#dfe5ea', '#4b5359'); // the blade
    limb(ctx, 0, L + 2, 0, L + 22, 0.7, '#a9b4bd'); // fuller
  } else if (tool === 'bow') {
    // the bow is held at the end of the arm with its tips up and down; an arrow is nocked and the string pulled back a little
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-9, L - 1); ctx.quadraticCurveTo(0, L + 12, 9, L - 1); ctx.stroke();
    ctx.strokeStyle = '#e8e2c8'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-9, L - 1); ctx.lineTo(0, L - 6); ctx.lineTo(9, L - 1); ctx.stroke();
    limb(ctx, 0, L - 6, 0, L + 13, 1.0, '#d6cfa8');
    shape(ctx, [[-1.6, L + 11], [0, L + 15.5], [1.6, L + 11]], '#d6dce1', '#4b5359');
  } else if (tool === 'spear') {
    limb(ctx, 0, L - 5, 0, L + 21, 1.7, WOOD); // the shaft runs on both sides of the hand (a third shorter than before)
    shape(ctx, [[-1.8, L + 19], [0, L + 25], [1.8, L + 19]], '#d6dce1', '#4b5359'); // the head leads
    ctx.fillStyle = '#c8b27a';
    ctx.fillRect(-1.4, L + 17.5, 2.8, 1.6); // binding
  } else if (tool === 'hammer') {
    limb(ctx, 0, L - 2, 0, L + 22 * T, 1.6, WOOD);
    shape(ctx, pts([[-6, 20], [6, 20], [6, 27], [-6, 27]]), '#9aa3ab', '#3f464c'); // mallet head
    ctx.fillStyle = '#6b4220';
    ctx.fillRect(-6 * T, L + 20 * T, 12 * T, 1.2);
  } else if (tool === 'rake') {
    limb(ctx, 0, L - 2, 0, L + 19 * T, 1.6, WOOD);
    shape(ctx, pts([[-6, 17], [6, 17], [6, 19.6], [-6, 19.6]]), '#7a4e24');
    ctx.fillStyle = '#6b4220';
    for (const x of [-5.2, -2.6, 0, 2.6, 5.2]) ctx.fillRect(x * T - 0.5, L + 19 * T, 1, 3.6 * T + 0.5);
  }
  if (smaller) ctx.restore();
  limb(ctx, 0, 0, 0, L - 1, 3, shade(color, 0.25)); // sleeve
  ell(ctx, 0, L, 1.6, 1.6, SKIN, SKIN_D); // hand
  ctx.restore();
  return { canvas: pixelate(c, 2, 9), ox: PIVOT, oy: PIVOT };
}

// ───────────── the thrown net ─────────────
/** A round fishing net with a rope rim and mesh, centred on its anchor. Scaled and spun by the animation. */
export function netSprite(): Sprite {
  const [c, ctx] = make(32, 32);
  ctx.translate(16, 16);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, 7);
  ctx.clip();
  ctx.fillStyle = 'rgba(214,196,150,.4)';
  ctx.fillRect(-12, -12, 24, 24);
  ctx.strokeStyle = '#8a7648';
  ctx.lineWidth = 1.4;
  for (const k of [-6, 0, 6]) {
    ctx.beginPath();
    ctx.moveTo(k - 14, -14);
    ctx.lineTo(k + 14, 14);
    ctx.moveTo(k + 14, -14);
    ctx.lineTo(k - 14, 14);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#5a4a28';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, 7);
  ctx.stroke();
  return { canvas: pixelate(c, 2, 9), ox: 16, oy: 16 };
}

// ───────────── load icons ─────────────
export const CARRY_ICONS: readonly CarryIcon[] = ['wood', 'gold', 'stone', 'berries', 'fish', 'wheat'];

/** A 24x24 icon shown above a villager hauling a load home, centred on its anchor. */
export function carryIconSprite(icon: CarryIcon): Sprite {
  const [c, ctx] = make(24, 24);
  ctx.translate(12, 12);
  switch (icon) {
    case 'wood':
      for (const [x, y] of [[-4, 4], [4, 4], [0, -3]]) {
        rect(ctx, x - 8, y - 3.4, 16, 6.8, '#8a6338', '#3d2814');
        ell(ctx, x + 8, y, 2.4, 3.4, '#c99a5e', '#3d2814');
      }
      break;
    case 'gold':
      for (const [x, y, r] of [[-4.5, 3.5, 4.5], [4.5, 4, 4], [0, -2.5, 4.8]]) ell(ctx, x, y, r, r * 0.8, '#f3c93a', '#7a5f1a');
      ctx.fillStyle = '#fff3a8';
      ctx.fillRect(-2, -5, 2.4, 1.6);
      break;
    case 'stone':
      shape(ctx, [[-9, 6], [-7, -2], [-2, -6], [4, -5], [9, 1], [8, 6]], '#a6adb3', '#3f464c');
      shape(ctx, [[-2, 6], [0, 1], [4, -1], [9, 3], [8, 6]], '#c8cdd2', '#3f464c');
      break;
    case 'berries':
      shape(ctx, [[-2, -7], [3, -10], [6, -6], [1, -4]], '#3f8a3a', '#10301a');
      for (const [x, y] of [[-4, 0], [3, -1], [-1, 5], [5, 5], [-6, 6]]) ell(ctx, x, y, 3.6, 3.6, '#c4163a', '#5a0a1a');
      break;
    case 'fish':
      shape(ctx, [[-10, 0], [-4, -5], [4, -5], [8, 0], [4, 5], [-4, 5]], '#9db4c4', '#2c4252');
      shape(ctx, [[8, 0], [12, -4], [12, 4]], '#7f98a8', '#2c4252');
      ctx.fillStyle = '#10202c';
      ctx.fillRect(-7, -1.6, 1.8, 1.8);
      break;
    case 'wheat':
      for (const x of [-5, 0, 5]) {
        ctx.strokeStyle = '#8a6a22';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, 9);
        ctx.lineTo(x * 0.6, -3);
        ctx.stroke();
        for (let k = 0; k < 4; k++) ell(ctx, x * 0.6 + (k % 2 ? 1.8 : -1.8), -3 - k * 2.6, 1.7, 2.4, '#e0b83a', '#7a5f1a');
      }
      rect(ctx, -7, 3, 14, 2.4, '#8a5a2b', '#3d2814');
      break;
  }
  return { canvas: pixelate(c, 2, 9), ox: 12, oy: 12 };
}

// ───────────── idle marker + top-bar icons ─────────────
/** A small speech bubble with a yellow "!" shown above a villager who is waiting for orders. */
export function idleMarkerSprite(): Sprite {
  const [c, ctx] = make(24, 24);
  ctx.translate(12, 12);
  shape(ctx, [[-9, -9], [9, -9], [9, 4], [3, 4], [0, 9], [-3, 4], [-9, 4]], '#fff8dc', OUT);
  ctx.fillStyle = '#e8a600';
  ctx.fillRect(-1.6, -6.5, 3.2, 7);
  ctx.fillRect(-1.6, 1.5, 3.2, 2.2);
  return { canvas: pixelate(c, 2, 9), ox: 12, oy: 22 };
}

export type HudIcon = 'wood' | 'gold' | 'stone' | 'food' | 'pop' | 'idle';
export const HUD_ICONS: readonly HudIcon[] = ['wood', 'gold', 'stone', 'food', 'pop', 'idle'];

/** 24x24 icon for the top bar: the same pictures villagers carry, a villager head for population, the bubble for idle. */
export function hudIconSprite(icon: HudIcon): Sprite {
  if (icon === 'wood' || icon === 'gold' || icon === 'stone') return carryIconSprite(icon);
  if (icon === 'food') return carryIconSprite('berries');
  if (icon === 'idle') return { ...idleMarkerSprite(), oy: 12 };
  return bustSprite('villager');
}

/** Head and shoulders of a villager (or, with a helmet, a spearman): the icon of a person in a queue or the population count. */
export function bustSprite(kit: Kit): Sprite {
  const spearman = kit === 'spearman';
  const [c, ctx] = make(24, 24);
  ctx.translate(12, 12);
  shape(ctx, [[-9, 10], [-7, 3], [-3, 1], [3, 1], [7, 3], [9, 10]], spearman ? '#8fa3b8' : kit === 'archer' ? '#6f9a52' : kit === 'swordsman' ? '#a9b4c0' : '#d9dde2', '#2b3036');
  ell(ctx, 0, -4, 5.2, 5.2, SKIN, SKIN_D);
  if (kit === 'swordsman') {
    shape(ctx, [[-5.6, -4], [-5, -8.6], [0, -10.4], [5, -8.6], [5.6, -4], [3, -5.4], [-3, -5.4]], '#9aa3ab', '#2f363c');
  } else if (kit === 'archer') {
    shape(ctx, [[-5.6, -4], [-5, -8.4], [0, -10.6], [5, -8.4], [5.6, -4], [3, -5.4], [-3, -5.4]], '#4f7d3a', '#223a18');
    shape(ctx, [[2, -9.6], [6.4, -12.6], [4.6, -8.4]], '#e8e2c8', '#5a5640');
  } else if (spearman) {
    shape(ctx, [[-5.6, -4], [-5, -8.4], [0, -10.6], [5, -8.4], [5.6, -4], [3, -5.4], [-3, -5.4]], '#b9c1c9', '#3f464c');
    shape(ctx, [[-1.2, -10], [0, -12], [1.4, -10]], '#c4363a', '#5a1414');
  } else {
    shape(ctx, [[-5.2, -4], [-4.6, -8], [0, -10], [4.6, -8], [5.2, -4], [2.8, -6.4], [-2.8, -6.4]], '#7b4f2a', '#3d2814');
  }
  return { canvas: pixelate(c, 2, 9), ox: 12, oy: 12 };
}

/**
 * The picture of a person in the training queue: a head-and-shoulders on a coloured plate, with that unit's own weapon
 * behind it, so each kind reads at a glance (villager: blue + axe, spearman: amber + spear, archer: green + bow,
 * swordsman: red + sword and shield).
 */
export function queueIconSprite(kit: Kit): Sprite {
  const [c, ctx] = make(40, 40);
  const plate = { villager: '#3f6b8f', spearman: '#8a6a2f', archer: '#3f6e3a', swordsman: '#8a3a3a' }[kit];
  ctx.fillStyle = plate;
  ctx.fillRect(0, 0, 40, 40);
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.fillRect(0, 0, 40, 14);
  ctx.save();
  ctx.translate(30, 20);
  ctx.rotate(0.25);
  if (kit === 'villager') {
    limb(ctx, 0, 15, 0, -15, 2.2, WOOD);
    shape(ctx, [[0.5, -15], [8, -17], [9, -9], [0.5, -7]], '#cfd6dc', '#4b5359');
  } else if (kit === 'spearman') {
    limb(ctx, 0, 17, 0, -13, 2, WOOD);
    shape(ctx, [[-2.6, -12], [0, -21], [2.6, -12]], '#e1e6ea', '#4b5359');
  } else if (kit === 'archer') {
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-1, -16); ctx.quadraticCurveTo(10, 0, -1, 16); ctx.stroke();
    ctx.strokeStyle = '#e8e2c8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-1, -16); ctx.lineTo(-1, 16); ctx.stroke();
  } else {
    limb(ctx, 0, 10, 0, 5, 2.6, '#5b3a1e');
    limb(ctx, -4.5, 5, 4.5, 5, 2, '#c8b27a');
    shape(ctx, [[-2, 5], [2, 5], [1.6, -14], [0, -19], [-1.6, -14]], '#e6ebef', '#4b5359');
  }
  ctx.restore();
  ctx.translate(18, 25);
  ctx.scale(1.25, 1.25);
  ctx.drawImage(bustSprite(kit).canvas, -12, -12);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (kit === 'swordsman') {
    ell(ctx, 29, 33, 5.2, 6, '#b9c1c9', '#2f363c'); // its round shield in front
    ell(ctx, 29, 33, 1.7, 1.9, '#d9dde2', '#2f363c');
  }
  ctx.strokeStyle = 'rgba(0,0,0,.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 38, 38);
  return { canvas: pixelate(c, 2, 9), ox: 20, oy: 20 };
}

/** A dark round plate behind a corner icon so it stays readable over a picture. */
function plate(ctx: Ctx): void {
  ctx.fillStyle = 'rgba(18,22,28,.78)';
  ctx.beginPath();
  ctx.arc(8, 8, 8, 0, 7);
  ctx.fill();
}

/** A small hammer, 16x16, the mark in the corner of a build button. */
export function hammerIcon(): HTMLCanvasElement {
  const [c, ctx] = make(16, 16);
  plate(ctx);
  ctx.save(); ctx.translate(8, 8); ctx.scale(0.8, 0.8); ctx.translate(-8, -8);
  limb(ctx, 3.5, 13.5, 10, 6, 2.4, WOOD);
  shape(ctx, [[7.5, 2.5], [14, 6], [12, 9.5], [5.5, 6]], '#c3cbd2', '#3f464c');
  ctx.restore();
  return c;
}

/** The picture on the Demolish button: a heap of broken timber and stones with a red cross over it, w x h px. */
export function demolishIcon(w: number, h: number): HTMLCanvasElement {
  const [c, ctx] = make(w, h);
  const sx = w / 56, sy = h / 38;
  ctx.save(); ctx.scale(sx, sy);
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(28, 31, 22, 5, 0, 0, 7); ctx.fill();
  const plank = (x: number, y: number, len: number, ang: number, col: string): void => { ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = col; ctx.strokeStyle = '#2b1d10'; ctx.lineWidth = 1; ctx.fillRect(-len / 2, -2, len, 4); ctx.strokeRect(-len / 2, -2, len, 4); ctx.restore(); };
  plank(20, 26, 22, -0.5, '#a97a45'); plank(34, 25, 20, 0.45, '#8e602f'); plank(28, 28, 26, 0.08, '#b88650'); plank(26, 22, 14, 1.1, '#96663a');
  for (const [x, y, r, col] of [[14, 29, 5, '#9c988e'], [40, 29, 4.5, '#85817a'], [30, 25, 4, '#a9a59b'], [21, 30, 3.5, '#85817a'], [46, 30, 3, '#9c988e']] as [number, number, number, string][]) {
    ctx.fillStyle = col; ctx.strokeStyle = '#2b2a26'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.75, 0, 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#3a0d0d'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(17, 4); ctx.lineTo(39, 24); ctx.moveTo(39, 4); ctx.lineTo(17, 24); ctx.stroke();
  ctx.strokeStyle = '#e5493a'; ctx.lineWidth = 4.5; ctx.beginPath(); ctx.moveTo(17, 4); ctx.lineTo(39, 24); ctx.moveTo(39, 4); ctx.lineTo(17, 24); ctx.stroke();
  ctx.restore();
  return c;
}

/** A small hourglass, 16x16, the mark in the corner of a train button. */
export function hourglassIcon(): HTMLCanvasElement {
  const [c, ctx] = make(16, 16);
  plate(ctx);
  rect(ctx, 2.5, 1, 11, 2, '#8a5a2b', OUT);
  rect(ctx, 2.5, 13, 11, 2, '#8a5a2b', OUT);
  shape(ctx, [[3.8, 3], [12.2, 3], [8.8, 8], [12.2, 13], [3.8, 13], [7.2, 8]], 'rgba(200,225,240,.55)', '#2b3036');
  shape(ctx, [[5.4, 3.8], [10.6, 3.8], [8, 7.2]], '#e8c96a', '#9a7a22'); // sand above
  shape(ctx, [[5.2, 12.4], [10.8, 12.4], [8, 9.6]], '#e8c96a', '#9a7a22'); // and a heap below
  return c;
}

/**
 * A building as a button picture: the building sprite cropped to what is drawn and scaled to fit inside w x h,
 * keeping its proportions (nearest-neighbour, so it stays pixel art).
 */
export function buildingIcon(type: 'townhall' | 'house' | 'farm' | 'archery' | 'armory' | 'wall' | 'gate' | 'tower', teamColor: number, w: number, h: number): HTMLCanvasElement {
  const src = buildingSprite(type, teamColor, true, type === 'wall' ? 10 : 0).canvas; // a wall is shown as a length of wall
  const sctx = src.getContext('2d')!;
  const d = sctx.getImageData(0, 0, src.width, src.height).data;
  let x0 = src.width, y0 = src.height, x1 = 0, y1 = 0;
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) if (d[(y * src.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const k = Math.min(w / cw, h / ch);
  const [out, octx] = make(w, h);
  octx.imageSmoothingEnabled = false;
  octx.drawImage(src, x0, y0, cw, ch, Math.round((w - cw * k) / 2), Math.round(h - ch * k), Math.round(cw * k), Math.round(ch * k));
  return out;
}
