/** Small synthesized sounds (no audio files): a war horn for "you are under attack". */

let audio: AudioContext | null = null;

const context = (): AudioContext | null => {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    audio ??= new AC();
    if (audio.state === 'suspended') void audio.resume();
    return audio;
  } catch {
    return null;
  }
};

/** One brass-like blast: a sawtooth and a slightly detuned copy through a low-pass filter, swelling in and fading out. */
function blast(ac: AudioContext, start: number, length: number, from: number, to: number): void {
  const out = ac.createGain();
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(500, start);
  filter.frequency.linearRampToValueAtTime(1500, start + length * 0.5);
  filter.frequency.linearRampToValueAtTime(700, start + length);
  out.gain.setValueAtTime(0.0001, start);
  out.gain.linearRampToValueAtTime(0.3, start + 0.06);
  out.gain.setValueAtTime(0.3, start + length - 0.12);
  out.gain.exponentialRampToValueAtTime(0.0001, start + length);
  filter.connect(out).connect(ac.destination);
  for (const detune of [-6, 7]) {
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.detune.value = detune;
    o.frequency.setValueAtTime(from, start);
    o.frequency.linearRampToValueAtTime(to, start + 0.12); // the note bends up into pitch
    o.connect(filter);
    o.start(start);
    o.stop(start + length + 0.05);
  }
}

/** A short war horn: two quick calls and a long one. */
export function playHorn(): void {
  const ac = context();
  if (!ac) return;
  const t = ac.currentTime + 0.02;
  blast(ac, t, 0.32, 180, 233);
  blast(ac, t + 0.42, 0.32, 180, 233);
  blast(ac, t + 0.84, 0.95, 233, 311);
}
