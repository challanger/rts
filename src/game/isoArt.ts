/**
 * Medieval isometric art, drawn with Canvas2D at start-up (no image files). Shared by the Phaser game, the
 * single-file preview and nothing else: edit a drawing function here and every renderer picks it up.
 * Each sprite is drawn at full resolution, then run through `pixelate` for the chunky pixel-art look.
 * Replace any of these with hand-drawn PNGs later by registering a texture under the same key.
 */
import { HALF_H, HALF_W, tileToWorld } from './iso';

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

export interface Sprite {
  canvas: HTMLCanvasElement;
  /** Pixel inside the canvas that sits on the sprite's anchor point (see each factory). */
  ox: number;
  oy: number;
}

// ───────────── drawing state & helpers ─────────────
let OX = 0;
let OY = 0;
/** Team colour used for banners, flags and trim while a sprite is being drawn. */
let TEAM = '#3a7bd5';
/** Screen px of a tile-space point (x, y) at height z, relative to the current sprite origin. */
const P = (x: number, y: number, z = 0): Pt => [(x - y) * HALF_W + OX, (x + y) * HALF_H + OY - z];

export const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
/** Lighten (t > 0) or darken (t < 0) a #rrggbb colour. */
function hexC(c: string, t: number): string {
  const n = parseInt(c.slice(1), 16);
  const f = (x: number) => Math.max(0, Math.min(255, Math.round(t < 0 ? x * (1 + t) : x + (255 - x) * t)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
const rngf = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ───────────── drawing blocks (ported from the approved mock-ups) ─────────────
function poly(ctx: Ctx, pts: Pt[], fill?: string | CanvasGradient | null, stroke?: string): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

export function isoBox(ctx: Ctx, x: number, y: number, w: number, h: number, H: number, lc: string, rc: string, line = '#2b1d10', z0 = 0): void {
  const a = P(x, y + h, z0), b = P(x + w, y + h, z0), c = P(x + w, y, z0), a2 = P(x, y + h, z0 + H), b2 = P(x + w, y + h, z0 + H), c2 = P(x + w, y, z0 + H);
  poly(ctx, [a, b, b2, a2], lc, line); poly(ctx, [b, c, c2, b2], rc, line);
}

function plankLines(ctx: Ctx, x: number, y: number, w: number, h: number, z0: number, H: number, step: number, col: string): void {
  ctx.strokeStyle = col; ctx.lineWidth = 1;
  const ln = (a: Pt, b: Pt): void => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
  for (let t = step; t < w - 0.01; t += step) ln(P(x + t, y + h, z0), P(x + t, y + h, z0 + H));
  for (let t = step; t < h - 0.01; t += step) ln(P(x + w, y + h - t, z0), P(x + w, y + h - t, z0 + H));
}

const lerp2 = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function flag(ctx: Ctx, p: Pt, col: string): void { ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0], p[1] - 22); ctx.stroke(); poly(ctx, [[p[0], p[1] - 22], [p[0] + 14, p[1] - 18], [p[0], p[1] - 13]], col, 'rgba(0,0,0,.6)'); }

function thatchRoof(ctx: Ctx, x: number, y: number, w: number, h: number, zb: number, R: number, ov: number, trim: string): void {
  const ln = (a: Pt, b: Pt): void => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
  // hip roof: both visible slopes (front and right) plus a short ridge, so it reads as a whole roof
  const L = P(x - ov, y + h + ov, zb), B = P(x + w + ov, y + h + ov, zb), Rt = P(x + w + ov, y - ov, zb), Tp = P(x - ov, y - ov, zb);
  const Ra = P(x + w * 0.3, y + h / 2, zb + R), Rb = P(x + w * 0.7, y + h / 2, zb + R);
  poly(ctx, [Tp, L, Ra], '#9a7a2a', '#5f4a1c'); poly(ctx, [Rt, Tp, Ra, Rb], '#9a7a2a', '#5f4a1c'); // hidden back faces
  const strands = (from: [Pt, Pt], to: [Pt, Pt], n: number, col: string, w2: number): void => { ctx.strokeStyle = col; ctx.lineWidth = w2; for (let i = 1; i < n; i++) { const t = i / n; ln(lerp2(from[0], from[1], t), lerp2(to[0], to[1], t)); } };
  const fill = (pts: Pt[], c0: string, c1: string, a0: Pt, a1: Pt): void => { const g = ctx.createLinearGradient(a0[0], a0[1], a1[0], a1[1]); g.addColorStop(0, c0); g.addColorStop(1, c1); poly(ctx, pts, g, '#5f4a1c'); ctx.save(); ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.clip(); };
  // right (south-east) slope, in shade
  fill([B, Rt, Rb], '#9c7a2a', '#bf9a3e', B, Rb); strands([B, Rt], [Rb, Rb], 18, 'rgba(70,52,18,.65)', 1.2); strands([B, Rb], [Rt, Rb], 0, '', 1); ctx.restore();
  // front (south-west) slope, lit
  fill([L, B, Rb, Ra], '#b8902f', '#dfbc5d', L, Ra); strands([L, B], [Ra, Rb], 26, 'rgba(95,74,28,.7)', 1.2);
  ctx.strokeStyle = 'rgba(70,52,18,.55)'; ctx.lineWidth = 2; for (const q of [0.3, 0.6]) ln(lerp2(L, Ra, q), lerp2(B, Rb, q)); ctx.restore();
  ctx.strokeStyle = '#6e4d1f'; ctx.lineWidth = 3; ln(Ra, Rb); ln(Rb, B); ln(L, B); ln(B, Rt);
  ctx.strokeStyle = trim; ctx.lineWidth = 2; ln(L, B); ln(B, Rt);
}

function cottage(ctx: Ctx, x: number, y: number, w: number, h: number, H: number, R: number, trim: string, o: { chimney?: boolean } = {}): void {
  const zb = 5 + H, ov = 0.16;
  const sh = P(x + w / 2, y + h / 2); ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(sh[0] + 10, sh[1] + 16, 32 * (w + h) / 2 + 8, 11 * (w + h) / 2 + 6, 0, 0, 7); ctx.fill();
  isoBox(ctx, x - 0.04, y - 0.04, w + 0.08, h + 0.08, 5, '#a29e94', '#7f7b71'); plankLines(ctx, x - 0.04, y - 0.04, w + 0.08, h + 0.08, 0, 5, 0.3, 'rgba(40,38,32,.5)');
  isoBox(ctx, x, y, w, h, H, '#ebdfbc', '#cdbd96', '#2b1d10', 5);
  // wattle-and-daub speckle
  // timber frame: posts, beams, braces
  ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 2.4; const ln = (a: Pt, b: Pt): void => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
  const nx = Math.round(w * 2), ny = Math.round(h * 2);
  for (let i = 0; i <= nx; i++) ln(P(x + (w * i) / nx, y + h, 5), P(x + (w * i) / nx, y + h, zb));
  for (let i = 0; i <= ny; i++) ln(P(x + w, y + h - (h * i) / ny, 5), P(x + w, y + h - (h * i) / ny, zb));
  ln(P(x, y + h, 5 + H * 0.5), P(x + w, y + h, 5 + H * 0.5)); ln(P(x + w, y + h, 5 + H * 0.5), P(x + w, y, 5 + H * 0.5));
  ctx.lineWidth = 1.8; for (let i = 0; i < nx; i++) { const a = x + (w * i) / nx, b = x + (w * (i + 1)) / nx; if (i % 2 === 0) ln(P(a, y + h, 5 + H * 0.5), P(b, y + h, zb)); else ln(P(a, y + h, zb), P(b, y + h, 5 + H * 0.5)); }
  // door and shuttered window on the front face
  const dx = x + w * 0.5 - 0.17; poly(ctx, [P(dx, y + h, 5), P(dx + 0.34, y + h, 5), P(dx + 0.34, y + h, 5 + H * 0.55), P(dx + 0.17, y + h, 5 + H * 0.68), P(dx, y + h, 5 + H * 0.55)], '#4a2f16', '#1d1208');
  const wx = x + w * 0.16; poly(ctx, [P(wx, y + h, 5 + H * 0.5), P(wx + 0.3, y + h, 5 + H * 0.5), P(wx + 0.3, y + h, 5 + H * 0.82), P(wx, y + h, 5 + H * 0.82)], '#26394a', '#1d1208');
  poly(ctx, [P(wx - 0.1, y + h, 5 + H * 0.5), P(wx, y + h, 5 + H * 0.5), P(wx, y + h, 5 + H * 0.82), P(wx - 0.1, y + h, 5 + H * 0.82)], trim, '#1d1208');
  poly(ctx, [P(wx + 0.3, y + h, 5 + H * 0.5), P(wx + 0.4, y + h, 5 + H * 0.5), P(wx + 0.4, y + h, 5 + H * 0.82), P(wx + 0.3, y + h, 5 + H * 0.82)], trim, '#1d1208');
  const sw = P(x + w, y + h * 0.5, 5 + H * 0.6); poly(ctx, [[sw[0] - 7, sw[1] + 3], [sw[0] + 5, sw[1] + 9], [sw[0] + 5, sw[1] - 3], [sw[0] - 7, sw[1] - 9]], '#26394a', '#1d1208');
  thatchRoof(ctx, x, y, w, h, zb, R, ov, trim);
  if (o.chimney !== false) { const cx = x + w * 0.72, cy = y + h * 0.3; isoBox(ctx, cx, cy, 0.24, 0.24, 18, '#9a968c', '#7a766c', '#2b2a26', zb + R * 0.35); const t = P(cx + 0.12, cy + 0.12, zb + R * 0.35 + 18); for (let i = 0; i < 3; i++) { ctx.fillStyle = `rgba(210,210,210,${0.5 - i * 0.14})`; ctx.beginPath(); ctx.ellipse(t[0] + i * 3, t[1] - 5 - i * 7, 4 + i * 2, 3 + i * 1.5, 0, 0, 7); ctx.fill(); } }
}


function logs(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, n: number, h: number, shade: number): void {
  for (let i = 0; i <= n; i++) {
    const t = i / n, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t, hh = h + ((i * 37) % 5) - 2, b = P(px, py, 0), tp = P(px, py, hh);
    const c1 = hexC(i % 2 ? '#8a6338' : '#74502c', shade); ctx.strokeStyle = c1; ctx.lineWidth = 5; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(tp[0], tp[1]); ctx.stroke();
    ctx.strokeStyle = 'rgba(30,18,8,.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(b[0] + 2.5, b[1]); ctx.lineTo(tp[0] + 2.5, tp[1]); ctx.stroke();
    poly(ctx, [[tp[0] - 2.5, tp[1]], [tp[0] + 2.5, tp[1]], [tp[0], tp[1] - 6]], hexC('#9a7040', shade), '#2e1d0c');
  }
  ctx.strokeStyle = hexC('#5a3d1d', shade); ctx.lineWidth = 2.5; for (const z of [7, 18]) { const a = P(x0, y0, z), b = P(x1, y1, z); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
}

/** The town hall's corner tower. `s` narrows its footprint (1 = the town hall's), `R` is the height of the thatched roof. */
function watchtower(ctx: Ctx, cx: number, cy: number, flagCol?: string, s = 1, R = 15): void {
  const w = 0.68 * s, x = cx - w / 2, y = cy - w / 2, hw = w / 2, pl = 1.0 * s;
  isoBox(ctx, x, y, w, w, 30, '#9a6a3a', '#7a5230'); plankLines(ctx, x, y, w, w, 0, 30, 0.12, 'rgba(30,18,8,.55)');
  ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 2.5; const l2 = (a: Pt, b: Pt): void => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }; l2(P(x, y + w, 15), P(x + w, y + w, 15)); l2(P(x + w, y + w, 15), P(x + w, y, 15));
  isoBox(ctx, cx - pl / 2, cy - pl / 2, pl, pl, 6, '#a77544', '#855a34', '#2b1d10', 30); plankLines(ctx, cx - pl / 2, cy - pl / 2, pl, pl, 30, 6, 0.18, 'rgba(30,18,8,.55)');
  isoBox(ctx, x, y, w, w, 13, '#8f6236', '#6f4a2a', '#2b1d10', 36);
  const a = P(cx - 0.16 * s, cy + hw, 46); poly(ctx, [a, P(cx + 0.16 * s, cy + hw, 46), P(cx + 0.16 * s, cy + hw, 39), P(cx - 0.16 * s, cy + hw, 39)], '#1d1208');
  thatchRoof(ctx, x, y, w, w, 49, R, 0.2 * s, TEAM);
  if (flagCol) flag(ctx, P(cx, cy, 49 + R), flagCol);
}

export function isoTownhall(ctx: Ctx, x: number, y: number): void {
  const sh = P(x + 1.5, y + 1.5); ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(sh[0] + 14, sh[1] + 28, 100, 34, 0, 0, 7); ctx.fill();
  poly(ctx, [P(x, y), P(x + 3, y), P(x + 3, y + 3), P(x, y + 3)], '#8a6a42'); // packed-earth yard
  ctx.fillStyle = 'rgba(60,40,20,.25)'; for (let i = 0; i < 40; i++) { const p = P(x + ((i * 53) % 29) / 10, y + ((i * 37) % 29) / 10); ctx.beginPath(); ctx.ellipse(p[0], p[1], 5, 2, 0, 0, 7); ctx.fill(); }
  logs(ctx, x, y + 3, x, y, 24, 32, -0.05); logs(ctx, x, y, x + 3, y, 24, 32, -0.2);
  watchtower(ctx, x, y);
  // courtyard: a stone well and a few crates (no buildings inside the walls)
  { const w = P(x + 1.3, y + 1.4); ctx.fillStyle = '#9c988e'; ctx.strokeStyle = '#2b2a26'; ctx.beginPath(); ctx.ellipse(w[0], w[1], 12, 6, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#1b3a52'; ctx.beginPath(); ctx.ellipse(w[0], w[1] - 1, 8, 4, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w[0] - 10, w[1] - 2); ctx.lineTo(w[0] - 10, w[1] - 20); ctx.moveTo(w[0] + 10, w[1] - 2); ctx.lineTo(w[0] + 10, w[1] - 20); ctx.moveTo(w[0] - 12, w[1] - 20); ctx.lineTo(w[0] + 12, w[1] - 20); ctx.stroke(); }
  isoBox(ctx, x + 1.9, y + 0.5, 0.35, 0.35, 8, '#a77544', '#855a34', '#2b1d10'); isoBox(ctx, x + 0.5, y + 1.9, 0.35, 0.35, 8, '#a77544', '#855a34', '#2b1d10');
  // front-left wall with a gate gap
  logs(ctx, x, y + 3, x + 1, y + 3, 6, 32, 0.08); logs(ctx, x + 2, y + 3, x + 3, y + 3, 6, 32, 0.08);
  for (const gx of [x + 1, x + 2]) { const b = P(gx, y + 3, 0), t = P(gx, y + 3, 38); ctx.strokeStyle = '#5a3d1d'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(...b); ctx.lineTo(...t); ctx.stroke(); }
  ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(...P(x + 0.92, y + 3, 36)); ctx.lineTo(...P(x + 2.08, y + 3, 36)); ctx.stroke();
  poly(ctx, [P(x + 1.15, y + 3, 36), P(x + 1.85, y + 3, 36), P(x + 1.85, y + 3, 27), P(x + 1.5, y + 3, 30), P(x + 1.15, y + 3, 27)], TEAM, '#1b3a6b');
  logs(ctx, x + 3, y + 3, x + 3, y, 24, 32, -0.2);
  watchtower(ctx, x, y + 3); watchtower(ctx, x + 3, y); watchtower(ctx, x + 3, y + 3, TEAM);
}

/** The archery range: a small thatched hut at the back, a weapon rack, and two straw targets on stands in the yard. */
export function isoArchery(ctx: Ctx, x: number, y: number): void {
  poly(ctx, [P(x, y), P(x + 2, y), P(x + 2, y + 2), P(x, y + 2)], '#8a6a42', '#3f2a14'); // packed-earth yard
  ctx.fillStyle = 'rgba(60,40,20,.25)'; for (let i = 0; i < 14; i++) { const p = P(x + ((i * 53) % 19) / 10, y + ((i * 37) % 19) / 10); ctx.beginPath(); ctx.ellipse(p[0], p[1], 5, 2, 0, 0, 7); ctx.fill(); }
  cottage(ctx, x + 0.08, y + 0.08, 1.0, 0.75, 16, 12, TEAM);
  // a rack of bows leaning on the hut
  { const a = P(x + 1.2, y + 0.3, 0), b = P(x + 1.2, y + 0.3, 24); ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.moveTo(a[0] + 10, a[1] + 5); ctx.lineTo(b[0] + 10, b[1] + 5); ctx.moveTo(b[0] - 3, b[1] + 1); ctx.lineTo(b[0] + 13, b[1] + 6); ctx.stroke();
    ctx.strokeStyle = '#8a5a2c'; ctx.lineWidth = 1.6; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(a[0] + 2 + i * 3, a[1] - 20 + i); ctx.quadraticCurveTo(a[0] - 3 + i * 3, a[1] - 9, a[0] + 2 + i * 3, a[1] - 1); ctx.stroke(); } }
  // straw targets on wooden stands
  for (const [tx, ty] of [[x + 1.45, y + 1.45], [x + 0.55, y + 1.55]]) {
    const b = P(tx, ty, 0), t = P(tx, ty, 26);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(b[0] + 6, b[1] + 2, 12, 4, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(b[0] - 7, b[1] + 3); ctx.lineTo(t[0], t[1]); ctx.moveTo(b[0] + 7, b[1] + 3); ctx.lineTo(t[0], t[1]); ctx.stroke();
    const rings: [number, string][] = [[11, '#d9cba0'], [8, '#b53a3a'], [5, '#e9e2c8'], [2.4, '#b53a3a']];
    for (const [r, col] of rings) { ctx.fillStyle = col; ctx.strokeStyle = '#3a2a14'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(t[0], t[1] - 2, r * 0.82, r, 0, 0, 7); ctx.fill(); ctx.stroke(); }
    ctx.strokeStyle = '#d6cfa8'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(t[0] + 1, t[1] - 3); ctx.lineTo(t[0] + 12, t[1] - 8); ctx.stroke(); // an arrow stuck in it
  }
}

/** The armory: a stone smithy with a thatched roof and a chimney, an anvil in the yard and a rack of round shields. */
export function isoArmory(ctx: Ctx, x: number, y: number): void {
  poly(ctx, [P(x, y), P(x + 2, y), P(x + 2, y + 2), P(x, y + 2)], '#7f7a70', '#3a362e'); // flagged yard
  ctx.strokeStyle = 'rgba(40,36,30,.45)'; ctx.lineWidth = 1; for (let i = 1; i < 4; i++) { const a = P(x + i * 0.5, y), b = P(x + i * 0.5, y + 2), c = P(x, y + i * 0.5), d = P(x + 2, y + i * 0.5); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.moveTo(...c); ctx.lineTo(...d); ctx.stroke(); }
  const sh = P(x + 0.8, y + 0.7); ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(sh[0] + 8, sh[1] + 14, 40, 14, 0, 0, 7); ctx.fill();
  isoBox(ctx, x + 0.1, y + 0.1, 1.2, 0.95, 24, '#b9b4a6', '#8d887b', '#2b2720');
  isoBox(ctx, x + 1.0, y + 0.18, 0.22, 0.22, 44, '#8a857a', '#6d685e', '#2b2720'); // chimney
  { const t = P(x + 1.11, y + 0.29, 46); ctx.fillStyle = 'rgba(210,210,210,.55)'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(t[0] + i * 3, t[1] - 5 - i * 7, 5 + i, 3.5 + i * 0.6, 0, 0, 7); ctx.fill(); } }
  thatchRoof(ctx, x + 0.1, y + 0.1, 1.2, 0.95, 29, 13, 0.14, TEAM);
  const d = P(x + 0.7, y + 1.05, 0); poly(ctx, [[d[0] - 6, d[1]], [d[0] + 6, d[1] + 3], [d[0] + 6, d[1] - 13], [d[0] - 6, d[1] - 16]], '#2a1b0d', '#120b05'); // door glowing with the forge
  ctx.fillStyle = 'rgba(255,150,40,.55)'; ctx.fillRect(d[0] - 3, d[1] - 9, 6, 6);
  // anvil on a stump
  { const a = P(x + 1.5, y + 1.35, 0); ctx.fillStyle = '#6a4a28'; ctx.strokeStyle = '#2b1d10'; ctx.fillRect(a[0] - 5, a[1] - 7, 10, 8); ctx.strokeRect(a[0] - 5, a[1] - 7, 10, 8);
    poly(ctx, [[a[0] - 8, a[1] - 9], [a[0] + 9, a[1] - 9], [a[0] + 6, a[1] - 13], [a[0] - 6, a[1] - 13]], '#4b5258', '#1f2428'); }
  // shield rack
  for (const [sx, sy, col] of [[x + 0.35, y + 1.6, TEAM], [x + 0.85, y + 1.7, '#b9c1c9']] as [number, number, string][]) {
    const b = P(sx, sy, 0), t = P(sx, sy, 22); ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(...b); ctx.lineTo(...t); ctx.stroke();
    ctx.fillStyle = col; ctx.strokeStyle = '#2b2a26'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(t[0], t[1] - 2, 8, 9, 0, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9dde2'; ctx.beginPath(); ctx.arc(t[0], t[1] - 2, 2.4, 0, 7); ctx.fill(); }
}

/** Height of the log palisade, the same as the town hall's outer wall. */
const WALL_H = 32;

/** Palisade logs from the tile's middle out towards each neighbour in `mask` (bits 1 = -y, 2 = +x, 4 = +y, 8 = -x), `from` tiles in from the middle. */
function palisadeArms(ctx: Ctx, x: number, y: number, mask: number, bits: number, from = 0): void {
  const c = 0.5, n = from ? 2 : 4;
  if (bits & 8 && mask & 8) logs(ctx, x, y + c, x + c - from, y + c, n, WALL_H, 0.05);
  if (bits & 1 && mask & 1) logs(ctx, x + c, y, x + c, y + c - from, n, WALL_H, -0.12);
  if (bits & 2 && mask & 2) logs(ctx, x + c + from, y + c, x + 1, y + c, n, WALL_H, 0.05);
  if (bits & 4 && mask & 4) logs(ctx, x + c, y + c + from, x + c, y + 1, n, WALL_H, -0.12);
}

/** A thick upright log with a team-colour point, used for wall and gate posts (as in the town hall's gate). */
function postLog(ctx: Ctx, p: Pt, h: number): void {
  const b = P(p[0], p[1], 0), t = P(p[0], p[1], h);
  ctx.strokeStyle = '#5a3d1d'; ctx.lineWidth = 7; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(t[0], t[1]); ctx.stroke();
  poly(ctx, [[t[0] - 3.5, t[1]], [t[0] + 3.5, t[1]], [t[0], t[1] - 7]], TEAM, '#1b3a6b');
}

/**
 * A length of palisade built like the town hall's outer wall: a single row of upright pointed logs held by two rails,
 * with a thicker post in the middle of the tile. It runs from the middle towards each neighbour in `mask`
 * (bits: 1 = towards -y, 2 = +x, 4 = +y, 8 = -x).
 */
export function isoWall(ctx: Ctx, x: number, y: number, mask = 0): void {
  const sh = P(x + 0.5, y + 0.5); ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(sh[0] + 4, sh[1] + 6, 26, 10, 0, 0, 7); ctx.fill();
  palisadeArms(ctx, x, y, mask, 8 | 1);
  postLog(ctx, [x + 0.5, y + 0.5], 38);
  palisadeArms(ctx, x, y, mask, 2 | 4);
}

/**
 * A gate two tiles wide, in the town hall's style: a tall post at each end, a lintel with the team pennant, and two
 * doors made of logs. There is no roof. Shut, the doors meet in the middle; open, each swings out through a quarter
 * turn from its post and stands across the line of the wall. `rotated` runs the gate along y instead of x.
 */
export function isoGate(ctx: Ctx, x: number, y: number, open: boolean, rotated = false): void {
  const L = 2, V = 0.5, E = 0.08, DH = 22, PH = 38;
  // Everything is worked out for a gate along x (u along the gate, v across it), then mapped onto the right axis.
  const tp = (u: number, v: number): Pt => (rotated ? [x + v, y + u] : [x + u, y + v]);
  const pt = (u: number, v: number, z: number): Pt => P(...tp(u, v), z);
  const door = (u0: number, v0: number, u1: number, v1: number): void => { const a = tp(u0, v0), b = tp(u1, v1); logs(ctx, a[0], a[1], b[0], b[1], 6, DH, 0.02); };
  const sh = rotated ? P(x + 0.5, y + 1) : P(x + 1, y + 0.5); ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(sh[0] + 4, sh[1] + 6, 46, 14, 0, 0, 7); ctx.fill();
  const post = (u: number): void => { const t = tp(u, V); postLog(ctx, t, PH); };
  post(E);
  if (open) {
    door(E + 0.04, V, E + 0.04, V + 0.84); // each door swung out towards +v, the side facing the camera
    post(L - E);
    door(L - E - 0.04, V, L - E - 0.04, V + 0.84);
  } else {
    door(E + 0.08, V, L / 2, V);
    door(L / 2, V, L - E - 0.08, V);
    post(L - E);
  }
  ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 6; ctx.lineCap = 'butt';
  const l0 = pt(0, V, 36), l1 = pt(L, V, 36); ctx.beginPath(); ctx.moveTo(l0[0], l0[1]); ctx.lineTo(l1[0], l1[1]); ctx.stroke(); // lintel
  poly(ctx, [pt(0.7, V, 36), pt(1.3, V, 36), pt(1.3, V, 27), pt(1, V, 30), pt(0.7, V, 27)], TEAM, '#1b3a6b'); // pennant
}

/**
 * A watch tower: the town hall's corner tower (log body, platform, upper room, thatched roof in the team colour),
 * a third narrower and a third taller. Palisade runs in from each neighbour in `mask`, as for walls.
 */
export function isoTower(ctx: Ctx, x: number, y: number, mask = 0): void {
  const sh = P(x + 0.5, y + 0.5); ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(sh[0] + 6, sh[1] + 8, 22, 9, 0, 0, 7); ctx.fill();
  palisadeArms(ctx, x, y, mask, 8 | 1, 0.3);
  watchtower(ctx, x + 0.5, y + 0.5, undefined, 2 / 3, 17);
  palisadeArms(ctx, x, y, mask, 2 | 4, 0.3);
}

export function isoFarm(ctx: Ctx, x: number, y: number): void {
  poly(ctx, [P(x, y), P(x + 2, y), P(x + 2, y + 2), P(x, y + 2)], '#7a5430', '#3f2a14');
  for (let i = 0; i < 4; i++) { const t = 0.25 + i * 0.5; const p = P(x + t, y + 0.1), q = P(x + t, y + 1.9); ctx.strokeStyle = '#4e331a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.stroke();
    for (let k = 0; k < 9; k++) { const c = P(x + t, y + 0.2 + k * 0.2); ctx.strokeStyle = '#a7b850'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(c[0], c[1] - 8); ctx.moveTo(c[0] + 2, c[1]); ctx.lineTo(c[0] + 2, c[1] - 6); ctx.stroke(); ctx.fillStyle = '#e0bf4a'; ctx.beginPath(); ctx.arc(c[0], c[1] - 8, 1.4, 0, 7); ctx.fill(); } }
  ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = 2; ctx.beginPath(); [P(x, y), P(x + 2, y), P(x + 2, y + 2), P(x, y + 2), P(x, y)].forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.stroke();
}

const leafP = (ctx: Ctx, lx: number, ly: number, ang: number, len: number, col: string, ol = 'rgba(10,35,15,.8)'): void => { const dx = Math.cos(ang), dy = Math.sin(ang); poly(ctx, [[lx, ly], [lx + dx * len * 0.5 - dy * 3, ly + dy * len * 0.5 + dx * 3], [lx + dx * len, ly + dy * len], [lx + dx * len * 0.5 + dy * 3, ly + dy * len * 0.5 - dx * 3]], col, ol); };

function branch(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, col: string): void { const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l; poly(ctx, [[x0 + nx * w0 / 2, y0 + ny * w0 / 2], [x1 + nx * w1 / 2, y1 + ny * w1 / 2], [x1 - nx * w1 / 2, y1 - ny * w1 / 2], [x0 - nx * w0 / 2, y0 - ny * w0 / 2]], col, '#2a1a0a'); }

function deadTree(ctx: Ctx, p: Pt): void {
  const [x, y] = p; ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(x + 9, y + 1, 17, 5, 0, 0, 7); ctx.fill();
  const col = '#6f6354', hi = '#8d8070';
  branch(ctx, x, y, x - 1, y - 30, 9, 5, col); branch(ctx, x - 1, y - 30, x + 2, y - 58, 5, 2, col);
  for (const [fx, fy, tx, ty, w] of [[-1, -18, -16, -34, 4], [-1, -22, 13, -40, 4], [0, -34, -15, -52, 3.4], [1, -42, 14, -60, 3], [-1, -30, -22, -30, 2.6], [-16, -34, -22, -48, 2], [13, -40, 21, -50, 2]]) branch(ctx, x + fx, y + fy, x + tx, y + ty, w, w * 0.45, col);
  ctx.strokeStyle = hi; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x - 2, y - 2); ctx.lineTo(x - 3, y - 28); ctx.stroke();
  ctx.strokeStyle = 'rgba(20,12,6,.7)'; ctx.beginPath(); ctx.moveTo(x + 2, y); ctx.lineTo(x + 1.5, y - 26); ctx.stroke();
  poly(ctx, [[x - 6, y + 1], [x - 2, y - 6], [x, y + 1]], col, '#2a1a0a'); poly(ctx, [[x + 6, y + 1], [x + 2, y - 5], [x, y + 1]], col, '#2a1a0a');
}

function birch(ctx: Ctx, p: Pt, seed: number, autumn = false): void {
  const [x, y] = p; ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(x + 9, y + 1, 18, 5.5, 0, 0, 7); ctx.fill();
  branch(ctx, x, y, x, y - 34, 6, 4, '#e8e4d8'); branch(ctx, x, y - 24, x - 12, y - 44, 3, 1.5, '#e0dccf'); branch(ctx, x, y - 28, x + 12, y - 46, 3, 1.5, '#e0dccf');
  ctx.fillStyle = '#2b2a26'; for (const [dy, w] of [[-6, 3], [-12, 2], [-18, 3.4], [-26, 2.2]]) ctx.fillRect(x - 3, y + dy, w, 1.6);
  const tones = autumn ? ['#b8731f', '#d9962a', '#ecc14a'] : ['#5f9a3a', '#79b348', '#9bcb62'];
  for (const [cx, cy, n, rad] of [[-12, -46, 11, 9], [12, -48, 11, 9], [0, -54, 13, 11], [-4, -40, 11, 10], [8, -38, 10, 9]]) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, rr = rad * (0.6 + hsh(seed + i + cx) * 0.6); leafP(ctx, x + cx + Math.cos(a) * rr * 0.6, y + cy + Math.sin(a) * rr * 0.4, a + (hsh(seed + i) - 0.5), 8 + hsh(seed + i * 2) * 4, tones[(i + (cx | 0)) % 3 < 0 ? 0 : Math.abs(i + (cx | 0)) % 3], 'rgba(40,50,15,.7)'); }
}

const hsh = (n: number): number => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

function treeRaw(ctx: Ctx, p: Pt, kind: number, pal = '#2e6a2c', wf = 1, tierN = 0): void {
  const [x, y] = p, sc = kind ? 1.22 : 0.98 + hsh(x) * 0.12, seed = Math.round(x * 3 + y);
  ctx.fillStyle = 'rgba(0,0,0,.27)'; ctx.beginPath(); ctx.ellipse(x + 9, y + 1, 19 * sc, 6, 0, 0, 7); ctx.fill();
  // trunk with bark ridges and root flare
  poly(ctx, [[x - 5, y + 1], [x - 3, y - 18], [x + 3, y - 18], [x + 5, y + 1]], '#5a3b1e', '#2a1a0a'); ctx.strokeStyle = 'rgba(25,14,5,.7)'; ctx.lineWidth = 1; for (const dx of [-1.5, 1.5]) { ctx.beginPath(); ctx.moveTo(x + dx, y); ctx.lineTo(x + dx * 0.6, y - 17); ctx.stroke(); }
  const tiers = tierN || (kind ? 5 : 4);
  for (let i = 0; i < tiers; i++) {
    const w = (31 - i * 4.8) * sc * wf, yb = y - 11 - i * 10 * sc, ap = yb - 20 * sc;
    const n = 7, pts: Pt[] = [];
    for (let k = 0; k <= n; k++) { const t = k / n, px = x - w + 2 * w * t, drop = (k % 2 ? 4.5 : 0.5) + hsh(seed + i * 9 + k) * 2.5, edge = Math.abs(t - 0.5) * 2; pts.push([px, yb + drop - edge * 3]); }
    poly(ctx, [[x, ap], ...pts.slice(0, n / 2 + 0.5 | 0), [x, yb + 3]], hexC(pal, 0.14 - i * 0.015), '#12301a');
    poly(ctx, [[x, ap], [x, yb + 3], ...pts.slice((n / 2) | 0).slice(0)], hexC(pal, -0.24 - i * 0.015), '#12301a');
    // needle strokes and a lit upper-left edge
    ctx.lineWidth = 1.1; for (let k = 0; k < 9; k++) { const t = hsh(seed + i * 31 + k), u = hsh(seed + i * 17 + k * 3), px = x - w * (0.1 + 0.8 * u), py = ap + (yb - ap) * (0.2 + 0.7 * t); ctx.strokeStyle = k % 2 ? 'rgba(160,215,110,.55)' : 'rgba(10,40,15,.55)'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 3.5, py + 3); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(190,235,130,.6)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x - 1, ap + 2); ctx.lineTo(x - w * 0.9, yb - 1); ctx.stroke();
  }
  poly(ctx, [[x, y - 11 - (tiers - 1) * 10 * sc - 20 * sc - 7], [x - 3, y - 11 - (tiers - 1) * 10 * sc - 20 * sc + 3], [x + 3, y - 11 - (tiers - 1) * 10 * sc - 20 * sc + 3]], hexC(pal, 0.18), '#12301a');
}

function rocks(ctx: Ctx, p: Pt, gold: boolean): void {
  const [x, y] = p; ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(x + 3, y, 22, 7, 0, 0, 7); ctx.fill();
  const pts = [[-14, -2, 9], [4, -4, 11], [-3, -10, 9], [14, -1, 8]];
  pts.forEach(([dx, dy, s]) => { poly(ctx, [[x + dx - s, y + dy], [x + dx - s * 0.5, y + dy - s * 1.1], [x + dx + s * 0.6, y + dy - s], [x + dx + s, y + dy - 1], [x + dx, y + dy + 3]], '#8f949b', '#3d4147'); poly(ctx, [[x + dx - s * 0.5, y + dy - s * 1.1], [x + dx + s * 0.6, y + dy - s], [x + dx, y + dy - s * 0.3]], '#bfc4cb'); });
  if (gold) [[-8, -6], [5, -8], [10, -3], [-2, -1]].forEach(([dx, dy]) => { poly(ctx, [[x + dx, y + dy - 4], [x + dx + 4, y + dy - 1], [x + dx, y + dy + 2], [x + dx - 4, y + dy - 1]], '#ffd23a', '#8a5a00'); });
}

function bushRaw(ctx: Ctx, p: Pt): void {
  const [x, y] = p, seed = Math.round(x + y * 3);
  ctx.fillStyle = 'rgba(0,0,0,.26)'; ctx.beginPath(); ctx.ellipse(x + 3, y, 20, 6, 0, 0, 7); ctx.fill();
  // bare thorny canes at the base
  ctx.strokeStyle = '#4a321a'; ctx.lineWidth = 1.6; for (const [dx, tx, ty] of [[-9, -13, -9], [-3, -5, -14], [4, 6, -13], [10, 14, -8], [0, 1, -10]]) { ctx.beginPath(); ctx.moveTo(x + dx * 0.4, y); ctx.lineTo(x + tx, y + ty); ctx.stroke(); }
  // leafy mass: many pointed leaves in three tones
  const leaf = (lx: number, ly: number, ang: number, len: number, col: string): void => { const dx = Math.cos(ang), dy = Math.sin(ang); poly(ctx, [[lx, ly], [lx + dx * len * 0.5 - dy * 3.6, ly + dy * len * 0.5 + dx * 3.6], [lx + dx * len, ly + dy * len], [lx + dx * len * 0.5 + dy * 3.6, ly + dy * len * 0.5 - dx * 3.6]], col, 'rgba(10,35,15,.8)'); };
  const tones = ['#2a5f2a', '#367a35', '#4a9140'];
  for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + layer * 0.4, rad = 14 - layer * 3.2, cx = x + Math.cos(a) * rad * (0.8 + hsh(seed + i + layer * 7) * 0.5), cy = y - 9 - layer * 3 + Math.sin(a) * rad * 0.55;
    leaf(cx, cy, a + (hsh(seed + i * 3) - 0.5) * 1.2, 10 + hsh(seed + i) * 4, tones[layer]);
  }
  // berry clusters with a highlight
  for (const [dx, dy] of [[-9, -8], [2, -15], [10, -9], [-2, -6], [-6, -14], [7, -4]]) { for (const [ox, oy] of [[0, 0], [3, 1.6], [1.4, 3.2]]) { ctx.fillStyle = '#c4163a'; ctx.strokeStyle = '#5a0818'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(x + dx + ox, y + dy + oy, 2.6, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(x + dx + ox - 1, y + dy + oy - 1.2, 1, 1); } }
}

/** One fish, nose to the right. `up` = seen from the side (leaping), otherwise flattened as if swimming below the surface. */
function drawFish(ctx: Ctx, fx: number, fy: number, ang: number, sc: number, up: boolean): void {
  ctx.save(); ctx.translate(fx, fy); ctx.rotate(ang); ctx.scale(sc, sc * (up ? 1 : 0.6));
  poly(ctx, [[-13, 0], [-19, -5], [-18, 0], [-19, 5]], '#6f8fa8', '#1f3347'); // tail
  ctx.fillStyle = '#9db6c8'; ctx.strokeStyle = '#1f3347'; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.quadraticCurveTo(-4, -8, 9, -3); ctx.quadraticCurveTo(14, 0, 9, 3); ctx.quadraticCurveTo(-4, 8, -14, 0); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#e8f1f7'; ctx.beginPath(); ctx.moveTo(-10, 1); ctx.quadraticCurveTo(0, 6, 9, 2); ctx.quadraticCurveTo(0, 8, -10, 1); ctx.fill();
  poly(ctx, [[-3, -6], [0, -10], [4, -5]], '#6f8fa8', '#1f3347'); ctx.fillStyle = '#0f1c28'; ctx.fillRect(6, -2, 2, 2);
  ctx.strokeStyle = 'rgba(40,70,95,.7)'; ctx.lineWidth = 0.9; for (const dx of [-6, -2, 2]) { ctx.beginPath(); ctx.moveTo(dx, -4); ctx.lineTo(dx, 3); ctx.stroke(); }
  ctx.restore();
}

/** The pod: just ripples on the water. The only fish is the leaping one; it and its splashes are separate, animated sprites (see fishJump.ts). */
function fishPod(ctx: Ctx, p: Pt): void {
  const [x, y] = p;
  ctx.strokeStyle = 'rgba(220,240,250,.6)'; ctx.lineWidth = 1.4; for (const [rx, ry] of [[26, 11], [17, 7]]) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.stroke(); }
  ctx.fillStyle = 'rgba(15,60,95,.35)'; ctx.beginPath(); ctx.ellipse(x, y + 1, 20, 8, 0, 0, 7); ctx.fill();
}

// ───────────── pixel-art pass ─────────────
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

/** Halve the resolution, reduce the palette with a light ordered dither, scale back up with hard edges. */
export function pixelate(src: HTMLCanvasElement, S = 2, levels = 9): HTMLCanvasElement {
  const lw = Math.max(1, Math.ceil(src.width / S));
  const lh = Math.max(1, Math.ceil(src.height / S));
  const lo = canvas(lw, lh);
  const lc = lo.getContext('2d')!;
  lc.imageSmoothingEnabled = true;
  lc.imageSmoothingQuality = 'high';
  lc.drawImage(src, 0, 0, lw, lh);
  const img = lc.getImageData(0, 0, lw, lh);
  const d = img.data;
  const step = 255 / levels;
  for (let y = 0; y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const i = (y * lw + x) * 4;
      d[i + 3] = d[i + 3] > 110 ? 255 : 0; // hard sprite edges
      if (d[i + 3] === 0) continue;
      const t = (BAYER[y % 4][x % 4] / 16 - 0.5) * step * 0.35;
      for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, Math.round((d[i + k] + t) / step) * step));
    }
  }
  lc.putImageData(img, 0, 0);
  const out = canvas(lw * S, lh * S);
  const oc = out.getContext('2d')!;
  oc.imageSmoothingEnabled = false;
  oc.drawImage(lo, 0, 0, lw * S, lh * S);
  return out;
}

// ───────────── sprite factories ─────────────
function sprite(w: number, h: number, ox: number, oy: number, draw: (ctx: Ctx) => void, pix = true): Sprite {
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  OX = ox;
  OY = oy;
  draw(ctx);
  return { canvas: pix ? pixelate(c) : c, ox, oy };
}

/** 66x34 diamond (1px larger than a tile so neighbours overlap and leave no seams). Anchor = the tile's top corner. */
export function groundTile(kind: 'grass' | 'water', variant: number): Sprite {
  const r = rngf(1000 + variant * 77 + (kind === 'water' ? 500 : 0));
  return sprite(66, 34, 33, 1, (ctx) => {
    ctx.beginPath();
    ctx.moveTo(33, 0);
    ctx.lineTo(66, 17);
    ctx.lineTo(33, 34);
    ctx.lineTo(0, 17);
    ctx.closePath();
    if (kind === 'water') {
      ctx.fillStyle = hexC('#2f78a8', (r() - 0.5) * 0.1);
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = 'rgba(190,225,245,.55)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        const rx = 8 + r() * 50;
        const ry = 7 + r() * 20;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.quadraticCurveTo(rx + 5, ry - 3, rx + 10, ry);
        ctx.stroke();
      }
      return;
    }
    ctx.fillStyle = hexC('#5f8f3a', (r() - 0.5) * 0.1); // fairly calm: tiles differ a little
    ctx.fill();
    ctx.clip();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(40,80,20,.2)' : 'rgba(150,190,80,.2)';
      ctx.beginPath();
      ctx.ellipse(5 + r() * 56, 3 + r() * 28, 5 + r() * 6, 2 + r() * 3, 0, 0, 7);
      ctx.fill();
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(40,85,20,.55)';
    for (let i = 0; i < 3; i++) {
      const rx = 9 + r() * 48;
      const ry = 10 + r() * 20;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 1, ry - 4);
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 2, ry - 3);
      ctx.stroke();
    }
  });
}

export const GRASS_VARIANTS = 6;
export const WATER_VARIANTS = 3;

/** Footprint-sized buildings. Anchor = top corner of the footprint diamond. */
export function buildingSprite(type: 'townhall' | 'house' | 'farm' | 'archery' | 'armory' | 'wall' | 'gate' | 'tower', teamColor: number, open = true, variant = 0): Sprite {
  if (type === 'house') return houseSprite(teamColor, HOUSE_SCALE);
  TEAM = hex(teamColor);
  const [w, h, head] = type === 'townhall' ? [3, 3, 150] : type === 'archery' || type === 'armory' ? [2, 2, 70] : type === 'wall' ? [1, 1, 52] : type === 'gate' ? (variant ? [1, 2, 56] : [2, 1, 56]) : type === 'tower' ? [1, 1, 84] : [2, 2, 30];
  const pad = 30;
  const ox = h * HALF_W + pad;
  const width = (w + h) * HALF_W + pad * 2;
  const height = (w + h) * HALF_H + head + 12;
  return sprite(width, height, ox, head, (ctx) => {
    if (type === 'townhall') isoTownhall(ctx, 0, 0);
    else if (type === 'archery') isoArchery(ctx, 0, 0);
    else if (type === 'armory') isoArmory(ctx, 0, 0);
    else if (type === 'wall') isoWall(ctx, 0, 0, variant);
    else if (type === 'gate') isoGate(ctx, 0, 0, open, variant === 1);
    else if (type === 'tower') isoTower(ctx, 0, 0, variant);
    else isoFarm(ctx, 0, 0);
  });
}

/** Houses are drawn at half size and occupy one tile. */
const HOUSE_SCALE = 0.5;

/** A cottage drawn at `scale` of its original size (footprint, wall and roof heights all scale together). */
export function houseSprite(teamColor: number, scale: number): Sprite {
  TEAM = hex(teamColor);
  const f = 2 * scale, head = Math.ceil(110 * scale) + 10, pad = 30;
  const ox = Math.ceil(f * HALF_W) + pad;
  return sprite(Math.ceil(2 * f * HALF_W) + pad * 2, Math.ceil(2 * f * HALF_H) + head + 12, ox, head, (ctx) => cottage(ctx, 0, 0, f, f, 26 * scale, 18 * scale, TEAM));
}

export const TREE_KINDS = 7;

/** Trees, rocks, bushes and fish pods are anchored at their feet. Scaled to the approved sizes (trees/bushes 70%). */
export function treeSprite(kind: number): Sprite {
  const [W, H, FX, FY] = [140, 180, 70, 160];
  return sprite(W, H, FX, FY, (ctx) => {
    const p: Pt = [FX, FY];
    ctx.translate(p[0], p[1]);
    ctx.scale(0.7, 0.7);
    ctx.translate(-p[0], -p[1]);
    const seed = Math.round(p[0] * 3 + p[1]) + kind * 17;
    if (kind === 3) deadTree(ctx, p);
    else if (kind === 4) birch(ctx, p, seed);
    else if (kind === 2) treeRaw(ctx, p, 1, '#2f6a3a', 0.62, 6);
    else if (kind === 5) treeRaw(ctx, p, 0, '#b8731f', 0.92, 4);
    else if (kind === 6) treeRaw(ctx, p, 1, '#1f4a30', 1.05, 5);
    else treeRaw(ctx, p, kind);
  });
}

export function rocksSprite(gold: boolean): Sprite {
  return sprite(80, 56, 40, 40, (ctx) => rocks(ctx, [40, 40], gold));
}

export function bushSprite(): Sprite {
  return sprite(80, 70, 40, 56, (ctx) => {
    ctx.translate(40, 56);
    ctx.scale(0.7, 0.7);
    ctx.translate(-40, -56);
    bushRaw(ctx, [40, 56]);
  });
}

/** The jumping fish, nose to the right, centred on its anchor; the renderer rotates and moves it along the arc. */
export function fishLeapSprite(): Sprite {
  return sprite(50, 40, 25, 20, (ctx) => drawFish(ctx, 25, 20, 0, 0.65, true));
}

/** A ring of ripples with a few drops, centred on its anchor; the renderer grows and fades it. */
export function fishSplashSprite(): Sprite {
  return sprite(44, 24, 22, 12, (ctx) => {
    ctx.strokeStyle = 'rgba(235,248,255,.95)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(22, 14, 15, 5.5, 0, 0, 7); ctx.stroke();
    ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(22, 14, 8, 3, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(235,248,255,.95)'; for (const [dx, dy] of [[-9, 3], [-3, 0], [5, 1], [10, 4]]) ctx.fillRect(22 + dx, 8 + dy, 2, 2);
  });
}

export function fishPodSprite(): Sprite {
  return sprite(100, 80, 50, 52, (ctx) => fishPod(ctx, [50, 52]));
}

/** Which tree variant a resource uses: a stable mix, mostly conifers. */
export function treeKindFor(x: number, y: number): number {
  const q = hsh(x * 31 + y * 17 + 3);
  return q < 0.28 ? 0 : q < 0.42 ? 1 : q < 0.58 ? 2 : q < 0.7 ? 6 : q < 0.78 ? 5 : q < 0.92 ? 4 : 3;
}

// ───────────── ground, baked in chunks ─────────────
export interface GroundTerrain {
  width: number;
  height: number;
  terrainAt(x: number, y: number): 'grass' | 'water';
}

export interface Chunk {
  canvas: HTMLCanvasElement;
  /** World px of the chunk canvas's top-left corner. */
  x: number;
  y: number;
}

/** Bakes the terrain into a few big canvases (one Phaser image each) instead of thousands of tile sprites. */
export function bakeGround(map: GroundTerrain, chunkTiles = 16): Chunk[] {
  const grass = Array.from({ length: GRASS_VARIANTS }, (_, i) => groundTile('grass', i));
  const water = Array.from({ length: WATER_VARIANTS }, (_, i) => groundTile('water', i));
  const out: Chunk[] = [];
  for (let cy = 0; cy < map.height; cy += chunkTiles) {
    for (let cx = 0; cx < map.width; cx += chunkTiles) {
      const x1 = Math.min(cx + chunkTiles, map.width);
      const y1 = Math.min(cy + chunkTiles, map.height);
      const minX = tileToWorld(cx, y1 - 1, map.height).x - HALF_W - 1;
      const maxX = tileToWorld(x1 - 1, cy, map.height).x + HALF_W + 1;
      const minY = tileToWorld(cx, cy, map.height).y - 1;
      const maxY = tileToWorld(x1 - 1, y1 - 1, map.height).y + 2 * HALF_H + 1;
      const c = canvas(Math.ceil(maxX - minX), Math.ceil(maxY - minY));
      const ctx = c.getContext('2d')!;
      for (let s = cx + cy; s <= x1 - 1 + y1 - 1; s++) {
        for (let tx = cx; tx < x1; tx++) {
          const ty = s - tx;
          if (ty < cy || ty >= y1) continue;
          const h = Math.abs(Math.floor(hsh(tx * 13.7 + ty * 7.1) * 1000));
          const t = map.terrainAt(tx, ty) === 'water' ? water[h % WATER_VARIANTS] : grass[h % GRASS_VARIANTS];
          const p = tileToWorld(tx, ty, map.height);
          ctx.drawImage(t.canvas, Math.round(p.x - minX - t.ox), Math.round(p.y - minY - t.oy));
        }
      }
      out.push({ canvas: c, x: minX, y: minY });
    }
  }
  return out;
}
