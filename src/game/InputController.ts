import Phaser from 'phaser';
import { isComplete } from '../core/entities';
import { MAX_ZOOM, TAP_SLOP } from './config';
import type { GameScene } from './scenes/GameScene';
import type { UIScene } from './scenes/UIScene';

/**
 * Translates raw input into GameScene actions. Three schemes share the same actions:
 *
 *  Mouse     left-click select, left-drag box-select (placing walls: drag out a row; demolishing: drag over buildings), right-click command, middle-drag pan, wheel zoom
 *  Keyboard  WASD/arrows pan, Q/E zoom, Tab cycle, . next idle, V train (town hall selected), H/F build (villager selected), arrows+Enter place
 *  Touch     tap select/command, one-finger drag pan, pinch zoom, on-screen buttons (UIScene)
 */

const PAN_SPEED = 700; // screen px per second
const TAP_MAX_MS = 600;

interface Touch {
  x0: number;
  y0: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  t0: number;
  moved: boolean;
}

export class InputController {
  private readonly down = new Set<string>();
  /** Pointers that started on a UI element; the game world ignores them until released. */
  private readonly uiPointers = new Set<number>();
  private readonly touches = new Map<number, Touch>();
  private pinch: { mx: number; my: number; dist: number } | null = null;
  private pinchedThisGesture = false;

  private leftDown: { x: number; y: number } | null = null;
  private boxing = false;
  private middlePan: { x: number; y: number } | null = null;

  constructor(private readonly scene: GameScene) {}

  private get ui(): UIScene | undefined {
    return this.scene.scene.get('UI') as UIScene | undefined;
  }

  private overUI(p: Phaser.Input.Pointer): boolean {
    return this.ui?.isOver(p.x, p.y) ?? false;
  }

  attach(): void {
    const input = this.scene.input;
    input.addPointer(2); // enough for pinch plus a stray UI touch

    input.on('pointerdown', this.onDown, this);
    input.on('pointermove', this.onMove, this);
    input.on('pointerup', this.onUp, this);
    input.on('pointerupoutside', this.onUp, this);
    input.on('wheel', (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      if (this.overUI(p)) return;
      const c = this.scene.cameras.main;
      this.scene.zoomAt(p.x, p.y, c.zoom * (dy > 0 ? 0.9 : 1.1));
    });

    const kb = input.keyboard;
    if (kb) {
      kb.addCapture('TAB,SPACE,UP,DOWN,LEFT,RIGHT'); // stop the page scrolling / focus jumping
      kb.on('keydown', this.onKeyDown, this);
      kb.on('keyup', (e: KeyboardEvent) => this.down.delete(e.code));
    }
    this.scene.game.events.on('blur', () => this.down.clear()); // avoid keys getting "stuck" after alt-tab
  }

  /** Per-frame: held-key panning and touch camera gestures. */
  update(dt: number): void {
    this.updateKeyboardPan(dt);
    this.updateTouchCamera();
  }

  // ───────────────────────────── mouse + touch pointers ─────────────────────────────

  private onDown(p: Phaser.Input.Pointer): void {
    if (this.overUI(p)) {
      this.uiPointers.add(p.id);
      return;
    }
    if (p.wasTouch) {
      this.touches.set(p.id, { x0: p.x, y0: p.y, x: p.x, y: p.y, lastX: p.x, lastY: p.y, t0: performance.now(), moved: false });
      if (this.touches.size === 1) this.beginDrag(p); // one finger lays a row of walls or sweeps over buildings to demolish; two fingers are the camera
      return;
    }
    // mouse
    if (p.button === 2) {
      if (this.scene.placement) this.scene.cancelPlacement();
      else if (this.scene.rallying) this.scene.rallying = false;
      else if (this.scene.demolishing) this.scene.stopDemolish();
      else if (this.scene.trainerSelected() && this.scene.selectedVillagers.size === 0) this.scene.setRallyAt(...this.worldXY(p)); // right-click with a training building selected: its rally point
      else this.scene.commandAt(this.scene.pickAt(...this.worldXY(p)));
    } else if (p.button === 1) {
      this.middlePan = { x: p.x, y: p.y };
    } else if (p.button === 0) {
      this.leftDown = { x: p.x, y: p.y };
      this.beginDrag(p);
    }
  }

  private stopRally(): void {
    this.scene.rallying = false;
  }

  /** A press while placing walls or demolishing starts a drag (a row of walls, or a rectangle of buildings). */
  private beginDrag(p: Phaser.Input.Pointer): void {
    const s = this.scene;
    if (s.placement?.type === 'wall') {
      s.placeGhostAtWorld(...this.worldXY(p));
      s.startWallDrag();
    } else if (s.demolishing) s.startDemolishDrag(...this.worldXY(p));
  }

  /** The finger or button moved during a drag. */
  private dragTo(p: Phaser.Input.Pointer): void {
    const s = this.scene;
    if (s.wallDragging) s.placeGhostAtWorld(...this.worldXY(p));
    else if (s.demolishDrag) s.moveDemolishDrag(...this.worldXY(p));
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (this.uiPointers.has(p.id)) return;
    if (p.wasTouch) {
      const t = this.touches.get(p.id);
      if (t) {
        t.x = p.x;
        t.y = p.y;
        if (Math.hypot(t.x - t.x0, t.y - t.y0) > TAP_SLOP) t.moved = true;
        if (this.touches.size === 1) this.dragTo(p);
      }
      return;
    }
    // mouse
    this.scene.lastMouse = { x: p.x, y: p.y };
    if (this.scene.placement && !this.overUI(p)) this.scene.placeGhostAtWorld(...this.worldXY(p));
    if (this.scene.demolishDrag && p.isDown) this.dragTo(p);

    if (this.middlePan) {
      this.scene.panByScreen(p.x - this.middlePan.x, p.y - this.middlePan.y);
      this.middlePan = { x: p.x, y: p.y };
    }
    if (this.leftDown && p.isDown && !this.scene.placement && !this.scene.demolishing) {
      if (this.boxing || Math.hypot(p.x - this.leftDown.x, p.y - this.leftDown.y) > TAP_SLOP) {
        this.boxing = true;
        const a = this.scene.toWorld(this.leftDown.x, this.leftDown.y);
        const b = this.scene.toWorld(p.x, p.y);
        this.scene.boxRect = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
      }
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (this.uiPointers.delete(p.id)) return;

    if (p.wasTouch) {
      const t = this.touches.get(p.id);
      this.touches.delete(p.id);
      if (!t) return;
      const quick = performance.now() - t.t0 < TAP_MAX_MS;
      const s = this.scene;
      if (this.pinchedThisGesture) s.cancelDrags();
      else if (s.wallDragging) {
        if (t.moved) s.endWallDrag(); // a drag lays the row
        else {
          s.cancelDrags();
          if (quick) this.onTap(p.x, p.y); // a tap moves the ghost
        }
      } else if (s.demolishDrag) s.endDemolishDrag(); // a tap or a sweep
      else if (!t.moved && quick) this.onTap(p.x, p.y);
      if (this.touches.size === 0) {
        this.pinchedThisGesture = false;
        this.pinch = null;
      }
      return;
    }

    if (p.button === 1) {
      this.middlePan = null;
    } else if (p.button === 0 && this.leftDown) {
      if (this.scene.wallDragging) {
        this.scene.endWallDrag();
      } else if (this.scene.demolishDrag) {
        this.scene.endDemolishDrag();
      } else if (this.boxing && this.scene.boxRect) {
        const { x0, y0, x1, y1 } = this.scene.boxRect;
        this.scene.selectInRect(x0, y0, x1, y1);
      } else {
        this.onClick(p);
      }
      this.boxing = false;
      this.leftDown = null;
      this.scene.boxRect = null;
    }
  }

  private lastSelect: { id: number; t: number } | null = null;

  /** Select one of ours; selecting the same one again within 0.4 s selects every unit of its kind on screen. Returns true if it did. */
  private selectOwn(id: number, additive = false): void {
    const now = performance.now();
    if (this.lastSelect && this.lastSelect.id === id && now - this.lastSelect.t < 400) {
      this.lastSelect = null;
      this.scene.selectSimilarOnScreen(id);
      return;
    }
    this.lastSelect = { id, t: now };
    this.scene.selectVillagers([id], additive);
  }

  /** Mouse left click (no drag). */
  private onClick(p: Phaser.Input.Pointer): void {
    const scene = this.scene;
    if (scene.demolishing) return;
    if (scene.rallying) return scene.setRallyAt(...this.worldXY(p));
    if (scene.placement) return scene.placeGhostAtWorld(...this.worldXY(p)); // confirm with the tick over the site (or Enter)
    const pick = scene.pickAt(...this.worldXY(p));
    if (pick.kind === 'villager' && scene.isOwnVillager(pick.id)) this.selectOwn(pick.id, this.down.has('ShiftLeft') || this.down.has('ShiftRight'));
    else if (pick.kind === 'building' && scene.isOwnBuilding(pick.id)) scene.selectBuilding(pick.id);
    else if (scene.isEnemyPick(pick) && scene.selectedSoldiers().length > 0) scene.commandAt(pick); // click an enemy: attack it
    else scene.clearSelection();
  }

  /**
   * Touch tap. There is no right-click, so a tap does whichever makes sense:
   * own unit/building -> select it; otherwise, with villagers selected -> command them.
   */
  private onTap(sx: number, sy: number): void {
    const scene = this.scene;
    const w = scene.toWorld(sx, sy);

    if (scene.rallying) return scene.setRallyAt(w.x, w.y);
    if (scene.placement) {
      scene.placeGhostAtWorld(w.x, w.y); // tap to move it; confirm with the tick over the site
      return;
    }

    const pick = scene.pickAt(w.x, w.y, true);
    if (pick.kind === 'villager' && scene.isOwnVillager(pick.id)) return this.selectOwn(pick.id);
    const hit = pick.kind === 'building' ? scene.world.buildings.get(pick.id) : undefined;
    // With villagers selected, a tap on our farm or unfinished site is an order (work / keep building), not a selection.
    if (pick.kind === 'building' && scene.isOwnBuilding(pick.id) && !(scene.selectedVillagers.size > 0 && (hit?.farm || (hit && !isComplete(hit))))) {
      return scene.selectBuilding(pick.id);
    }
    if (!scene.commandAt(pick) && scene.selectedVillagers.size === 0) scene.clearSelection();
  }

  private worldXY(p: Phaser.Input.Pointer): [number, number] {
    const w = this.scene.toWorld(p.x, p.y);
    return [w.x, w.y];
  }

  // ───────────────────────────── touch camera: pan + pinch ─────────────────────────────

  private updateTouchCamera(): void {
    const active = [...this.touches.values()];
    if (active.length >= 2) {
      const [a, b] = active;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      if (this.pinch) {
        const cam = this.scene.cameras.main;
        this.scene.zoomAt(mx, my, Phaser.Math.Clamp(cam.zoom * (dist / this.pinch.dist), 0.1, MAX_ZOOM));
        this.scene.panByScreen(mx - this.pinch.mx, my - this.pinch.my);
      }
      this.pinch = { mx, my, dist };
      this.pinchedThisGesture = true;
      this.scene.cancelDrags();
      for (const t of active) t.moved = true;
      return;
    }
    this.pinch = null;
    if (active.length === 1) {
      const t = active[0];
      if (t.moved && !this.scene.wallDragging && !this.scene.demolishDrag) this.scene.panByScreen(t.x - t.lastX, t.y - t.lastY);
      t.lastX = t.x;
      t.lastY = t.y;
    }
  }

  // ───────────────────────────── keyboard ─────────────────────────────

  private updateKeyboardPan(dt: number): void {
    const placing = this.scene.placement !== null;
    const k = (...codes: string[]) => codes.some((c) => this.down.has(c));
    let dx = 0;
    let dy = 0;
    if (k('KeyA') || (!placing && k('ArrowLeft'))) dx -= 1;
    if (k('KeyD') || (!placing && k('ArrowRight'))) dx += 1;
    if (k('KeyW') || (!placing && k('ArrowUp'))) dy -= 1;
    if (k('KeyS') || (!placing && k('ArrowDown'))) dy += 1;
    if (dx || dy) {
      const len = Math.hypot(dx, dy);
      this.scene.panByScreen((-dx / len) * PAN_SPEED * dt, (-dy / len) * PAN_SPEED * dt);
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    this.down.add(e.code);
    const s = this.scene;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

    // Arrow keys move the placement ghost one tile at a time (and repeat while held).
    if (s.placement && e.code in arrows) {
      s.nudgePlacement(...arrows[e.code]);
      return;
    }
    if (e.repeat) return;

    const cam = s.cameras.main;
    const cx = cam.width / 2;
    const cy = cam.height / 2;
    switch (e.code) {
      case 'KeyV':
        return s.requestTrain();
      case 'KeyP':
        return s.requestTrainSpearman();
      case 'KeyB':
        return s.requestTrainArcher();
      case 'KeyR':
        return s.beginPlacement('archery');
      case 'KeyY':
        return s.requestTrainSwordsman();
      case 'KeyM':
        return s.beginPlacement('armory');
      case 'KeyZ':
        return s.beginPlacement('wall');
      case 'KeyN':
        return s.placement?.type === 'gate' ? s.rotatePlacement() : s.beginPlacement('gate'); // N again turns the gate
      case 'KeyK':
        return s.beginPlacement('tower');
      case 'KeyX':
      case 'Delete':
        return s.toggleDemolish();
      case 'KeyG':
        return s.requestSetMode('guard');
      case 'KeyT':
        return s.requestSetMode('attack');
      case 'KeyH':
        return s.beginPlacement('house');
      case 'Backslash':
        return s.cycleSpeed(); // watch the computer player: 1x, 2x, 4x, 8x
      case 'KeyF':
        return s.beginPlacement('farm');
      case 'Period':
        return s.centerOnNextIdle();
      case 'Tab':
        return s.cycleVillager(e.shiftKey ? -1 : 1);
      case 'Enter':
        return s.placement ? s.confirmPlacement() : undefined;
      case 'Space':
        return s.placement ? s.confirmPlacement() : s.centerOnSelectionOrHall();
      case 'Escape':
        return s.placement ? s.cancelPlacement() : s.rallying ? this.stopRally() : s.demolishing ? s.stopDemolish() : s.clearSelection();
      case 'KeyE':
      case 'Equal':
      case 'NumpadAdd':
        return s.zoomAt(cx, cy, cam.zoom * 1.2);
      case 'KeyQ':
      case 'Minus':
      case 'NumpadSubtract':
        return s.zoomAt(cx, cy, cam.zoom / 1.2);
      case 'Slash':
        return this.ui?.toggleHelp();
    }
  }
}
