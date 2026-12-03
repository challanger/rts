/**
 * Builds preview/index.html: one self-contained file (JS, level, tileset all inlined) that runs the
 * real src/core simulation with a Canvas 2D renderer. Needs `esbuild` (installed with Vite).
 *   npm run build:preview
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { ARCHER, BUILDINGS, SPEARMAN, SWORDSMAN, VILLAGER } from '../src/core/config';

const root = process.cwd();
const result = await build({
  entryPoints: [resolve(root, 'tools/preview/main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  loader: { '.png': 'dataurl' },
  write: false,
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const btn = (id: string, label: string, cost?: string) => `<button id="${id}">${label}${cost ? `<small>(${cost})</small>` : ''}</button>`;
const costIcons = (cost: Record<string, number>) => Object.entries(cost).map(([k, v]) => `<span class="c"><img data-res="${k}" alt="">${v}</span>`).join('');
const bbtn = (id: string, name: string, type: string, cost: Record<string, number>, unit = false) => `<button class="bb" id="${id}"><img class="hm${unit ? ' u' : ''}" ${unit ? 'data-glass' : 'data-hammer'} alt=""><img class="bi${unit ? ' un' : ''}" ${unit ? `data-u="${type}"` : `data-b="${type}"`} alt=""><span class="nm">${name}</span><span class="cs">${costIcons(cost)}</span></button>`;
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>RTS Game preview</title>
<style>
  *{box-sizing:border-box} html,body{margin:0;height:100%;background:#101418;color:#fff;font:14px system-ui,sans-serif;overflow:hidden}
  #app{display:flex;flex-direction:column;height:100%}
  #top{display:flex;justify-content:space-around;align-items:center;gap:6px;padding:8px 6px;background:#15191e;font-weight:600}
  #top-idle{cursor:pointer;user-select:none}
  #top img.i{width:24px;height:24px;margin-right:4px;vertical-align:middle;image-rendering:pixelated}
  #stage{flex:1;min-height:0;position:relative}
  #c{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:crosshair}
  #msg{position:absolute;left:50%;top:10px;transform:translateX(-50%);background:rgba(0,0,0,.75);padding:6px 12px;border-radius:6px;opacity:0;transition:opacity .3s;pointer-events:none;white-space:nowrap}
  #bar{background:#15191e;padding:6px;display:flex;flex-direction:column;gap:5px;min-height:56px}
  .pl{position:absolute;display:none;width:42px;height:42px;padding:0;font-size:22px;line-height:1;border-radius:50%;transform:translate(-50%,-100%)}
  .pl.ok{background:#2f7d3a;border-color:#8fe29a}
  .pl.rot{background:#2f4258;border-color:#7f9bb8}
  .pl.no{background:#7a2e2e;border-color:#e29a9a}
  .pl:disabled{background:#4a4f55;border-color:#777;opacity:.7}
  .grp{display:flex;flex-wrap:wrap;gap:5px}
  #queue{display:none;gap:4px}
  #queue .q{position:relative;width:36px;height:36px;background:#1f2328;border:1px solid #444b53;display:flex;align-items:center;justify-content:center}
  #queue .q.full{background:#2f4258;border-color:#7f9bb8;cursor:pointer}
  #queue .q.full:hover{border-color:#ffb4a8}
  #queue .q.full::after{content:'×';position:absolute;right:3px;top:-1px;font-size:13px;color:#e8e2c8}
  #queue .q img{width:34px;height:34px;image-rendering:pixelated;display:none}
  #queue .q.full img{display:block}
  #queue .q i{position:absolute;left:2px;right:2px;bottom:2px;height:5px;background:rgba(0,0,0,.7);display:none}
  #queue .q i b{display:block;height:3px;margin:1px;background:#6bdc6b}
  #queue .q.first.full i{display:block}
  button{background:#2f4258;color:#fff;border:1px solid #7f9bb8;border-radius:5px;padding:7px 10px;min-height:38px;font:inherit;cursor:pointer}
  button small{display:block;font-size:10px;color:#a9bccf;margin-top:1px}
  button:active{background:#3f5a7a}
  button.bb{position:relative;display:flex;flex-direction:column;align-items:center;width:92px;height:82px;padding:4px 4px 5px;gap:1px}
  button.bb .bi{width:56px;height:38px;image-rendering:pixelated}
  button.bb .bi.un{width:38px}
  button.bb .hm{position:absolute;left:calc(50% - 30px);top:2px;width:16px;height:16px;image-rendering:pixelated;z-index:1}
  button.bb .hm.u{left:calc(50% - 21px)}
  button.bb .nm{font-size:10px;color:#d5dfea;margin-top:1px}
  button.bb .cs{display:flex;gap:6px;font-size:10px;color:#c9d6e4;margin-top:auto}
  button.bb .c{display:flex;align-items:center;gap:2px}
  button.bb .c img{width:14px;height:14px;image-rendering:pixelated}
  button.on{background:#3f8a55;border-color:#9be0b0}
</style></head>
<body><div id="app">
<div id="top"><div><img class="i" id="ic-wood" alt=""><b id="r-wood"></b></div><div><img class="i" id="ic-gold" alt=""><b id="r-gold"></b></div><div><img class="i" id="ic-stone" alt=""><b id="r-stone"></b></div><div><img class="i" id="ic-food" alt=""><b id="r-food"></b></div><div><img class="i" id="ic-pop" alt=""><b id="r-pop"></b></div><div id="top-idle" title="Click to jump to the next idle villager"><img class="i" id="ic-idle" alt=""><b id="r-idle"></b></div></div>
<div id="stage"><canvas id="c"></canvas><div id="msg"></div><button id="pl-ok" class="pl ok">✓</button><button id="pl-no" class="pl no">✕</button><button id="pl-rot" class="pl rot">⟳</button></div>
<div id="bar">
<div id="queue">${Array.from({ length: 5 }, () => '<div class="q"><img alt=""><i><b></b></i></div>').join('')}</div>
<div class="grp" id="grp-train">${bbtn('b-train', 'Villager', 'villager', VILLAGER.cost, true)}${bbtn('b-spear', 'Spearman', 'spearman', SPEARMAN.cost, true)}</div>
<div class="grp" id="grp-armory">${bbtn('b-sword', 'Swordsman', 'swordsman', SWORDSMAN.cost, true)}</div>
<div class="grp" id="grp-range">${bbtn('b-archer', 'Archer', 'archer', ARCHER.cost, true)}</div>
<div class="grp" id="grp-rally">${btn('b-rally', 'Set rally point')}${btn('b-rally-clear', 'Clear rally')}</div>
<div class="grp" id="grp-mode">${btn('b-guard', 'Guard')}${btn('b-attack', 'Attack')}</div>
<div class="grp" id="grp-build">${bbtn('b-hall', 'Town hall', 'townhall', BUILDINGS.townhall.cost)}${bbtn('b-house', 'House', 'house', BUILDINGS.house.cost)}${bbtn('b-range', 'Archery range', 'archery', BUILDINGS.archery.cost)}${bbtn('b-armory', 'Armory', 'armory', BUILDINGS.armory.cost)}${bbtn('b-farm', 'Farm', 'farm', BUILDINGS.farm.cost)}${bbtn('b-wall', 'Wall', 'wall', BUILDINGS.wall.cost)}${bbtn('b-gate', 'Gate', 'gate', BUILDINGS.gate.cost)}${bbtn('b-tower', 'Watch tower', 'tower', BUILDINGS.tower.cost)}${bbtn('b-demolish', 'Demolish', 'demolish', {}).replace('<span class="cs"></span>', '<span class="cs">⅔ back</span>')}</div>
</div></div>
<script>${js}</script></body></html>`;

mkdirSync(resolve(root, 'preview'), { recursive: true });
writeFileSync(resolve(root, 'preview/index.html'), html);
console.log(`Wrote preview/index.html (${Math.round(html.length / 1024)} KB)`);
