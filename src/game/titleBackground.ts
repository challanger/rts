/**
 * The welcome screen's backdrop: a home village beside a lake, drawn with the game's own art. Things are placed by where
 * they should be on screen (as fractions of its width and height), so the scene fits phones and desktops alike.
 */
import { ARM_STEPS, SHOULDER, armFrame, type HeldTool } from './animation';
import { HALF_H, buildingDepth, depthOf, tileToWorld, worldToTile } from './iso';
import { bakeGround, buildingSprite, bushSprite, rocksSprite, treeKindFor, treeSprite, type Sprite } from './isoArt';
import { TEAM_COLORS } from './config';
import { armSprite, villagerBodySprite } from './villagerArt';

const MAP = 64;
/** How much of the world (px) is shown across a tall and a wide screen. */
const ACROSS = { tall: 473, wide: 1250 };

const trees = new Map<number, Sprite>(); // drawing a tree is slow and the woods repeat a few kinds

function tree(kind: number): Sprite {
  let s = trees.get(kind);
  if (!s) trees.set(kind, (s = treeSprite(kind)));
  return s;
}

export function drawTitleBackground(canvas: HTMLCanvasElement, width: number, height: number, pixelRatio = 1): void {
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const tall = height > width;
  const zoom = canvas.width / (tall ? ACROSS.tall : ACROSS.wide);
  const viewW = canvas.width / zoom, viewH = canvas.height / zoom;
  const mid = tileToWorld(MAP / 2, MAP / 2, MAP);
  const cam = { x: mid.x - viewW / 2, y: mid.y - viewH / 2 };
  const team = TEAM_COLORS[0];

  let seed = 11; // the same scene every time
  const random = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const water = new Set<string>(), taken = new Set<string>();
  const objects: { depth: number; draw: (g: CanvasRenderingContext2D) => void }[] = [];
  const key = (x: number, y: number): string => `${x},${y}`;
  /** The tile under a spot on screen. */
  const at = (fx: number, fy: number): { x: number; y: number } => {
    const t = worldToTile(cam.x + fx * viewW, cam.y + fy * viewH, MAP);
    return { x: Math.round(t.x), y: Math.round(t.y) };
  };
  const put = (s: Sprite, wx: number, wy: number, depth: number): void => {
    objects.push({ depth, draw: (g) => g.drawImage(s.canvas, Math.round(wx - s.ox), Math.round(wy - s.oy)) });
  };
  const building = (type: 'townhall' | 'house' | 'farm', x: number, y: number): void => {
    const size = type === 'townhall' ? 3 : type === 'farm' ? 2 : 1;
    for (let a = -1; a <= size; a++) for (let b = -1; b <= size; b++) taken.add(key(x + a, y + b));
    const p = tileToWorld(x, y, MAP);
    put(buildingSprite(type, team), p.x, p.y, buildingDepth({ x, y, w: size, h: size }));
  };
  const resource = (s: Sprite, x: number, y: number): void => {
    taken.add(key(x, y));
    const p = tileToWorld(x + 0.5, y + 0.5, MAP);
    put(s, p.x, p.y, depthOf(x + 0.5, y + 0.5));
  };
  const person = (x: number, y: number, tool: HeldTool | null, angle: number, facing: 1 | -1 = 1): void => {
    taken.add(key(Math.floor(x), Math.floor(y)));
    const p = tileToWorld(x, y, MAP);
    const body = villagerBodySprite(team), arm = armSprite(team, tool, armFrame(angle) % ARM_STEPS);
    objects.push({
      depth: depthOf(x, y) + 0.3,
      draw: (g) => {
        g.save();
        g.translate(Math.round(p.x), Math.round(p.y));
        g.scale(facing, 1);
        g.drawImage(body.canvas, -body.ox, -body.oy);
        g.drawImage(arm.canvas, SHOULDER.x - arm.canvas.width / 2, SHOULDER.y - arm.canvas.height / 2);
        g.restore();
      },
    });
  };

  // the village, below the title and the Play button
  const c = at(0.5, tall ? 0.8 : 0.84);
  const x = c.x - 1, y = c.y - 1;
  building('townhall', x, y);
  for (const [dx, dy] of [[-3, 1], [-3, 3], [1, -3], [3, -3]]) building('house', x + dx, y + dy);
  building('farm', x + 1, y + 5);
  building('farm', x + 5, y + 1);
  person(x + 2.5, y + 6, 'rake', 0.7);
  person(x + 6, y + 2.6, 'rake', 0.3, -1);
  person(x + 4.4, y + 4.3, null, 0);
  person(x - 0.5, y + 4.5, 'hammer', 1.6);
  resource(rocksSprite(true), x + 7, y - 2);
  resource(rocksSprite(false), x - 2, y + 7);
  resource(bushSprite(), x + 7, y - 1);
  resource(bushSprite(), x + 8, y - 2);
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) taken.add(key(c.x + a, c.y + b));

  // a lake, and a woodcutter's house across the way
  const lake = at(tall ? 0.85 : 0.88, tall ? 0.13 : 0.2);
  for (let a = -5; a <= 5; a++) {
    for (let b = -5; b <= 5; b++) {
      if (Math.hypot(a, b * 1.2) >= 4 + random() * 0.7) continue;
      water.add(key(lake.x + a, lake.y + b));
      taken.add(key(lake.x + a, lake.y + b));
    }
  }
  const hut = at(0.15, 0.16);
  building('house', hut.x, hut.y);
  const cutter = at(0.3, 0.22);
  person(cutter.x, cutter.y, 'axe', 1.2);

  // woods everywhere else, thin behind the title
  for (let tx = 0; tx < MAP; tx++) {
    for (let ty = 0; ty < MAP; ty++) {
      if (taken.has(key(tx, ty))) continue;
      const p = tileToWorld(tx + 0.5, ty + 0.5, MAP);
      const behindTitle = Math.abs((p.x - cam.x) / viewW - 0.5) < (tall ? 0.5 : 0.22) && Math.abs((p.y - HALF_H - cam.y) / viewH - 0.46) < 0.2;
      const clump = Math.sin(tx * 0.55) + Math.cos(ty * 0.47) + Math.sin((tx + ty) * 0.21);
      if (random() < (behindTitle ? 0.04 : clump > 0.5 ? 0.8 : 0.07)) resource(tree(treeKindFor(tx, ty)), tx, ty);
    }
  }

  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#2f4a22';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(zoom, 0, 0, zoom, -cam.x * zoom, -cam.y * zoom);
  const ground = bakeGround({ width: MAP, height: MAP, terrainAt: (tx: number, ty: number) => (water.has(key(tx, ty)) ? 'water' : 'grass') });
  for (const chunk of ground) g.drawImage(chunk.canvas, chunk.x, chunk.y);
  objects.sort((a, b) => a.depth - b.depth).forEach((o) => o.draw(g));
  // shade the middle and the edges so the title and button stand out
  g.setTransform(1, 0, 0, 1, 0, 0);
  const W = canvas.width, H = canvas.height;
  const shade = g.createRadialGradient(W / 2, H * 0.47, 0, W / 2, H * 0.47, Math.max(W, H) * 0.65);
  shade.addColorStop(0, 'rgba(6,12,6,.5)');
  shade.addColorStop(0.45, 'rgba(6,12,6,.2)');
  shade.addColorStop(1, 'rgba(6,12,6,.55)');
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
}
