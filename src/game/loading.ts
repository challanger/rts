/**
 * A full-screen "loading" cover with a spinner, shown while a map is set up. Setting a map up keeps the page busy, so the
 * spinner only moves `transform`, which browsers can usually go on animating meanwhile.
 */
const ID = 'rts-loading';

/** Shows the cover, then calls `then` once the browser has had a chance to draw it. */
export function showLoading(label: string, then: () => void): void {
  hideLoading();
  const root = document.createElement('div');
  root.id = ID;
  root.setAttribute('role', 'status');
  root.style.cssText = 'position:fixed;inset:0;z-index:150;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;color:#f6e3a1;font:bold 22px Georgia,serif;text-align:center;background:radial-gradient(ellipse at 50% 35%,#35582c 0%,#17261a 55%,#0b110d 100%)';
  const spinner = document.createElement('div');
  spinner.style.cssText = 'width:56px;height:56px;border-radius:50%;border:6px solid #f6e3a133;border-top-color:#f6e3a1';
  const text = document.createElement('div');
  text.textContent = label;
  root.append(spinner, text);
  document.body.appendChild(root);
  spinner.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 900, iterations: Infinity });
  requestAnimationFrame(() => requestAnimationFrame(then)); // two frames: the first is drawn before the second begins
}

export function hideLoading(): void {
  document.getElementById(ID)?.remove();
}
