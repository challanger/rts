/**
 * The 32x32 Tiled editor palette (tiles.png), as SVG strings (no Phaser/DOM). The in-game art is drawn by
 * isoArt.ts (world) and villagerArt.ts (villagers, tools, net, load icons).
 */
// ───────────── colour helpers ─────────────
export const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const svg = (w: number, h: number, inner: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;

// ───────────── terrain tiles (32x32) ─────────────
export const TILE_IDS = { grass: 0, water: 1, tree: 2, stone: 3, gold: 4, berries: 5, fish: 6 } as const;
export const TILE_COUNT = 7;

const shadow = (cx: number, cy: number, rx: number, ry: number) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#000" opacity=".28"/>`;

/** Inner SVG markup for one 32x32 tile (no <svg> wrapper) so tiles can be packed into a sheet. */
export function tileMarkup(id: number): string {
  switch (id) {
    case TILE_IDS.grass:
      return `<rect width="32" height="32" fill="#68993b"/>
        <ellipse cx="9" cy="8" rx="9" ry="6" fill="#74a645" opacity=".55"/><ellipse cx="24" cy="22" rx="10" ry="7" fill="#5c8c32" opacity=".5"/>
        <ellipse cx="25" cy="6" rx="6" ry="4" fill="#5c8c32" opacity=".35"/><ellipse cx="6" cy="26" rx="7" ry="4" fill="#74a645" opacity=".4"/>
        <path d="M6 12l1.5-4 1.5 4M21 27l1.5-4 1.5 4M26 14l1-3 1.5 3M13 21l1-3 1.5 3" stroke="#4d7c2b" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
    case TILE_IDS.water:
      return `<rect width="32" height="32" fill="#2c6a9b"/>
        <ellipse cx="22" cy="9" rx="11" ry="6" fill="#255a84" opacity=".55"/><ellipse cx="8" cy="25" rx="10" ry="5" fill="#357aad" opacity=".5"/>
        <path d="M3 10q4-3 8 0t8 0M12 24q4-3 8 0t8 0M0 19q3-2 6 0" stroke="#7fb3d6" stroke-width="1.6" fill="none" opacity=".7" stroke-linecap="round"/>
        <circle cx="26" cy="19" r="1" fill="#fff" opacity=".6"/><circle cx="7" cy="5" r="1" fill="#fff" opacity=".5"/>`;
    case TILE_IDS.tree:
      return `${shadow(16, 29, 10, 3)}
        <rect x="14" y="22" width="4" height="8" fill="#5a3b1e" stroke="#2e1d0c" stroke-width="1"/>
        <g stroke="#14301a" stroke-width="1.2" stroke-linejoin="round">
          <path d="M3 25L16 12L29 25Z" fill="#2c6428"/><path d="M5 17L16 5L27 17Z" fill="#33732f"/><path d="M8 10L16 1L24 10Z" fill="#3f8238"/>
        </g>
        <path d="M16 2L8 24M16 6L6 17" stroke="#8ccf6a" stroke-width="1" opacity=".6"/>`;
    case TILE_IDS.stone:
      return `${shadow(16, 28, 13, 3.5)}
        <path d="M3 27L5 17L10 12L14 14L13 27Z" fill="#7d838a" stroke="#3d4147" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M8 27L10 12L16 6L24 9L29 17L28 27Z" fill="#8f949b" stroke="#3d4147" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M10 12L16 6L24 9L18 15Z" fill="#b6bbc2"/><path d="M18 15L24 9L29 17L22 20Z" fill="#a1a6ad"/>
        <path d="M16 16L14 24M22 20L24 26" stroke="#4b5057" stroke-width="1.2" fill="none" stroke-linecap="round"/>
        <ellipse cx="12" cy="25" rx="3" ry="1.4" fill="#5f8a3a" opacity=".7"/>`;
    case TILE_IDS.gold:
      return `${shadow(16, 28, 13, 3.5)}
        <path d="M3 27L6 15L12 9L21 8L28 14L29 27Z" fill="#6f5d49" stroke="#3a2f22" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M6 15L12 9L21 8L16 15Z" fill="#8c7861"/><path d="M9 27L11 19L18 17L21 27Z" fill="#5a4a39"/>
        <g stroke="#8a5a00" stroke-width="1">
          <path d="M11 17l3-3 3 2-1 4-4 0Z" fill="#ffd23a"/><path d="M20 19l3-2 3 3-2 3-4-1Z" fill="#f2b800"/>
          <path d="M16 11l2-2 2 2-2 2Z" fill="#ffe066"/>
        </g>
        <path d="M24 9v5M21.5 11.5h5" stroke="#fff" stroke-width="1.2" stroke-linecap="round" opacity=".9"/>`;
    case TILE_IDS.berries:
      return `${shadow(16, 28, 12, 3)}
        <path d="M14 27L9 15M16 27L16 11M18 27L24 14" stroke="#4a321a" stroke-width="1.6" fill="none"/>
        <g stroke="#10301a" stroke-width="1" fill="#33783a">
          <path d="M3 22L9 12L12 20L17 8L21 19L27 11L30 23L16 27Z"/>
        </g>
        <g fill="#c4163a" stroke="#6b0a1f" stroke-width=".8"><circle cx="10" cy="17" r="2.3"/><circle cx="17" cy="14" r="2.3"/><circle cx="23" cy="18" r="2.3"/><circle cx="14" cy="22" r="2.3"/><circle cx="21" cy="23" r="2"/></g>`;
    case TILE_IDS.fish:
      return `<ellipse cx="16" cy="17" rx="13" ry="7" fill="none" stroke="#fff" stroke-width="1.2" opacity=".55"/>
        <ellipse cx="16" cy="17" rx="8" ry="4" fill="none" stroke="#fff" stroke-width="1" opacity=".4"/>
        <g transform="rotate(-18 16 16)">
          <path d="M23 16L30 10L29 16L30 22Z" fill="#9fb4c8" stroke="#2f475c" stroke-width="1.2" stroke-linejoin="round"/>
          <path d="M4 16Q10 8 20 10Q25 12 24 16Q25 20 20 22Q10 24 4 16Z" fill="#d3deea" stroke="#2f475c" stroke-width="1.3" stroke-linejoin="round"/>
          <path d="M7 17Q14 21 22 19Q14 23 7 17Z" fill="#f3f7fb"/><path d="M11 10l3-3 3 3" fill="#9fb4c8" stroke="#2f475c" stroke-width="1"/>
          <circle cx="8.5" cy="14.5" r="1.3" fill="#152433"/><path d="M13 12v8M16 12v8" stroke="#8aa3ba" stroke-width=".8"/>
        </g>`;
    default:
      throw new Error(`Unknown tile id ${id}`);
  }
}

/** The whole tileset as one 224x32 image (tiles.png is rasterised from this). */
export function tilesheetSvg(): string {
  const parts = Array.from({ length: TILE_COUNT }, (_, i) => `<g transform="translate(${i * 32},0)">${tileMarkup(i)}</g>`);
  return svg(32 * TILE_COUNT, 32, parts.join(''));
}
