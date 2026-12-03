import Phaser from 'phaser';
import { ARCHER, BUILDINGS, SPEARMAN, SWORDSMAN, VILLAGER, unitTrainTime } from '../../core/config';
import { isComplete } from '../../core/entities';
import { TEAM_COLORS } from '../config';
import { buildingIcon, demolishIcon, hammerIcon, hourglassIcon } from '../villagerArt';
import type { Cost } from '../../core/types';
import { Minimap } from '../ui/Minimap';
import type { GameScene } from './GameScene';

const QUEUE_SLOT = 36;
const BUILD_ICON_W = 56;
const BUILD_ICON_H = 38;

type Group = 'train' | 'range' | 'armory' | 'rally' | 'build' | 'mode' | 'hidden';

interface Button {
  group: Group;
  bg: Phaser.GameObjects.Rectangle;
  text: Phaser.GameObjects.Text;
  /** Smaller, lighter second line (the cost), if any. */
  sub?: Phaser.GameObjects.Text;
  subLabel?: () => string;
  label: () => string;
  enabled: () => boolean;
  /** Highlighted while true (the current spearman mode). */
  active?: () => boolean;
  onClick: () => void;
  /** Build buttons only: a picture of the building, a hammer in the corner and the cost as resource icons. */
  rich?: { icon: Phaser.GameObjects.Image; hammer: Phaser.GameObjects.Image; hasHammer: boolean; costs: { img?: Phaser.GameObjects.Image; txt: Phaser.GameObjects.Text }[] };
  visible: boolean;
  /** Left out of the bar while this is true (the town hall button only shows when you have no town hall). */
  hide?: () => boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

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

/** HUD: top resource bar, action panel, minimap, toasts. Runs on top of GameScene. */
export class UIScene extends Phaser.Scene {
  private gs!: GameScene;
  private mobile = false;

  private topBg!: Phaser.GameObjects.Rectangle;
  private topItems: { icon: Phaser.GameObjects.Image; text: Phaser.GameObjects.Text }[] = [];
  private panelBg!: Phaser.GameObjects.Rectangle;
  private buttons: Button[] = [];
  private helpBtn!: Button;
  private confirmBtn!: Button;
  private cancelBtn!: Button;
  /** Turns a gate being placed. */
  private rotateBtn!: Button;
  private helpBg!: Phaser.GameObjects.Rectangle;
  private helpText!: Phaser.GameObjects.Text;
  private helpVisible = true;
  private toast!: Phaser.GameObjects.Text;
  private minimap!: Minimap;
  /** The town hall's training queue: slot backgrounds and progress drawn here, a person icon per slot. */
  private queueGfx!: Phaser.GameObjects.Graphics;
  private queueIcons: Phaser.GameObjects.Image[] = [];
  private queueZones: Phaser.GameObjects.Rectangle[] = [];
  private queueAt: { x: number; y: number } | null = null;
  private minimapPointer: number | null = null;

  private topH = 36;
  private panelRect = new Phaser.Geom.Rectangle();
  private lastRefresh = 0;
  private lastLayoutKey = '';

  constructor() {
    super('UI');
  }

  create(): void {
    this.gs = this.scene.get('Game') as GameScene;
    this.mobile = !this.sys.game.device.os.desktop;

    this.topBg = this.add.rectangle(0, 0, 10, 10, 0x15191e, 0.94).setOrigin(0, 0);
    for (const k of ['wood', 'gold', 'stone', 'food', 'pop', 'idle'] as const) this.topItems.push(this.makeTopItem(`hud-${k}`));

    this.panelBg = this.add.rectangle(0, 0, 10, 10, 0x15191e, 0.88).setOrigin(0, 0);
    this.queueGfx = this.add.graphics().setDepth(2);
    for (let i = 0; i < VILLAGER.maxQueue; i++) {
      // a click on a queued person cancels it (and gives the cost back)
      this.queueZones.push(this.add.rectangle(0, 0, QUEUE_SLOT, QUEUE_SLOT, 0xffffff, 0.001).setOrigin(0, 0).setDepth(4).setInteractive({ useHandCursor: true }).on('pointerdown', () => this.gs.requestCancelTraining(i)).setVisible(false));
    }
    for (let i = 0; i < VILLAGER.maxQueue; i++) this.queueIcons.push(this.add.image(0, 0, 'queue-villager').setDepth(3).setVisible(false));

    const gs = this.gs;

    // Town hall selected: it trains villagers and spearmen; the archery range trains archers; the armory trains swordsmen.
    this.addTrainButton('train', 'Villager', 'villager', VILLAGER.cost, () => gs.requestTrain());
    this.addTrainButton('train', 'Spearman', 'spearman', SPEARMAN.cost, () => gs.requestTrainSpearman());
    this.addTrainButton('range', 'Archer', 'archer', ARCHER.cost, () => gs.requestTrainArcher());
    this.addTrainButton('armory', 'Swordsman', 'swordsman', SWORDSMAN.cost, () => gs.requestTrainSwordsman());

    // Any training building: where its new units go (a spot, or a resource to work); a right-click does the same.
    this.addButton('rally', () => 'Set rally point', () => true, () => gs.toggleRally(), undefined, () => gs.rallying);
    this.addButton('rally', () => 'Clear rally', () => !!gs.trainerSelected()?.rally, () => gs.clearRally());

    // Soldier selected: guard (hold the post, drive off close enemies) or attack (pursue the target until it is dead).
    this.addButton('mode', () => 'Guard', () => true, () => gs.requestSetMode('guard'), undefined, () => gs.selectedMode() === 'guard');
    this.addButton('mode', () => 'Attack', () => true, () => gs.requestSetMode('attack'), undefined, () => gs.selectedMode() === 'attack');

    // Villager selected: only villagers can build.
    this.makeBuildIcons();
    this.addBuildButton('townhall', 'Town hall', () => gs.world.teamBuildings(gs.humanTeam, 'townhall').length > 0); // only while you have none
    this.addBuildButton('house', 'House');
    this.addBuildButton('archery', 'Archery range');
    this.addBuildButton('armory', 'Armory');
    this.addBuildButton('farm', 'Farm');
    this.addBuildButton('wall', 'Wall');
    this.addBuildButton('gate', 'Gate');
    this.addBuildButton('tower', 'Watch tower');
    // Pull buildings down (the button stays lit while demolish mode is on); two thirds of the cost comes back.
    this.addRichButton('build', 'Demolish', 'bicon-demolish', {}, () => true, () => gs.toggleDemolish(), 'hammer-icon', () => gs.demolishing, '⅔ back');

    // While placing, a tick and a cross float over the building site.
    this.confirmBtn = this.makeButton('hidden', () => '✓', () => gs.placementProblem() === null, () => gs.confirmPlacement());
    this.cancelBtn = this.makeButton('hidden', () => '✕', () => true, () => gs.cancelPlacement());
    this.rotateBtn = this.makeButton('hidden', () => '⟳', () => true, () => gs.rotatePlacement());
    for (const b of [this.confirmBtn, this.cancelBtn, this.rotateBtn]) {
      this.buttons.pop();
      b.text.setFontSize(22).setDepth(12);
      b.bg.setDepth(11);
    }

    this.helpBtn = this.makeButton('hidden', () => '?', () => true, () => this.toggleHelp());
    this.buttons.pop(); // not part of the flowing panel

    this.helpBg = this.add.rectangle(0, 0, 10, 10, 0x000000, 0.82).setOrigin(0.5, 0.5).setDepth(20);
    this.helpText = this.text(HELP_TEXT, 14).setDepth(21).setOrigin(0.5, 0.5);

    this.toast = this.text('', 16).setOrigin(0.5, 0).setDepth(30).setAlpha(0).setBackgroundColor('rgba(0,0,0,0.7)').setPadding(12, 7, 12, 7);

    this.minimap = new Minimap(this, this.gs);

    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.id === this.minimapPointer) this.minimapPointer = null;
    });
    this.scale.on('resize', () => this.layout(true));
    this.layout(true);
    this.time.delayedCall(14000, () => this.setHelp(false));
  }

  override update(time: number): void {
    this.updatePlacementButtons();
    if (time - this.lastRefresh < 90) return;
    this.lastRefresh = time;

    const gs = this.gs;
    const w = gs.world;
    const t = w.getTeam(gs.humanTeam);
    const used = w.populationUsed(gs.humanTeam);
    const cap = w.populationCap(gs.humanTeam);
    const queued = w.populationQueued(gs.humanTeam);

    const values = [
      `${t.resources.wood}`,
      `${t.resources.gold}`,
      `${t.resources.stone}`,
      `${t.resources.food}`,
      `${used - queued}${queued ? `+${queued}` : ''}/${cap}`,
      `${gs.world.teamVillagers(gs.humanTeam).filter((v) => v.state === 'idle').length}`,
    ];
    this.topItems.forEach((item, i) => item.text.setText(values[i]));
    this.topItems[4].text.setColor(used >= cap ? '#ff8a80' : '#ffffff');
    this.topItems[5].text.setColor(values[5] !== '0' ? '#ffd23a' : '#ffffff'); // amber while someone is waiting for orders

    // Which button groups are shown depends on what's going on; relayout if that changed.
    const key = this.visibilityKey();
    if (key !== this.lastLayoutKey) this.layout(false);

    for (const b of this.buttons) {
      if (!b.visible) continue;
      b.text.setText(b.label());
      b.sub?.setText(b.subLabel!());
      b.bg.setFillStyle(b.active?.() ? 0x3f8a55 : b.enabled() ? 0x2f4258 : 0x2a2d31, 1);
      b.text.setAlpha(b.enabled() ? 1 : 0.5);
      b.sub?.setAlpha(b.enabled() ? 1 : 0.5);
      if (b.rich) for (const o of [b.rich.icon, b.rich.hammer, ...b.rich.costs.flatMap((c) => (c.img ? [c.img, c.txt] : [c.txt]))]) o.setAlpha(b.enabled() ? 1 : 0.5);
    }
    this.drawQueue();
    this.minimap.redraw();
  }

  /** The tick and cross float above the building site and follow it as it is moved or the view pans. */
  private updatePlacementButtons(): void {
    const at = this.gs?.world ? this.gs.placementScreenAnchor() : null;
    const size = this.mobile ? 46 : 38;
    const gate = this.gs?.placement?.type === 'gate';
    for (const [b, dx] of [[this.confirmBtn, -size * 0.58], [this.cancelBtn, size * 0.58], [this.rotateBtn, size * 1.74]] as const) {
      b.visible = at !== null && (b !== this.rotateBtn || gate);
      b.bg.setVisible(b.visible);
      b.text.setVisible(b.visible);
      if (!at) continue;
      this.placeButton(b, at.x + dx - size / 2, at.y - size - 4, size, size);
      const ok = b.enabled();
      b.bg.setFillStyle(b === this.cancelBtn ? 0x7a2e2e : b === this.rotateBtn ? 0x2f4258 : ok ? 0x2f7d3a : 0x4a4f55, 1);
      b.text.setAlpha(ok ? 1 : 0.6);
    }
  }

  // ───────────────────────────── public API ─────────────────────────────

  /** True if a screen position belongs to the HUD, so the game world should ignore the click/touch. */
  isOver(x: number, y: number): boolean {
    if (!this.gs?.world || !this.minimap) return false;
    if (y <= this.topH) return true;
    if (this.panelRect.contains(x, y)) return true;
    if (this.minimap.contains(x, y)) return true;
    if (this.hit(this.helpBtn, x, y) || this.hit(this.confirmBtn, x, y) || this.hit(this.cancelBtn, x, y) || this.hit(this.rotateBtn, x, y)) return true;
    if (this.helpVisible && this.helpBg.getBounds().contains(x, y)) return true;
    return false;
  }

  showMessage(message: string): void {
    this.tweens.killTweensOf(this.toast);
    this.toast.setText(message).setAlpha(1);
    this.tweens.add({ targets: this.toast, alpha: 0, delay: 1800, duration: 500 });
  }

  toggleHelp(): void {
    this.setHelp(!this.helpVisible);
  }

  // ───────────────────────────── building the HUD ─────────────────────────────

  private text(s: string, size: number): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, s, { fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, color: '#ffffff', align: 'left' })
      .setResolution(Math.max(1, window.devicePixelRatio || 1));
  }

  private makeTopItem(texture: string) {
    return { icon: this.add.image(0, 0, texture).setOrigin(0, 0.5), text: this.text('', 16).setOrigin(0, 0.5) };
  }

  private makeButton(group: Group, label: () => string, enabled: () => boolean, onClick: () => void, subLabel?: () => string, active?: () => boolean): Button {
    const bg = this.add.rectangle(0, 0, 10, 10, 0x2f4258).setOrigin(0, 0).setStrokeStyle(1, 0x7f9bb8, 0.9);
    const text = this.text('', 13).setOrigin(0.5, 0.5).setAlign('center');
    // The cost sits under the name in a smaller, lighter font.
    const sub = subLabel ? this.text('', 10).setOrigin(0.5, 0.5).setAlign('center').setColor('#a9bccf') : undefined;
    const b: Button = { group, bg, text, sub, subLabel, label, enabled, active, onClick, visible: true, x: 0, y: 0, w: 0, h: 0 };
    this.buttons.push(b);
    return b;
  }

  /** Textures for the build buttons: each building (in your team colour, cropped) and the hammer. */
  private makeBuildIcons(): void {
    const color = TEAM_COLORS[this.gs.humanTeam % TEAM_COLORS.length];
    for (const type of ['townhall', 'house', 'farm', 'archery', 'armory', 'wall', 'gate', 'tower'] as const) {
      if (!this.textures.exists(`bicon-${type}`)) this.textures.addCanvas(`bicon-${type}`, buildingIcon(type, color, BUILD_ICON_W, BUILD_ICON_H));
    }
    if (!this.textures.exists('bicon-demolish')) this.textures.addCanvas('bicon-demolish', demolishIcon(BUILD_ICON_W, BUILD_ICON_H));
    if (!this.textures.exists('hammer-icon')) this.textures.addCanvas('hammer-icon', hammerIcon());
    if (!this.textures.exists('hourglass-icon')) this.textures.addCanvas('hourglass-icon', hourglassIcon());
  }

  /** A button with a picture on top, its name under it (smaller) and the cost as resource icons; a hammer (build) or an hourglass (train) sits in the top-left corner. */
  private addRichButton(group: Group, name: string, texture: string, cost: Cost, enabled: () => boolean, onClick: () => void, corner: 'hammer-icon' | 'hourglass-icon', active?: () => boolean, note?: string, hide?: () => boolean): void {
    const b = this.makeButton(group, () => name, enabled, onClick, undefined, active);
    b.hide = hide;
    b.text.setFontSize(10).setColor('#d5dfea');
    b.rich = {
      icon: this.add.image(0, 0, texture).setOrigin(0.5, 1),
      hammer: this.add.image(0, 0, corner).setOrigin(0, 0).setDisplaySize(16, 16).setDepth(1),
      hasHammer: true,
      costs: note ? [{ txt: this.text(note, 10).setOrigin(0, 0.5).setColor('#c9d6e4') }] : Object.entries(cost).map(([k, v]) => ({ img: this.add.image(0, 0, `hud-${k}`).setOrigin(0, 0.5).setDisplaySize(14, 14), txt: this.text(String(v), 10).setOrigin(0, 0.5).setColor('#c9d6e4') })),
    };
    if (texture.startsWith('queue-')) b.rich.icon.setDisplaySize(BUILD_ICON_H, BUILD_ICON_H); // a unit's picture is square
  }

  private addBuildButton(type: 'townhall' | 'house' | 'farm' | 'archery' | 'armory' | 'wall' | 'gate' | 'tower', name: string, hide?: () => boolean): void {
    const gs = this.gs;
    const cost = BUILDINGS[type].cost;
    this.addRichButton('build', name, `bicon-${type}`, cost, () => gs.world.getTeam(gs.humanTeam).resources.canAfford(cost), () => gs.beginPlacement(type), 'hammer-icon', undefined, undefined, hide);
  }

  private addTrainButton(group: Group, name: string, role: 'villager' | 'spearman' | 'archer' | 'swordsman', cost: Cost, onClick: () => void): void {
    const gs = this.gs;
    this.addRichButton(group, name, `queue-${role}`, cost, () => gs.world.getTeam(gs.humanTeam).resources.canAfford(cost), onClick, 'hourglass-icon');
  }

  private addButton(group: Group, label: () => string, enabled: () => boolean, onClick: () => void, subLabel?: () => string, active?: () => boolean): void {
    this.makeButton(group, label, enabled, onClick, subLabel, active);
  }

  // ───────────────────────────── layout ─────────────────────────────

  /** The selected building if it trains people: the town hall, or a finished archery range. */
  private selectedHall() {
    const gs = this.gs;
    const b = gs.selectedBuilding !== null ? gs.world.buildings.get(gs.selectedBuilding) : undefined;
    return b && (b.type === 'townhall' || ((b.type === 'archery' || b.type === 'armory') && isComplete(b))) ? b : undefined;
  }

  /** The training queue of the selected town hall: one slot per place in the queue, the first shows its progress. */
  private drawQueue(): void {
    const g = this.queueGfx;
    g.clear();
    const hall = this.selectedHall();
    for (const i of this.queueIcons) i.setVisible(false);
    for (const z of this.queueZones) z.setVisible(false);
    if (!hall || !this.queueAt) return;
    const { x, y } = this.queueAt;
    for (let i = 0; i < VILLAGER.maxQueue; i++) {
      const sx = x + i * (QUEUE_SLOT + 4);
      const item = hall.trainQueue[i];
      g.fillStyle(item ? 0x2f4258 : 0x1f2328, 1).fillRect(sx, y, QUEUE_SLOT, QUEUE_SLOT);
      g.lineStyle(1, item ? 0x7f9bb8 : 0x444b53, 0.9).strokeRect(sx + 0.5, y + 0.5, QUEUE_SLOT - 1, QUEUE_SLOT - 1);
      if (!item) continue;
      this.queueZones[i].setPosition(sx, y).setVisible(true);
      g.lineStyle(1.5, 0xe8e2c8, 0.9).lineBetween(sx + QUEUE_SLOT - 9, y + 3, sx + QUEUE_SLOT - 3, y + 9).lineBetween(sx + QUEUE_SLOT - 9, y + 9, sx + QUEUE_SLOT - 3, y + 3); // a small cross: click to cancel
      this.queueIcons[i].setTexture(`queue-${item.unit}`).setPosition(sx + QUEUE_SLOT / 2, y + QUEUE_SLOT / 2).setScale((QUEUE_SLOT - 2) / 40).setVisible(true);
      if (i === 0) {
        const total = unitTrainTime(item.unit);
        const f = Phaser.Math.Clamp(1 - item.remaining / total, 0, 1);
        g.fillStyle(0x000000, 0.7).fillRect(sx + 2, y + QUEUE_SLOT - 7, QUEUE_SLOT - 4, 5);
        g.fillStyle(0x6bdc6b).fillRect(sx + 3, y + QUEUE_SLOT - 6, (QUEUE_SLOT - 6) * f, 3);
      }
    }
  }

  private visibilityKey(): string {
    const gs = this.gs;
    const hall = this.selectedHall();
    return `${gs.placement ? 'P' : `${gs.selectedWorkers().length > 0 ? 'V' : ''}${gs.selectedSoldiers().length > 0 ? 'S' : ''}` || (hall ? hall.type : 'N')}|${this.helpVisible}`;
  }

  private shownGroups(): Group[] {
    const gs = this.gs;
    if (gs.placement) return [];
    if (gs.selectedVillagers.size > 0) return [...(gs.selectedWorkers().length > 0 ? (['build'] as Group[]) : []), ...(gs.selectedSoldiers().length > 0 ? (['mode'] as Group[]) : [])];
    const place = this.selectedHall();
    return place ? [place.type === 'townhall' ? 'train' : place.type === 'archery' ? 'range' : 'armory', 'rally'] : [];
  }

  /** @param resize true when the screen size changed (re-bakes the minimap); false for panel-only updates. */
  private layout(resize: boolean): void {
    if (!this.gs?.world) return;
    const W = this.scale.width;
    const H = this.scale.height;
    const pad = 6;
    const gap = 5;
    this.lastLayoutKey = this.visibilityKey();

    // top bar
    this.topH = this.mobile ? 44 : 36;
    this.topBg.setSize(W, this.topH);
    const slot = W / this.topItems.length;
    const fs = W < 520 ? 13 : 16;
    this.topItems.forEach((item, i) => {
      item.icon.setPosition(i * slot + 6, this.topH / 2);
      item.text.setStyle({ fontSize: `${fs}px` }).setPosition(i * slot + 34, this.topH / 2);
    });

    // minimap (bottom-right)
    const mmSize = Math.round(Phaser.Math.Clamp(Math.min(W, H) * 0.3, 100, 200));
    const mmH = Math.round((mmSize * this.gs.world.map.height) / this.gs.world.map.width);
    if (resize) this.minimap.layout(W - mmSize - 8, H - mmH - 8, mmSize);

    // action panel (bottom-left), buttons flow and wrap
    const availW = Math.max(120, W - mmSize - 8 - pad * 3);
    const bh = this.mobile ? 50 : 42;
    const minW = this.mobile ? 74 : 84;
    const cols = Math.max(1, Math.floor((availW + gap) / (minW + gap)));
    const bw = Math.min(120, Math.floor((availW + gap) / cols) - gap);

    const groups = this.shownGroups();
    for (const b of this.buttons) b.visible = groups.includes(b.group) && !b.hide?.();
    const visible = this.buttons.filter((b) => b.visible);
    const rows = Math.ceil(visible.length / cols);
    const heightOf = (b: Button) => (b.rich ? (this.mobile ? 86 : 80) : bh);
    const rowH: number[] = [];
    visible.forEach((b, i) => { const r = Math.floor(i / cols); rowH[r] = Math.max(rowH[r] ?? 0, heightOf(b)); });
    const rowY = (r: number) => rowH.slice(0, r).reduce((a, h) => a + h + gap, 0);

    const showQueue = (groups.includes('train') || groups.includes('range') || groups.includes('armory')) && this.selectedHall() !== undefined;
    const qh = showQueue ? QUEUE_SLOT + gap : 0;
    const panelH = rows > 0 ? pad + qh + rowY(rows) + pad - gap : 0;
    const px = 0;
    const py = H - panelH;
    this.panelBg.setVisible(rows > 0).setPosition(px, py).setSize(availW + pad * 2, Math.max(1, panelH));
    this.panelRect.setTo(px, py, availW + pad * 2, panelH);

    visible.forEach((b, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      this.placeButton(b, px + pad + col * (bw + gap), py + pad + qh + rowY(row), bw, heightOf(b));
    });
    this.queueAt = showQueue ? { x: px + pad, y: py + pad } : null;
    for (const b of this.buttons) {
      b.bg.setVisible(b.visible);
      b.text.setVisible(b.visible);
      b.sub?.setVisible(b.visible);
      if (b.rich) {
        b.rich.icon.setVisible(b.visible);
        b.rich.hammer.setVisible(b.visible && b.rich.hasHammer);
        for (const c of b.rich.costs) { c.img?.setVisible(b.visible); c.txt.setVisible(b.visible); }
      }
    }

    // help button + overlay + toast
    const hs = this.mobile ? 44 : 34;
    this.helpBtn.bg.setVisible(true);
    this.helpBtn.text.setVisible(true);
    this.placeButton(this.helpBtn, W - hs - 6, this.topH + 6, hs, hs);
    this.helpBtn.text.setText('?');
    this.helpBg.setPosition(W / 2, H / 2 - 20);
    this.helpText.setPosition(W / 2, H / 2 - 20).setStyle({ fontSize: W < 700 ? '11px' : '14px' });
    this.helpText.setWordWrapWidth(Math.max(200, W - 40));
    this.helpBg.setSize(Math.min(W - 16, this.helpText.width + 36), this.helpText.height + 28);
    this.setHelp(this.helpVisible);
    this.toast.setPosition(W / 2, this.topH + 10);
  }

  private placeButton(b: Button, x: number, y: number, w: number, h: number): void {
    b.x = x;
    b.y = y;
    b.w = w;
    b.h = h;
    b.bg.setPosition(x, y).setSize(w, h);
    if (b.rich) {
      // picture on top, the name under it, then the cost; the hammer sits in the top-left corner
      b.rich.icon.setPosition(x + w / 2, y + 4 + BUILD_ICON_H);
      b.rich.hammer.setPosition(x + w / 2 - b.rich.icon.displayWidth / 2 - 2, y + 2); // over the thumbnail's top-left corner
      b.text.setPosition(x + w / 2, y + h - 24).setWordWrapWidth(w - 4);
      const widths = b.rich.costs.map((c) => (c.img ? 14 + 2 : 0) + c.txt.width);
      let cx = x + w / 2 - (widths.reduce((a, v) => a + v, 0) + 6 * (widths.length - 1)) / 2;
      b.rich.costs.forEach((c, i) => {
        c.img?.setPosition(cx, y + h - 10);
        c.txt.setPosition(cx + (c.img ? 16 : 0), y + h - 10);
        cx += widths[i] + 6;
      });
      return;
    }
    b.text.setPosition(x + w / 2, y + h / 2 - (b.sub ? 8 : 0)).setWordWrapWidth(w - 4);
    b.sub?.setPosition(x + w / 2, y + h / 2 + 9).setWordWrapWidth(w - 4);
  }

  private setHelp(visible: boolean): void {
    this.helpVisible = visible;
    this.helpBg?.setVisible(visible);
    this.helpText?.setVisible(visible);
  }

  // ───────────────────────────── input ─────────────────────────────

  private hit(b: Button, x: number, y: number): boolean {
    return b.visible && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }

  private onPointerDown(p: Phaser.Input.Pointer): void {
    if (!p.wasTouch && p.button !== 0) return; // HUD reacts to left-click / touch only
    if (this.helpVisible && this.helpBg.getBounds().contains(p.x, p.y)) return this.setHelp(false);
    if (this.hit(this.helpBtn, p.x, p.y)) return this.toggleHelp();
    if (p.y < this.topH && Math.floor(p.x / (this.scale.width / this.topItems.length)) === this.topItems.length - 1) {
      return this.gs.centerOnNextIdle(); // the idle counter is the last slot of the top bar
    }
    if (this.minimap.contains(p.x, p.y)) {
      this.minimapPointer = p.id;
      return this.minimap.navigate(p.x, p.y);
    }
    if (this.hit(this.confirmBtn, p.x, p.y)) return this.gs.confirmPlacement();
    if (this.hit(this.cancelBtn, p.x, p.y)) return this.gs.cancelPlacement();
    if (this.hit(this.rotateBtn, p.x, p.y)) return this.gs.rotatePlacement();
    const b = this.buttons.find((btn) => this.hit(btn, p.x, p.y));
    if (b) {
      b.onClick();
      this.lastLayoutKey = ''; // state may have changed (selection / placement): relayout next tick
    }
  }

  private onPointerMove(p: Phaser.Input.Pointer): void {
    if (this.minimapPointer === p.id && p.isDown) this.minimap.navigate(p.x, p.y);
  }
}
