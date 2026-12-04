import type { World } from '../core/World';

/** TEMPORARY debug box just above the bottom bar: the computer team's stock, population and what it is deciding. */
export function addDebugBox(read: () => { stock: string; lines: string[] }): void {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:0;right:175px;bottom:0;padding:6px 10px;background:#111d;color:#eee;font:12px/1.4 monospace;z-index:20;pointer-events:none;white-space:pre-wrap';
  document.body.appendChild(box);
  const tick = (): void => {
    // stay clear of the build and training buttons, whose bar changes height with the selection
    // (the bar itself: #hud-bottom also holds the minimap, which the box sits beside)
    const bar = document.getElementById('hud-bar')?.getBoundingClientRect();
    box.style.bottom = `${bar && bar.height > 0 ? Math.round(window.innerHeight - bar.top) : 0}px`;
    try {
      const { stock, lines } = read();
      box.textContent = `RED  ${stock}\n${lines.join('\n')}`;
    } catch (e) {
      box.textContent = String(e);
    }
  };
  tick();
  setInterval(tick, 250);
}

/** One line of stock and population for a team. */
export function stockLine(w: World, teamId: number): string {
  const r = w.getTeam(teamId).resources;
  return `wood ${Math.floor(r.wood)}  food ${Math.floor(r.food)}  stone ${Math.floor(r.stone)}  gold ${Math.floor(r.gold)}  |  population ${w.populationUsed(teamId)}/${w.populationCap(teamId)}`;
}
