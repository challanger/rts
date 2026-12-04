import type { GameMap } from '../core/GameMap';
import { GAME_SUBTITLE, GAME_TITLE, type MapInfo } from './maps';
import { showLoading } from './loading';
import { drawTitleBackground } from './titleBackground';
import { drawTitleLogo } from './titleLogo';
import { DEFAULT_PLAYERS, PLAYER_COUNTS, validPlayers } from './players';

/**
 * The title screen and the map selection screen. Plain DOM laid over the page, so the Phaser game and the canvas
 * preview share them. A new game is started by reloading the page, which gives a clean slate; the map to start with
 * is carried across the reload in `window.name`.
 */

const MARK = 'rts-start:';

/** Reload the page so that it starts straight away on this map with this many players (null: show the title screen). */
export function reloadInto(mapId: string | null, players = DEFAULT_PLAYERS): void {
  window.name = mapId ? `${MARK}${mapId}:${validPlayers(players)}` : '';
  window.location.reload();
}

/** The map and player count the page was asked to start with, if any (and forgets it, so a later plain reload shows the title screen). */
export function takeStartMap(): { mapId: string; players: number } | null {
  const n = window.name;
  window.name = '';
  if (!n.startsWith(MARK)) return null;
  const [mapId, count] = n.slice(MARK.length).split(':');
  return { mapId, players: validPlayers(Number(count)) };
}

const COLORS = { grass: '#4f8a38', water: '#2f73b8', tree: '#1f5a28', stone: '#a0a4aa', gold: '#ffd23a', berries: '#d8264a', fish: '#dfe9f3', start: '#ffffff' };

/** A small picture of a map: ground, water, resources and the starting points. */
export function drawMapThumbnail(map: GameMap, scale = 3): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = map.width * scale;
  c.height = map.height * scale;
  // touch-action: the page turns touch gestures off for canvases (for the game's own), but a swipe starting on a thumbnail must scroll
  c.style.cssText = 'width:100%;height:auto;image-rendering:pixelated;border-radius:6px;display:block;touch-action:manipulation';
  const g = c.getContext('2d')!;
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    g.fillStyle = map.terrainAt(x, y) === 'water' ? COLORS.water : COLORS.grass;
    g.fillRect(x * scale, y * scale, scale, scale);
  }
  for (const r of map.resources) {
    g.fillStyle = COLORS[r.kind];
    g.fillRect(r.x * scale, r.y * scale, scale, scale);
  }
  g.fillStyle = COLORS.start;
  g.strokeStyle = '#000';
  for (const s of map.spawns) {
    g.fillRect((s.x - 1) * scale, (s.y - 1) * scale, scale * 3, scale * 3);
    g.strokeRect((s.x - 1) * scale, (s.y - 1) * scale, scale * 3, scale * 3);
  }
  return c;
}

export interface MenuMap extends MapInfo {
  map: GameMap;
}

const FONT = 'system-ui, "Segoe UI", sans-serif';

/** How long a chosen map card is shown pressed in before the game starts (ms). */
const PRESS_MS = 180;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.style.cssText = css;
  if (text !== undefined) e.textContent = text;
  return e;
};

const button = (label: string, css = ''): HTMLButtonElement => {
  const b = el('button', `font:bold 22px ${FONT};color:#fff;background:#2e7d32;border:3px solid #f3e6b0;border-radius:12px;padding:14px 46px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.6);${css}`, label);
  b.addEventListener('pointerenter', () => (b.style.filter = 'brightness(1.15)'));
  b.addEventListener('pointerleave', () => (b.style.filter = ''));
  return b;
};

/** Shows the title screen; "Play" leads to the map screen; picking a map (and how many players, 2 to 4) puts a loader over its card and calls `onStart`; the menus are removed when that caller takes the loader off (`hideLoading`). Returns a function that removes them. */
export function showMenus(maps: readonly MenuMap[], onStart: (mapId: string, players: number) => void): () => void {
  const root = el('div', `position:fixed;inset:0;z-index:100;display:flex;flex-direction:column;color:#fff;font-family:${FONT};background:radial-gradient(ellipse at 50% 35%,#35582c 0%,#17261a 55%,#0b110d 100%);overflow:auto;text-align:center`);
  document.body.appendChild(root);
  // the welcome screen's backdrop, redrawn when the screen changes size
  const backdrop = el('canvas', 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none');
  let redraw = 0;
  const paintBackdrop = (): void => drawTitleBackground(backdrop, window.innerWidth, window.innerHeight, Math.min(2, window.devicePixelRatio || 1));
  const onResize = (): void => { window.clearTimeout(redraw); redraw = window.setTimeout(paintBackdrop, 150); };
  const dropBackdrop = (): void => { window.clearTimeout(redraw); window.removeEventListener('resize', onResize); backdrop.remove(); };
  const close = () => { dropBackdrop(); root.remove(); };
  /** Centred when it fits, scrollable from the top when it does not. */
  const page = (...kids: HTMLElement[]): HTMLElement => {
    const p = el('div', 'margin:auto;display:flex;flex-direction:column;align-items:center;max-width:100%');
    p.append(...kids);
    return p;
  };

  const title = (): void => {
    root.replaceChildren();
    paintBackdrop();
    window.addEventListener('resize', onResize);
    const logo = drawTitleLogo();
    logo.style.cssText = 'height:min(150px,22vh);width:auto;margin-bottom:12px;image-rendering:pixelated;filter:drop-shadow(0 5px 7px rgba(0,0,0,.8))';
    const h = el('h1', `margin:0;font:900 clamp(40px,9vw,92px)/1.05 Georgia,'Times New Roman',serif;letter-spacing:.04em;color:#f6e3a1;text-shadow:0 4px 0 #6b4a12,0 8px 18px #000`, GAME_TITLE);
    const sub = el('div', 'margin:14px 0 44px;font-size:clamp(14px,2.6vw,22px);color:#cfe3c4;letter-spacing:.12em;text-transform:uppercase', GAME_SUBTITLE);
    const play = button('Play', 'font-size:28px;padding:16px 72px');
    play.addEventListener('click', pick);
    const front = page(logo, h, sub, play);
    front.style.position = 'relative'; // above the backdrop
    root.append(backdrop, front);
  };

  let players: number = DEFAULT_PLAYERS;
  const pick = (): void => {
    dropBackdrop();
    root.replaceChildren();
    const h = el('h2', `margin:24px 0 18px;font:800 clamp(26px,5vw,42px) Georgia,serif;color:#f6e3a1;text-shadow:0 3px 8px #000`, 'Choose a map');
    // how many players: you and one to three computer players
    const bar = el('div', 'display:flex;flex-direction:column;align-items:center;gap:8px;margin:0 0 22px');
    bar.append(el('div', 'font-size:14px;letter-spacing:.12em;text-transform:uppercase;color:#cfe3c4', 'Players'));
    const row = el('div', 'display:flex;gap:10px');
    const note = el('div', 'font-size:13px;color:#9fc08f');
    const opts = PLAYER_COUNTS.map((n) => {
      const b = el('button', `font:bold 20px ${FONT};color:#fff;border:3px solid #6b5a2c;border-radius:10px;padding:8px 22px;cursor:pointer`, String(n));
      b.addEventListener('click', () => { players = n; paint(); });
      row.append(b);
      return b;
    });
    const paint = (): void => {
      opts.forEach((b, i) => { const on = PLAYER_COUNTS[i] === players; b.style.background = on ? '#2e7d32' : 'rgba(0,0,0,.45)'; b.style.borderColor = on ? '#f6e3a1' : '#6b5a2c'; });
      note.textContent = `You and ${players - 1} computer ${players === 2 ? 'player' : 'players'}, each on a different starting point`;
    };
    paint();
    bar.append(row, note);
    const grid = el('div', 'display:flex;flex-wrap:wrap;gap:20px;justify-content:center;max-width:1000px;padding:0 16px');
    let chosen = false;
    for (const m of maps) {
      const card = el('div', 'width:216px;background:rgba(0,0,0,.45);border:3px solid #6b5a2c;border-radius:12px;padding:10px;cursor:pointer;text-align:left;position:relative;transition:transform .12s,border-color .12s,filter .12s,box-shadow .12s;touch-action:manipulation;-webkit-tap-highlight-color:transparent');
      card.append(drawMapThumbnail(m.map, m.map.width <= 48 ? 4 : 3));
      card.append(el('div', 'font:bold 20px Georgia,serif;margin:10px 0 2px;color:#f6e3a1', m.name));
      card.append(el('div', 'font-size:12px;color:#9fc08f;margin-bottom:6px', `${m.map.width} × ${m.map.height} tiles`));
      card.append(el('div', 'font-size:13px;line-height:1.35;color:#dfe9d6', m.description));
      const rest = (): void => { card.style.transform = card.style.filter = card.style.boxShadow = ''; card.style.borderColor = '#6b5a2c'; };
      const lift = (): void => { rest(); card.style.transform = 'translateY(-4px)'; card.style.borderColor = '#f6e3a1'; };
      const press = (): void => { card.style.transform = 'scale(.94)'; card.style.filter = 'brightness(.85)'; card.style.boxShadow = 'inset 0 6px 16px rgba(0,0,0,.8)'; card.style.borderColor = '#f6e3a1'; };
      card.addEventListener('pointerenter', () => { if (!chosen) lift(); });
      card.addEventListener('pointerleave', () => { if (!chosen) rest(); });
      card.addEventListener('pointercancel', () => { if (!chosen) rest(); }); // the touch turned into a scroll
      card.addEventListener('pointerdown', () => { if (!chosen) press(); });
      card.addEventListener('pointerup', () => { if (!chosen) lift(); });
      card.addEventListener('click', () => {
        if (chosen) return;
        chosen = true;
        press();
        window.setTimeout(() => showLoading('Loading…', () => onStart(m.id, players), card, close), PRESS_MS);
      });
      grid.append(card);
    }
    const back = button('Back', 'background:#4a4a4a;font-size:18px;padding:10px 34px;margin:26px 0 24px');
    back.addEventListener('click', () => { if (!chosen) title(); });
    root.append(page(h, bar, grid, back));
  };

  title();
  return close;
}

/** The credits, laid over whatever is on screen (opened from the in-game menu); Back removes them. */
export function showCredits(): void {
  const root = el('div', `position:fixed;inset:0;z-index:120;display:flex;flex-direction:column;color:#fff;font-family:${FONT};background:radial-gradient(ellipse at 50% 35%,#35582c 0%,#17261a 55%,#0b110d 100%);overflow:auto;text-align:center`);
  const h = el('h2', `margin:0 0 26px;font:800 clamp(26px,5vw,42px) Georgia,serif;color:#f6e3a1;text-shadow:0 3px 8px #000`, 'Credits');
  const game = el('div', `font:900 clamp(24px,5vw,40px) Georgia,serif;color:#f6e3a1;text-shadow:0 3px 0 #6b4a12,0 6px 14px #000`, GAME_TITLE);
  const by = el('div', 'margin:22px 0 4px;font-size:clamp(13px,2.4vw,18px);color:#9fc08f;letter-spacing:.14em;text-transform:uppercase', 'Made by');
  const name = el('div', `font:bold clamp(28px,6vw,52px) Georgia,serif;color:#fff;text-shadow:0 3px 10px #000`, 'Aaron Salo');
  const back = button('Back', 'background:#4a4a4a;font-size:18px;padding:10px 34px;margin-top:40px');
  back.addEventListener('click', () => root.remove());
  const page = el('div', 'margin:auto;display:flex;flex-direction:column;align-items:center;max-width:100%');
  page.append(h, game, by, name, back);
  root.append(page);
  document.body.appendChild(root);
}
