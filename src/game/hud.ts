import { ARCHER, BUILDINGS, SPEARMAN, SWORDSMAN, VILLAGER, unitTrainTime } from '../core/config';
import { isComplete, type Building } from '../core/entities';
import type { Cost } from '../core/types';
import { flashing } from './attackAlert';
import { MINIMAP_KIND_COLOR, TEAM_COLORS } from './config';
import type { GameScene } from './scenes/GameScene';
import { HUD_ICONS, buildingIcon, demolishIcon, hammerIcon, hourglassIcon, hudIconSprite, queueIconSprite } from './villagerArt';

/**
 * The HUD as plain HTML over the Phaser canvas (like the canvas preview): top resource bar, the action panel along the
 * bottom (training / build buttons, the training queue), the minimap above it, the tick / cross / turn buttons that float
 * over a building site, the help box and toasts. The browser lays out the text, so it is the same size on every screen.
 */

const HELP_TEXT = [
  'MOUSE',
  '  Left-click select · drag = box select · Right-click = command',
  '  Middle-drag or WASD pan · Wheel zoom',
  '',
  'KEYBOARD',
  '  WASD/Arrows pan · Q/E zoom · Tab cycle villagers · . next idle villager',
  '  Town hall: V villager, P spearman · Archery range: B archer · Armory: Y swordsman · click a queued person to cancel',
  '  Training building selected: Set rally point (or right-click) then click the ground, or a resource for new villagers to work',
  '  Control groups (top left): select units, tap an empty number to store them; 1-6 recall, Ctrl+1-6 store; menu button: Surrender / Quit',
  '  Soldier selected: G guard (default), T attack; click an enemy person or building to attack it',
  '  Villager selected: H house, F farm, R archery range, M armory, Z wall, N gate, K watch tower; arrows move the ghost, Enter builds, Esc cancels',
  '  Walls: drag out a row (or place one tile at a time), the builders carry on from wall to wall; gates (2 wide, N again turns them) stay open until an enemy comes close',
  '  Walls and gates cannot be clicked. X (or the Demolish button): click or drag over your buildings to pull them down, two thirds of the cost comes back; Esc stops',
  '  Space centre view · / toggle this help',
  '',
  'TOUCH',
  '  Tap the town hall to train villagers or spearmen · tap a villager to build, a soldier to guard / attack, tap a queued person to cancel',
  '  Tap a resource, farm, unfinished building or ground to command · tap the idle counter to find idle villagers',
  '  Drag to pan · pinch to zoom · Building: tap where to build, then tap the tick (or the cross to cancel) · placing walls: drag a row · Demolish: tap or sweep over buildings',
].join('\n');

const CSS = `
#hud{position:fixed;inset:0;pointer-events:none;z-index:15;font:14px system-ui,sans-serif;color:#fff;user-select:none;-webkit-user-select:none}
#hud *{box-sizing:border-box}
#hud-top{position:absolute;left:0;right:0;top:0;height:40px;display:flex;justify-content:space-around;align-items:center;gap:6px;padding:0 6px;background:rgba(21,25,30,.94);font-weight:600;pointer-events:auto}
#hud-top>div{white-space:nowrap}
#hud-top img{width:24px;height:24px;margin-right:4px;vertical-align:middle;image-rendering:pixelated}
#hud-idle{cursor:pointer}
#hud-help-btn{position:absolute;right:6px;top:46px;width:36px;height:36px;min-height:0;padding:0;font-weight:bold;pointer-events:auto}
#hud-bottom{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:stretch}
#hud-mm{align-self:flex-end;margin:0 8px 8px 0;border:2px solid #e6e2c4;outline:3px solid #000;outline-offset:-5px;background:#05070c;touch-action:none;pointer-events:auto;cursor:pointer;display:block}
#hud-bar{background:rgba(21,25,30,.94);padding:6px;display:flex;flex-direction:column;gap:5px;pointer-events:auto}
#hud-bar:empty,#hud-bar.none{display:none}
#hud .grp{display:flex;flex-wrap:wrap;gap:5px}
#hud-queue{display:none;gap:4px}
#hud-queue .q{position:relative;width:36px;height:36px;background:#1f2328;border:1px solid #444b53;display:flex;align-items:center;justify-content:center}
#hud-queue .q.full{background:#2f4258;border-color:#7f9bb8;cursor:pointer}
#hud-queue .q.full::after{content:'×';position:absolute;right:3px;top:-1px;font-size:13px;color:#e8e2c8}
#hud-queue .q img{width:34px;height:34px;image-rendering:pixelated;display:none}
#hud-queue .q.full img{display:block}
#hud-queue .q i{position:absolute;left:2px;right:2px;bottom:2px;height:5px;background:rgba(0,0,0,.7);display:none}
#hud-queue .q i b{display:block;height:3px;margin:1px;background:#6bdc6b}
#hud-queue .q.first.full i{display:block}
#hud button{background:#2f4258;color:#fff;border:1px solid #7f9bb8;border-radius:5px;padding:7px 10px;min-height:38px;font:inherit;cursor:pointer;touch-action:manipulation}
#hud button:active{background:#3f5a7a}
#hud button.on{background:#3f8a55;border-color:#9be0b0}
#hud button.bb{position:relative;display:flex;flex-direction:column;align-items:center;width:92px;height:82px;padding:4px 4px 5px;gap:1px}
#hud button.bb .bi{width:56px;height:38px;image-rendering:pixelated}
#hud button.bb .bi.un{width:38px}
#hud button.bb .hm{position:absolute;left:calc(50% - 30px);top:2px;width:16px;height:16px;image-rendering:pixelated;z-index:1}
#hud button.bb .hm.u{left:calc(50% - 21px)}
#hud button.bb .nm{font-size:10px;color:#d5dfea;margin-top:1px;white-space:nowrap}
#hud button.bb .cs{display:flex;gap:6px;font-size:10px;color:#c9d6e4;margin-top:auto}
#hud button.bb .c{display:flex;align-items:center;gap:2px}
#hud button.bb .c img{width:14px;height:14px;image-rendering:pixelated}
#hud .pl{position:absolute;display:none;width:42px;height:42px;min-height:0;padding:0;font-size:22px;line-height:1;border-radius:50%;transform:translate(-50%,-100%);pointer-events:auto}
#hud .pl.ok{background:#2f7d3a;border-color:#8fe29a}
#hud .pl.rot{background:#2f4258;border-color:#7f9bb8}
#hud .pl.no{background:#7a2e2e;border-color:#e29a9a}
#hud .pl:disabled{background:#4a4f55;border-color:#777;opacity:.7}
#hud-msg{position:absolute;left:50%;top:50px;transform:translateX(-50%);background:rgba(0,0,0,.75);padding:6px 12px;border-radius:6px;opacity:0;transition:opacity .3s;white-space:nowrap}
#hud-help{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:calc(100vw - 16px);max-height:calc(100vh - 100px);overflow:auto;background:rgba(0,0,0,.85);padding:14px 18px;border-radius:8px;white-space:pre-wrap;font-size:14px;line-height:1.4;display:none;pointer-events:auto;cursor:pointer}
@media (max-width:700px){#hud-help{font-size:11px}}
@media (max-width:700px),(pointer:coarse){
#hud .grp.bbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(68px,1fr));gap:5px}
#hud button.bb{width:auto;height:66px;padding:3px 2px 4px;min-width:0}
#hud button.bb .bi{width:44px;height:30px}
#hud button.bb .bi.un{width:30px}
#hud button.bb .hm{left:calc(50% - 26px)}
#hud button.bb .nm{max-width:100%;overflow:hidden;text-overflow:ellipsis;font-size:9.5px;letter-spacing:-.2px}
}
`;

type BuildType = 'townhall' | 'house' | 'farm' | 'archery' | 'armory' | 'wall' | 'gate' | 'tower';
type Role = 'villager' | 'spearman' | 'archer' | 'swordsman';

const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export class Hud {
  private readonly root: HTMLDivElement;
  private readonly el = (id: string): HTMLElement => this.root.querySelector<HTMLElement>(`#${id}`)!;
  private readonly mm: HTMLCanvasElement;
  private readonly mmCtx: CanvasRenderingContext2D;
  /** The land (grass / water) at the minimap's size, baked once per size. */
  private mmTerrain: HTMLCanvasElement | null = null;
  private mmSize = 0;
  private mmDrag: number | null = null;
  private readonly queueIcons: Record<Role, string>;
  private readonly costed: { el: HTMLElement; cost: Cost }[] = [];
  private lastRefresh = 0;
  private helpVisible = false;
  private toastTimer = 0;
  private readonly onResize = (): void => this.layoutMinimap();

  constructor(private readonly gs: GameScene) {
    if (!document.getElementById('hud-style')) {
      const style = document.createElement('style');
      style.id = 'hud-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    const team = TEAM_COLORS[gs.humanTeam % TEAM_COLORS.length];
    this.queueIcons = { villager: queueIconSprite('villager').canvas.toDataURL(), spearman: queueIconSprite('spearman').canvas.toDataURL(), archer: queueIconSprite('archer').canvas.toDataURL(), swordsman: queueIconSprite('swordsman').canvas.toDataURL() };
    const resIcon: Record<string, string> = {};
    for (const n of HUD_ICONS) resIcon[n] = hudIconSprite(n).canvas.toDataURL();
    const hammer = hammerIcon().toDataURL();
    const glass = hourglassIcon().toDataURL();

    const costHtml = (cost: Cost): string => Object.entries(cost).map(([k, v]) => `<span class="c"><img src="${resIcon[k]}" alt="">${v}</span>`).join('');
    const unitBtn = (id: string, name: string, role: Role, cost: Cost): string => `<button class="bb" id="${id}" tabindex="-1"><img class="hm u" src="${glass}" alt=""><img class="bi un" src="${this.queueIcons[role]}" alt=""><span class="nm">${name}</span><span class="cs">${costHtml(cost)}</span></button>`;
    const buildBtn = (id: string, name: string, type: BuildType | 'demolish', cost: Cost, note?: string): string => {
      const pic = type === 'demolish' ? demolishIcon(56, 38) : buildingIcon(type, team, 56, 38);
      return `<button class="bb" id="${id}" tabindex="-1"><img class="hm" src="${hammer}" alt=""><img class="bi" src="${pic.toDataURL()}" alt=""><span class="nm">${name}</span><span class="cs">${note ?? costHtml(cost)}</span></button>`;
    };
    const btn = (id: string, label: string): string => `<button id="${id}" tabindex="-1">${label}</button>`;
    const top = (k: string): string => `<div${k === 'idle' ? ' id="hud-idle" title="Click to jump to the next idle villager"' : ''}><img src="${resIcon[k]}" alt=""><b id="hud-r-${k}"></b></div>`;

    this.root = document.createElement('div');
    this.root.id = 'hud';
    this.root.innerHTML = `
<div id="hud-top">${['wood', 'gold', 'stone', 'food', 'pop', 'idle'].map(top).join('')}</div>
<button id="hud-help-btn" tabindex="-1" title="Help">?</button>
<div id="hud-msg"></div>
<button id="hud-pl-ok" class="pl ok" tabindex="-1">✓</button><button id="hud-pl-no" class="pl no" tabindex="-1">✕</button><button id="hud-pl-rot" class="pl rot" tabindex="-1">⟳</button>
<div id="hud-bottom">
  <canvas id="hud-mm"></canvas>
  <div id="hud-bar">
    <div id="hud-queue">${Array.from({ length: VILLAGER.maxQueue }, () => '<div class="q"><img alt=""><i><b></b></i></div>').join('')}</div>
    <div class="grp bbs" id="grp-train">${unitBtn('b-train', 'Villager', 'villager', VILLAGER.cost)}${unitBtn('b-spear', 'Spearman', 'spearman', SPEARMAN.cost)}</div>
    <div class="grp bbs" id="grp-range">${unitBtn('b-archer', 'Archer', 'archer', ARCHER.cost)}</div>
    <div class="grp bbs" id="grp-armory">${unitBtn('b-sword', 'Swordsman', 'swordsman', SWORDSMAN.cost)}</div>
    <div class="grp" id="grp-rally">${btn('b-rally', 'Set rally point')}${btn('b-rally-clear', 'Clear rally')}</div>
    <div class="grp" id="grp-gate">${btn('b-turn', '⟳ Turn gate')}</div>
    <div class="grp" id="grp-mode">${btn('b-guard', 'Guard')}${btn('b-attack', 'Attack')}</div>
    <div class="grp bbs" id="grp-build">${buildBtn('b-hall', 'Town hall', 'townhall', BUILDINGS.townhall.cost)}${buildBtn('b-house', 'House', 'house', BUILDINGS.house.cost)}${buildBtn('b-range', 'Archery range', 'archery', BUILDINGS.archery.cost)}${buildBtn('b-armory', 'Armory', 'armory', BUILDINGS.armory.cost)}${buildBtn('b-farm', 'Farm', 'farm', BUILDINGS.farm.cost)}${buildBtn('b-wall', 'Wall', 'wall', BUILDINGS.wall.cost)}${buildBtn('b-gate', 'Gate', 'gate', BUILDINGS.gate.cost)}${buildBtn('b-tower', 'Watch tower', 'tower', BUILDINGS.tower.cost)}${buildBtn('b-demolish', 'Demolish', 'demolish', {}, '⅔ back')}</div>
  </div>
</div>
<div id="hud-help"></div>`;
    document.body.appendChild(this.root);
    this.el('hud-help').textContent = HELP_TEXT;

    // Nothing pressed on the HUD reaches the game underneath, and buttons never take keyboard focus (Space / Enter are game keys).
    // Releases are let through on purpose: a drag that started on the map (box select, a wall row) must still end over the HUD.
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click', 'contextmenu', 'wheel']) {
      this.root.addEventListener(type, (e) => {
        if (e.target !== this.root) e.stopPropagation();
        if (type === 'mousedown' || type === 'contextmenu') e.preventDefault();
      });
    }

    const bind = (id: string, fn: () => void, cost?: Cost): void => {
      this.el(id).addEventListener('click', fn);
      if (cost) this.costed.push({ el: this.el(id), cost });
    };
    bind('b-train', () => gs.requestTrain(), VILLAGER.cost);
    bind('b-spear', () => gs.requestTrainSpearman(), SPEARMAN.cost);
    bind('b-archer', () => gs.requestTrainArcher(), ARCHER.cost);
    bind('b-sword', () => gs.requestTrainSwordsman(), SWORDSMAN.cost);
    bind('b-rally', () => gs.toggleRally());
    bind('b-rally-clear', () => gs.clearRally());
    bind('b-guard', () => gs.requestSetMode('guard'));
    bind('b-attack', () => gs.requestSetMode('attack'));
    const builds: [string, BuildType][] = [['b-hall', 'townhall'], ['b-house', 'house'], ['b-range', 'archery'], ['b-armory', 'armory'], ['b-farm', 'farm'], ['b-wall', 'wall'], ['b-gate', 'gate'], ['b-tower', 'tower']];
    for (const [id, type] of builds) bind(id, () => gs.beginPlacement(type), BUILDINGS[type].cost);
    bind('b-demolish', () => gs.toggleDemolish());
    bind('hud-pl-ok', () => gs.confirmPlacement());
    bind('hud-pl-no', () => gs.cancelPlacement());
    bind('hud-pl-rot', () => gs.rotatePlacement());
    bind('b-turn', () => gs.rotatePlacement());
    bind('hud-idle', () => gs.centerOnNextIdle());
    bind('hud-help-btn', () => this.toggleHelp());
    bind('hud-help', () => this.setHelp(false));
    this.el('hud-queue').querySelectorAll<HTMLElement>('.q').forEach((q, i) => q.addEventListener('click', () => gs.requestCancelTraining(i)));
    for (const id of ['b-train', 'b-spear', 'b-archer', 'b-sword', 'b-rally', 'b-rally-clear', 'b-guard', 'b-attack', 'b-demolish', ...builds.map(([id]) => id)]) {
      this.el(id).addEventListener('click', () => { this.lastRefresh = 0; }); // the selection or mode may have changed: refresh now
    }

    // minimap: click or drag to move the view
    this.mm = this.el('hud-mm') as HTMLCanvasElement;
    this.mmCtx = this.mm.getContext('2d')!;
    const nav = (e: PointerEvent): void => {
      const r = this.mm.getBoundingClientRect();
      const map = gs.world.map;
      const tx = Math.max(0, Math.min(map.width, ((e.clientX - r.left) / r.width) * map.width));
      const ty = Math.max(0, Math.min(map.height, ((e.clientY - r.top) / r.height) * map.height));
      gs.centerOnTile(tx, ty);
    };
    this.mm.addEventListener('pointerdown', (e) => { this.mmDrag = e.pointerId; this.mm.setPointerCapture(e.pointerId); nav(e); });
    this.mm.addEventListener('pointermove', (e) => { if (this.mmDrag === e.pointerId) nav(e); });
    const end = (e: PointerEvent): void => { if (this.mmDrag === e.pointerId) this.mmDrag = null; };
    this.mm.addEventListener('pointerup', end);
    this.mm.addEventListener('pointercancel', end);
    window.addEventListener('resize', this.onResize);
    this.layoutMinimap();
    this.update(0);
  }

  destroy(): void {
    window.removeEventListener('resize', this.onResize);
    this.root.remove();
  }

  /** Kept for the input controller: the HUD is HTML over the canvas, so the canvas never sees a press meant for it. */
  isOver(_x: number, _y: number): boolean {
    return false;
  }

  showMessage(message: string): void {
    const el = this.el('hud-msg');
    el.textContent = message;
    el.style.opacity = '1';
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (el.style.opacity = '0'), 2000);
  }

  toggleHelp(): void {
    this.setHelp(!this.helpVisible);
  }

  private setHelp(visible: boolean): void {
    this.helpVisible = visible;
    this.el('hud-help').style.display = visible ? 'block' : 'none';
  }

  /** Called every frame: the site buttons follow the camera every frame, the rest refreshes a few times a second. */
  update(time: number): void {
    this.placePlacementButtons();
    if (time - this.lastRefresh < 90 && this.lastRefresh !== 0) return;
    this.lastRefresh = time || 1;
    this.refreshTop();
    this.refreshPanel();
    this.drawMinimap();
    this.reportInsets();
  }

  /** Tell the game how much of the screen the HUD covers at the top and bottom, so the camera can scroll the map clear of it. */
  private reportInsets(): void {
    const top = Math.round(this.el('hud-top').getBoundingClientRect().bottom);
    const bottom = Math.round(window.innerHeight - this.el('hud-bottom').getBoundingClientRect().top);
    this.gs.setViewInsets(Math.max(0, top), Math.max(0, bottom));
  }

  // ───────────────────────────── top bar ─────────────────────────────

  private refreshTop(): void {
    const { world: w, humanTeam: me } = this.gs;
    const r = w.getTeam(me).resources;
    const used = w.populationUsed(me), q = w.populationQueued(me), cap = w.populationCap(me);
    const idle = w.teamVillagers(me).filter((v) => v.state === 'idle').length;
    const set = (k: string, text: string, color = '#fff'): void => {
      const el = this.el(`hud-r-${k}`);
      if (el.textContent !== text) el.textContent = text;
      el.style.color = color;
    };
    set('wood', String(r.wood));
    set('gold', String(r.gold));
    set('stone', String(r.stone));
    set('food', String(r.food));
    set('pop', `${used - q}${q ? `+${q}` : ''}/${cap}`, used >= cap ? '#ff8a80' : '#fff');
    set('idle', String(idle), idle ? '#ffd23a' : '#fff'); // amber while someone is waiting for orders
  }

  // ───────────────────────────── action panel ─────────────────────────────

  /** The selected building if it trains people: the town hall, or a finished archery range / armory. */
  private selectedTrainer(): Building | undefined {
    const gs = this.gs;
    const b = gs.selectedBuilding !== null ? gs.world.buildings.get(gs.selectedBuilding) : undefined;
    return b && (b.type === 'townhall' || ((b.type === 'archery' || b.type === 'armory') && isComplete(b))) ? b : undefined;
  }

  private refreshPanel(): void {
    const gs = this.gs;
    const placing = gs.placement !== null;
    const units = gs.selectedVillagers.size > 0;
    const workers = !placing && gs.selectedWorkers().length > 0;
    const soldiers = !placing && gs.selectedSoldiers().length > 0;
    const trainer = !placing && !units ? this.selectedTrainer() : undefined;
    const show = (id: string, on: boolean): void => { this.el(id).style.display = on ? (this.el(id).classList.contains('bbs') ? '' : 'flex') : 'none'; };
    show('grp-build', workers);
    show('grp-mode', soldiers);
    const gate = gs.placement?.type === 'gate';
    show('grp-gate', gate);
    show('grp-train', trainer?.type === 'townhall');
    show('grp-range', trainer?.type === 'archery');
    show('grp-armory', trainer?.type === 'armory');
    show('grp-rally', !!trainer);
    show('hud-queue', !!trainer);
    this.el('hud-bar').classList.toggle('none', !(workers || soldiers || trainer || gate));

    this.el('b-rally').classList.toggle('on', gs.rallying);
    this.el('b-rally-clear').style.display = trainer?.rally ? '' : 'none';
    const mode = gs.selectedMode();
    this.el('b-guard').classList.toggle('on', mode === 'guard');
    this.el('b-attack').classList.toggle('on', mode === 'attack');
    this.el('b-demolish').classList.toggle('on', gs.demolishing);
    this.el('b-hall').style.display = gs.world.teamBuildings(gs.humanTeam, 'townhall').length > 0 ? 'none' : ''; // only while you have none
    const res = gs.world.getTeam(gs.humanTeam).resources;
    for (const { el, cost } of this.costed) el.style.opacity = res.canAfford(cost) ? '1' : '0.5';

    if (trainer) {
      this.el('hud-queue').querySelectorAll<HTMLElement>('.q').forEach((q, i) => {
        const item = trainer.trainQueue[i];
        q.classList.toggle('full', !!item);
        q.classList.toggle('first', i === 0);
        if (!item) return;
        const img = q.querySelector('img')!;
        if (img.src !== this.queueIcons[item.unit]) img.src = this.queueIcons[item.unit];
        const f = Math.max(0, Math.min(1, 1 - item.remaining / unitTrainTime(item.unit)));
        q.querySelector<HTMLElement>('b')!.style.width = `calc(${f * 100}% - 2px)`;
      });
    }
  }

  /** The tick and cross (and turn, for a gate) float above the building site and follow it as it moves or the view pans. */
  private placePlacementButtons(): void {
    const at = this.gs.world ? this.gs.placementScreenAnchor() : null;
    const ok = this.el('hud-pl-ok') as HTMLButtonElement, no = this.el('hud-pl-no'), rot = this.el('hud-pl-rot');
    if (!at) {
      for (const b of [ok, no, rot]) b.style.display = 'none';
      return;
    }
    const pos = (b: HTMLElement, dx: number): void => { b.style.display = 'block'; b.style.left = `${at.x + dx}px`; b.style.top = `${at.y - 4}px`; };
    pos(ok, -26);
    pos(no, 26);
    if (this.gs.placement?.type === 'gate') pos(rot, 78);
    else rot.style.display = 'none';
    ok.disabled = this.gs.placementProblem() !== null;
  }

  // ───────────────────────────── minimap ─────────────────────────────

  private layoutMinimap(): void {
    const map = this.gs.world.map;
    const size = Math.round(Math.max(100, Math.min(200, Math.min(window.innerWidth, window.innerHeight) * 0.3)));
    const h = Math.round((size * map.height) / map.width);
    const dpr = window.devicePixelRatio || 1;
    this.mm.style.width = `${size}px`;
    this.mm.style.height = `${h}px`;
    this.mm.width = Math.round(size * dpr);
    this.mm.height = Math.round(h * dpr);
    this.mmSize = size;
    // bake the land once at this size
    const t = document.createElement('canvas');
    t.width = this.mm.width;
    t.height = this.mm.height;
    const c = t.getContext('2d')!;
    const sx = t.width / map.width, sy = t.height / map.height;
    for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
      c.fillStyle = map.terrainAt(x, y) === 'water' ? '#2f73b8' : '#4f8a38';
      c.fillRect(Math.floor(x * sx), Math.floor(y * sy), Math.ceil(sx), Math.ceil(sy));
    }
    this.mmTerrain = t;
    this.drawMinimap();
  }

  private drawMinimap(): void {
    if (!this.mmTerrain || !this.mmSize) return;
    const { world, humanTeam: me } = this.gs;
    const map = world.map;
    const ctx = this.mmCtx;
    const dpr = this.mm.width / this.mmSize;
    const Wd = this.mmSize, Hd = this.mm.height / dpr;
    const sx = Wd / map.width, sy = Hd / map.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.mmTerrain, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const vis = world.visionForDisplay(me);
    if (vis) {
      // ground never seen is black, ground seen before but out of sight is veiled; drawn on whole device pixels so the
      // rows meet exactly (no light seams in the black, no darker overlaps in the veil)
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const px = (x: number): number => Math.round((x * this.mm.width) / map.width);
      const py = (y: number): number => Math.round((y * this.mm.height) / map.height);
      for (const [level, color] of [[0, '#05070c'], [1, 'rgba(5,7,12,.45)']] as const) {
        ctx.fillStyle = color;
        for (let y = 0; y < map.height; y++) {
          let start = -1;
          for (let x = 0; x <= map.width; x++) {
            const hit = x < map.width && (level === 0 ? !vis.isExplored(x, y) : vis.isExplored(x, y) && !vis.isVisible(x, y));
            if (hit && start < 0) start = x;
            if (!hit && start >= 0) { ctx.fillRect(px(start), py(y), px(x) - px(start), py(y + 1) - py(y)); start = -1; }
          }
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // a light outline round the ground you know
      const ex = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.width && y < map.height && vis.isExplored(x, y);
      ctx.strokeStyle = 'rgba(230,226,196,.95)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
        if (!ex(x, y)) continue;
        const x0 = x * sx, y0 = y * sy, x1 = x0 + sx, y1 = y0 + sy;
        if (!ex(x, y - 1)) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); }
        if (!ex(x, y + 1)) { ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); }
        if (!ex(x - 1, y)) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); }
        if (!ex(x + 1, y)) { ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); }
      }
      ctx.stroke();
    }
    for (const r of world.resources.values()) {
      if (!world.viewExplored(me, r.x, r.y)) continue;
      ctx.fillStyle = css(MINIMAP_KIND_COLOR[r.kind]);
      ctx.fillRect(r.x * sx, r.y * sy, Math.max(1.5, sx), Math.max(1.5, sy));
    }
    for (const b of world.buildings.values()) {
      if (!world.viewBuilding(me, b)) continue;
      const hit = flashing(world, b.id);
      ctx.fillStyle = hit ? '#fff' : css(world.getTeam(b.teamId).color);
      ctx.fillRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy);
      ctx.lineWidth = hit ? 2 : 1;
      ctx.strokeStyle = hit ? '#ff2020' : 'rgba(0,0,0,.8)';
      ctx.strokeRect(b.x * sx, b.y * sy, b.w * sx, b.h * sy);
    }
    for (const v of world.villagers.values()) {
      if (!world.viewPerson(me, v)) continue;
      const hit = flashing(world, v.id);
      ctx.fillStyle = hit ? '#fff' : css(world.getTeam(v.teamId).color);
      ctx.beginPath();
      ctx.arc(v.x * sx, v.y * sy, hit ? 3.6 : v.teamId === me ? 2.2 : 1.6, 0, Math.PI * 2);
      ctx.fill();
      if (hit) { ctx.strokeStyle = '#ff2020'; ctx.lineWidth = 2; ctx.stroke(); }
    }
    // the player's current view: the screen's four corners are a diamond on the ground
    const cam = this.gs.cameras.main;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, Wd, Hd);
    ctx.clip();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    [[0, 0], [cam.width, 0], [cam.width, cam.height], [0, cam.height]].forEach(([px, py], i) => {
      const wp = this.gs.toWorld(px, py);
      const t = this.gs.worldToTilePos(wp.x, wp.y);
      if (i) ctx.lineTo(t.x * sx, t.y * sy);
      else ctx.moveTo(t.x * sx, t.y * sy);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
}
