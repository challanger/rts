/** TEMPORARY speed buttons for watching the computer player. */
export function addSpeedButtons(set: (n: number) => void): void {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;top:48px;left:50%;transform:translateX(-50%);display:flex;gap:4px;z-index:20';
  const btns: HTMLButtonElement[] = [];
  for (const n of [1, 2, 4, 8, 16]) {
    const b = document.createElement('button');
    b.textContent = `${n}x`;
    b.style.cssText = 'padding:6px 10px;font:bold 13px sans-serif;border:1px solid #fff8;border-radius:4px;background:#222c;color:#fff;cursor:pointer;touch-action:manipulation';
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
}
