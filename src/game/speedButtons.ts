/** TEMPORARY speed buttons for watching the computer player. */
export function addSpeedButtons(set: (n: number) => void): void {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:6px;top:88px;display:flex;gap:4px;z-index:20';
  const btns: HTMLButtonElement[] = [];
  for (const n of [1, 2, 4, 8, 16]) {
    const b = document.createElement('button');
    b.textContent = `${n}x`;
    b.style.cssText = 'padding:6px 8px;font:bold 13px sans-serif;border:1px solid #fff8;border-radius:4px;background:#222c;color:#fff;cursor:pointer;touch-action:manipulation';
    b.onclick = (e) => {
      e.stopPropagation();
      set(n);
      btns.forEach((x) => (x.style.background = x === b ? '#c59a2ecc' : '#222c'));
    };
    b.onpointerdown = (e) => e.stopPropagation();
    btns.push(b);
    bar.appendChild(b);
  }
  btns[0].style.background = '#c59a2ecc';
  document.body.appendChild(bar);
  // sit just under the toolbar, which takes two rows on a narrow screen
  const place = (): void => {
    const above = document.getElementById('toolbar')?.getBoundingClientRect().bottom;
    if (above) bar.style.top = `${Math.round(above) + 6}px`;
  };
  place();
  setInterval(place, 500);
}
