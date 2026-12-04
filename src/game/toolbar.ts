import type { TeamId, EntityId } from '../core/types';
import type { World } from '../core/World';
import { ControlGroups } from './controlGroups';
import { reloadInto, showCredits } from './menus';

/**
 * A small toolbar in the top left, under the resource bar (plain DOM, so the Phaser game and the canvas preview share it):
 *  - a menu button with Resume, Surrender and Quit (each asks to be confirmed),
 *  - control groups 1-6: tap a number to bring the group back (tap it twice to centre the view on it); a number that is
 *    empty stores the units you have selected. "Set" then a number replaces a group. Keys: 1-6 recall, Ctrl/Alt + 1-6 store.
 */
export interface ToolbarOptions {
  world: World;
  humanTeam: TeamId;
  /** The units that are selected now. */
  selection: () => EntityId[];
  select: (ids: EntityId[]) => void;
  centerOn: (ids: EntityId[]) => void;
  /** Said to the player ("Group 1 set"). */
  toast: (message: string) => void;
}

const FONT = 'system-ui, "Segoe UI", sans-serif';
const BTN = `font:bold 15px ${FONT};color:#fff;background:rgba(21,25,30,.9);border:2px solid #56606b;border-radius:8px;min-width:36px;height:36px;padding:0 8px;cursor:pointer;touch-action:manipulation`;

export function addToolbar(o: ToolbarOptions): () => void {
  const groups = new ControlGroups(6);
  const alive = (id: EntityId): boolean => o.world.villagers.has(id);

  const bar = document.createElement('div');
  bar.id = 'toolbar';
  bar.style.cssText = 'position:fixed;left:6px;top:46px;z-index:25;display:flex;gap:5px;align-items:flex-start;user-select:none;-webkit-user-select:none';
  document.body.appendChild(bar);
  // keep clicks on the toolbar from reaching the game underneath
  for (const type of ['pointerdown', 'pointerup', 'click', 'contextmenu']) bar.addEventListener(type, (e) => e.stopPropagation());

  const mk = (label: string, title: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title;
    b.style.cssText = BTN;
    return b;
  };

  // ── menu ──
  const menuBtn = mk('☰', 'Menu');
  const panel = document.createElement('div');
  panel.style.cssText = `display:none;position:absolute;left:0;top:42px;min-width:230px;background:rgba(21,25,30,.97);border:2px solid #56606b;border-radius:10px;padding:8px;font-family:${FONT};color:#fff;box-shadow:0 6px 20px #000`;
  const menuWrap = document.createElement('div');
  menuWrap.style.cssText = 'position:relative';
  menuWrap.append(menuBtn, panel);

  const item = (label: string, onClick: () => void, color = '#2d3640'): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = `display:block;width:100%;margin:4px 0;padding:10px 12px;font:bold 15px ${FONT};color:#fff;background:${color};border:1px solid #56606b;border-radius:7px;cursor:pointer;text-align:left`;
    b.addEventListener('click', onClick);
    return b;
  };
  const closeMenu = (): void => { panel.style.display = 'none'; };
  const showMenu = (): void => {
    panel.replaceChildren(item('Resume', closeMenu), item('Surrender', () => confirm('Surrender this game? You will be defeated.', 'Yes, surrender', () => { closeMenu(); o.world.surrender(o.humanTeam); }), '#6b3a2c'), item('Quit to main menu', () => confirm('Leave this game and return to the main menu? The game is lost.', 'Yes, quit', () => reloadInto(null)), '#4a3030'), item('Credits', () => { closeMenu(); showCredits(); }, '#4a4a4a'));
    panel.style.display = 'block';
  };
  const confirm = (question: string, yes: string, run: () => void): void => {
    const q = document.createElement('div');
    q.textContent = question;
    q.style.cssText = 'font-size:14px;line-height:1.35;margin:4px 2px 8px';
    panel.replaceChildren(q, item(yes, run, '#a33a2a'), item('Cancel', showMenu));
  };
  menuBtn.addEventListener('click', () => (panel.style.display === 'none' ? showMenu() : closeMenu()));

  // ── control groups ──
  let setMode = false;
  let lastRecall: { i: number; t: number } | null = null;
  const setBtn = mk('Set', 'Store the selected units in the next group you tap');
  setBtn.style.fontSize = '13px';
  const slots = Array.from({ length: groups.count }, (_, i) => mk(String(i + 1), `Group ${i + 1}`));

  const store = (i: number): void => {
    const ids = o.selection().filter(alive);
    if (ids.length === 0) return o.toast('Select some units first');
    groups.assign(i, ids);
    o.toast(`Group ${i + 1}: ${ids.length} unit${ids.length === 1 ? '' : 's'}`);
  };
  const recall = (i: number): void => {
    const ids = groups.get(i, alive);
    if (ids.length === 0) return o.toast(`Group ${i + 1} is empty`);
    o.select(ids);
    const now = performance.now();
    if (lastRecall && lastRecall.i === i && now - lastRecall.t < 450) o.centerOn(ids);
    lastRecall = { i, t: now };
  };
  slots.forEach((b, i) => b.addEventListener('click', () => {
    if (setMode) { setMode = false; store(i); } else if (groups.get(i, alive).length === 0 && o.selection().length > 0) store(i);
    else recall(i);
  }));
  setBtn.addEventListener('click', () => { setMode = !setMode; if (setMode) o.toast('Tap a group number to store the selected units'); });

  const onKey = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement | null)?.closest?.('input,textarea')) return;
    const m = /^Digit([1-9])$/.exec(e.code);
    if (!m) return;
    const i = Number(m[1]) - 1;
    if (i >= groups.count) return;
    e.preventDefault();
    if (e.ctrlKey || e.altKey || e.metaKey) store(i);
    else recall(i);
  };
  window.addEventListener('keydown', onKey);

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;max-width:calc(100vw - 60px)';
  row.append(setBtn, ...slots);
  bar.append(menuWrap, row);

  const refresh = (): void => {
    slots.forEach((b, i) => {
      const n = groups.get(i, alive).length;
      b.textContent = n > 0 ? `${i + 1}·${n}` : String(i + 1);
      b.style.background = n > 0 ? 'rgba(46,92,60,.92)' : 'rgba(21,25,30,.9)';
    });
    setBtn.style.background = setMode ? '#a37a1c' : 'rgba(21,25,30,.9)';
    const over = o.world.winner() !== null || o.world.isDefeated(o.humanTeam);
    bar.style.display = over ? 'none' : 'flex';
  };
  const timer = window.setInterval(refresh, 250);
  refresh();
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('keydown', onKey);
    bar.remove();
  };
}
