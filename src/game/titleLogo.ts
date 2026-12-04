/**
 * The badge above the title: a sword crossed over a spear on a narrow timber shield with a blue band. Drawn the way
 * villagerArt.ts draws gear (dark outlines, the same colours) and run through the game's pixelate() pass.
 */
import { pixelate } from './isoArt';

type Ctx = CanvasRenderingContext2D;
type Pt = readonly [number, number];

export const LOGO_WIDTH = 124;
export const LOGO_HEIGHT = 176;

const OUT = '#1d130a';
const WOOD = '#8a5a2b';
const STEEL_EDGE = '#4b5359';

function fill(g: Ctx, pts: readonly Pt[], colour: string): void {
  g.fillStyle = colour;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
}

function shape(g: Ctx, pts: readonly Pt[], colour: string, line = OUT): void {
  fill(g, pts, colour);
  g.strokeStyle = line;
  g.lineWidth = 2;
  g.lineJoin = 'round';
  g.stroke();
}

function limb(g: Ctx, x0: number, y0: number, x1: number, y1: number, width: number, colour: string): void {
  g.lineCap = 'round';
  for (const [c, w] of [[OUT, width + 4], [colour, width]] as const) {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
}

function shield(g: Ctx): void {
  const mid = LOGO_WIDTH / 2;
  // outlines are given for a wide shield (168 across) and squeezed, keeping the rim an even thickness
  const narrow = (pts: readonly Pt[], inset: number): Pt[] => pts.map(([x, y]) => [mid + ((x - 84) * (mid - inset)) / (84 - inset), y]);
  fill(g, narrow([[0, 0], [168, 0], [164, 92], [130, 142], [84, 172], [38, 142], [4, 92]], 0), '#2b1d10');
  fill(g, narrow([[6, 6], [162, 6], [158, 90], [127, 137], [84, 165], [41, 137], [10, 90]], 6), '#a8741c');
  const face = narrow([[14, 14], [154, 14], [150, 87], [122, 129], [84, 155], [46, 129], [18, 87]], 14);
  fill(g, face, WOOD);
  g.save();
  g.clip(); // to the face: planks, then the band
  for (let x = 14, n = 0; x < LOGO_WIDTH; x += 16, n++) {
    g.fillStyle = n % 2 ? '#7a4d24' : '#8b5a2b';
    g.fillRect(x, 0, 16, LOGO_HEIGHT);
    g.fillStyle = '#4a2f16';
    g.fillRect(x, 0, 2, LOGO_HEIGHT);
  }
  g.fillStyle = '#2c5fa8';
  g.fillRect(0, 58, LOGO_WIDTH, 52);
  g.fillStyle = '#3a7bd5';
  g.fillRect(0, 58, LOGO_WIDTH, 26);
  g.restore();
  for (const [x, y] of [[20, 21], [LOGO_WIDTH - 20, 21], [23, 89], [LOGO_WIDTH - 23, 89], [mid, 147]]) {
    g.fillStyle = '#2b1d10';
    g.fillRect(x - 4, y - 4, 8, 8);
    g.fillStyle = '#cfd6dc';
    g.fillRect(x - 3, y - 3, 5, 5);
  }
}

/** Point up, centred on the origin. */
function sword(g: Ctx): void {
  limb(g, 0, 46, 0, 32, 6, '#5b3a1e');
  shape(g, [[-5, 45], [5, 45], [5, 53], [-5, 53]], '#c8b27a');
  shape(g, [[-6, 30], [0, 30], [0, -56], [-6, -44]], '#e6ebef', STEEL_EDGE);
  shape(g, [[0, 30], [6, 30], [6, -44], [0, -56]], '#aeb7bf', STEEL_EDGE);
  limb(g, -14, 30, 14, 30, 5, '#c8b27a');
}

function spear(g: Ctx): void {
  limb(g, 0, 58, 0, -38, 5, WOOD);
  shape(g, [[-9, -38], [0, -62], [0, -34]], '#e1e6ea', STEEL_EDGE);
  shape(g, [[0, -62], [9, -38], [0, -34]], '#aeb7bf', STEEL_EDGE);
  limb(g, -4, -32, 4, -32, 4, '#c8b27a');
}

export function drawTitleLogo(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = LOGO_WIDTH;
  c.height = LOGO_HEIGHT;
  const g = c.getContext('2d')!;
  shield(g);
  g.shadowColor = 'rgba(0,0,0,.6)';
  g.shadowOffsetY = 4;
  for (const [turn, weapon] of [[-0.72, spear], [0.72, sword]] as const) {
    g.save();
    g.translate(LOGO_WIDTH / 2, 76);
    g.rotate(turn);
    weapon(g);
    g.restore();
  }
  return pixelate(c, 2, 9);
}
