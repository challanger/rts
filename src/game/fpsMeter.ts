/** On-screen frame rate, with the time one frame's game logic and view update takes. */
export function addFpsMeter(): { frame(fps: number, ms: number): void; destroy(): void } {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;top:84px;right:6px;padding:3px 7px;background:#111c;color:#fff;font:12px monospace;border-radius:4px;z-index:20;pointer-events:none';
  document.body.appendChild(box);
  let last = 0, frames = 0, total = 0, worst = 0;
  return {
    frame(fps, ms) {
      frames++;
      total += ms;
      worst = Math.max(worst, ms);
      const now = performance.now();
      if (now - last < 500) return;
      box.textContent = `${Math.round(fps)} fps | update ${(total / frames).toFixed(1)} ms (max ${worst.toFixed(0)})`;
      last = now;
      frames = total = worst = 0;
    },
    destroy: () => box.remove(),
  };
}
