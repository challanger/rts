/**
 * A "loading" cover with a spinner, shown while a map is set up: over the chosen map card, or over the whole screen when
 * there is no card ("Play again"). Setting a map up keeps the page busy, so the spinner only moves `transform`, which
 * browsers can usually go on animating meanwhile.
 */
const ID = 'rts-loading';
let onHidden: (() => void) | undefined;

/**
 * Shows the cover (inside `over`, which must be positioned, if given), then calls `then` once the browser has had a
 * chance to draw it. `done` is called when the cover is taken off.
 */
export function showLoading(label: string, then: () => void, over?: HTMLElement, done?: () => void): void {
  hideLoading();
  const root = document.createElement('div');
  root.id = ID;
  root.setAttribute('role', 'status');
  const place = over
    ? 'position:absolute;border-radius:9px;background:rgba(7,12,8,.75)'
    : 'position:fixed;z-index:150;background:radial-gradient(ellipse at 50% 35%,#35582c 0%,#17261a 55%,#0b110d 100%)';
  root.style.cssText = `${place};inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:#f6e3a1;font:bold 20px Georgia,serif;text-align:center`;
  const spinner = document.createElement('div');
  spinner.style.cssText = 'width:56px;height:56px;border-radius:50%;border:6px solid #f6e3a133;border-top-color:#f6e3a1';
  const text = document.createElement('div');
  text.textContent = label;
  root.append(spinner, text);
  (over ?? document.body).appendChild(root);
  onHidden = done;
  spinner.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 900, iterations: Infinity });
  requestAnimationFrame(() => requestAnimationFrame(then)); // two frames: the first is drawn before the second begins
}

export function hideLoading(): void {
  document.getElementById(ID)?.remove();
  const done = onHidden;
  onHidden = undefined;
  done?.();
}
