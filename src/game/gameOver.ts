import type { TeamId } from '../core/types';
import type { World } from '../core/World';
import { reloadInto } from './menus';
import { teamName } from './players';

/**
 * Shows "Victory!" when every other team is defeated, or "Defeated" when the human team is, with a "Play again" button.
 * "Play again" starts a fresh game on the same map and "Main menu" goes back to the title screen (both reload the page).
 */
export function addGameOverBanner(world: World, humanTeam: TeamId, mapId: string, players = 2): void {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:0;overflow:auto;text-align:center;z-index:30;pointer-events:none;display:none;background:rgba(0,0,0,.55);font-family:system-ui,sans-serif;color:#fff';
  const inner = document.createElement('div');
  inner.style.cssText = 'margin:auto;padding:24px 12px;max-width:760px;width:100%';
  const text = document.createElement('div');
  text.style.cssText = 'font:bold 52px sans-serif;text-shadow:0 3px 8px #000';
  const sub = document.createElement('div');
  sub.style.cssText = 'font-size:16px;color:#e8d8d8;margin-top:4px;min-height:20px';
  const stats = document.createElement('div');
  stats.style.cssText = 'margin:18px auto 0;pointer-events:auto';
  const button = document.createElement('button');
  button.textContent = 'Play again';
  button.style.cssText = 'margin-top:22px;padding:14px 34px;font:bold 24px sans-serif;color:#fff;background:#2e7d32;border:3px solid #fff;border-radius:10px;cursor:pointer;pointer-events:auto;box-shadow:0 3px 10px #000';
  button.addEventListener('click', () => reloadInto(mapId, players));
  const menu = document.createElement('button');
  menu.textContent = 'Main menu';
  menu.style.cssText = button.style.cssText;
  menu.style.background = '#4a4a4a';
  menu.style.marginLeft = '14px';
  menu.addEventListener('click', () => reloadInto(null));
  inner.append(text, sub, stats, button, menu);
  box.style.display = 'none';
  box.style.flexDirection = 'column';
  box.append(inner);
  document.body.appendChild(box);
  let filled = false;
  setInterval(() => {
    const won = world.winner() === humanTeam;
    const lost = world.isDefeated(humanTeam);
    const over = won || lost;
    box.style.display = over ? 'flex' : 'none';
    if (!over) return;
    if (lost && world.winner() === null) refreshStats(stats, statsTable(world, humanTeam, players)); // the others are still fighting: keep the table up to date
    if (filled) return;
    filled = true;
    text.textContent = won ? 'Victory!' : world.hasSurrendered(humanTeam) ? 'You surrendered' : 'Defeated';
    text.style.color = won ? '#ffe26a' : '#ff8a8a';
    sub.textContent = won ? 'Every other kingdom has fallen.' : world.hasSurrendered(humanTeam) ? 'You gave up the fight.' : 'Your kingdom has fallen.';
    stats.replaceChildren(statsTable(world, humanTeam, players));
  }, 300);
}

/** Brings the shown table up to date by changing the text of its cells in place: the table itself is never replaced, so a scroll in progress is not disturbed. */
function refreshStats(holder: HTMLElement, next: HTMLElement): void {
  const old = holder.firstElementChild as HTMLElement | null;
  const from = old?.querySelectorAll('td');
  const to = next.querySelectorAll('td');
  if (!old || !from || from.length !== to.length) { holder.replaceChildren(next); return; } // different shape (should not happen)
  to.forEach((c, i) => { if (from[i].textContent !== c.textContent) from[i].textContent = c.textContent; });
}

const fmtTime = (seconds: number): string => {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/** The end-of-game table: one column per team. */
export function statsTable(world: World, humanTeam: TeamId, players = 2): HTMLElement {
  const teams = [...world.teamIds()].sort((a, b) => (a === humanTeam ? -1 : b === humanTeam ? 1 : a - b));
  const rows: [string, (t: TeamId) => string][] = [
    ['Units produced', (t) => String(world.teamStats(t).unitsProduced)],
    ['Units killed', (t) => String(world.teamStats(t).unitsKilled)],
    ['Units lost', (t) => String(world.teamStats(t).unitsLost)],
    ['Buildings built', (t) => String(world.teamStats(t).buildingsBuilt)],
    ['Buildings lost', (t) => String(world.teamStats(t).buildingsLost)],
    ['Buildings destroyed', (t) => String(world.teamStats(t).buildingsDestroyed)],
    ['Wood gathered', (t) => String(world.getTeam(t).gathered.wood)],
    ['Gold gathered', (t) => String(world.getTeam(t).gathered.gold)],
    ['Stone gathered', (t) => String(world.getTeam(t).gathered.stone)],
    ['Food gathered', (t) => String(world.getTeam(t).gathered.food)],
    ['Map explored', (t) => `${world.exploredPercent(t)}%`],
    ['Time played', (t) => fmtTime(world.playTime(t))],
  ];
  const table = document.createElement('table');
  table.style.cssText = `margin:0 auto;border-collapse:separate;border-spacing:0;background:rgba(15,20,25,.92);font-size:${teams.length > 2 ? 14 : 16}px;min-width:320px`;
  const head = table.insertRow();
  head.style.cssText = 'background:#3c4854;font-weight:bold';
  const cell = (r: HTMLTableRowElement, text: string, align: string, bold = false, pinBg = ''): void => {
    const c = r.insertCell();
    c.textContent = text;
    // the first column stays put when the table is scrolled sideways, the header row when it is scrolled down
    if (pinBg) c.style.cssText = `position:sticky;left:0;z-index:2;background:${pinBg};box-shadow:2px 0 0 rgba(0,0,0,.35);`;
    if (r === head) c.style.cssText += `position:sticky;top:0;z-index:${pinBg ? 4 : 3};background:#3c4854;`; // the header row stays in view when scrolled down
    c.style.cssText += `white-space:${text.includes('\n') ? 'pre' : 'nowrap'};padding:${teams.length > 2 ? '5px 10px' : '8px 12px'};text-align:${align};${bold ? 'font-weight:bold' : ''}`;
  };
  cell(head, '', 'left', false, '#3c4854');
  for (const t of teams) {
    const status = world.isDefeated(t) ? (world.hasSurrendered(t) ? 'surrendered' : 'defeated') : world.winner() === t ? 'winner' : 'still playing';
    cell(head, `${teamName(t, players)}\n(${status})`, 'right');
  }
  rows.forEach(([name, value], i) => {
    const r = table.insertRow();
    if (i % 2) r.style.background = '#222c37';
    cell(r, name, 'left', false, i % 2 ? '#222c37' : '#192129');
    for (const t of teams) cell(r, value(t), 'right', true);
  });
  // scrolls both ways when it does not fit (the header row and the first column stay in view)
  const wrap = document.createElement('div');
  wrap.style.cssText = 'margin:0 auto;max-width:100%;width:fit-content;max-height:calc(100vh - 250px);min-height:120px;overflow:auto;border-radius:10px;-webkit-overflow-scrolling:touch';
  wrap.append(table);
  return wrap;
}
