/** On-screen frame rate, with how long each part of a frame takes (average and worst, in ms). */
export function addFpsMeter(): { start(): void; mark(part: string): void; frame(fps: number): void; destroy(): void } {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;top:84px;right:6px;padding:3px 7px;background:#111c;color:#fff;font:11px monospace;white-space:pre;text-align:right;border-radius:4px;z-index:20;pointer-events:none';
  document.body.appendChild(box);
  const parts = new Map<string, { total: number; worst: number }>();
  let last = 0, frames = 0, at = 0;
  return {
    start() {
      at = performance.now();
    },
    /** Counts the time since `start` or the previous mark towards `part`. */
    mark(part) {
      const now = performance.now(), ms = now - at;
      at = now;
      const p = parts.get(part) ?? { total: 0, worst: 0 };
      p.total += ms;
      p.worst = Math.max(p.worst, ms);
      parts.set(part, p);
    },
    frame(fps) {
      frames++;
      const now = performance.now();
      if (now - last < 1000) return;
      const lines = [...parts].map(([name, p]) => `${name} ${(p.total / frames).toFixed(1)} (max ${p.worst.toFixed(0)})`);
      box.textContent = [`${Math.round(fps)} fps | ms avg (max)`, ...lines].join('\n');
      parts.clear();
      last = now;
      frames = 0;
    },
    destroy: () => box.remove(),
  };
}

/** Stands in for the meter when it is switched off. */
export const NO_FPS_METER: ReturnType<typeof addFpsMeter> = { start() {}, mark() {}, frame() {}, destroy() {} };
