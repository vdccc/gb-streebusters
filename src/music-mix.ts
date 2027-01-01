// Music bus parameters for the DJ: crossfades, menu ducking, and the
// generated reverb tail. Keep the math here so it stays testable offline.

export type MusicMix = {
  dry: number;
  wet: number;
  tone: number;
};

export const MUSIC_TRACK_TRIM = 0.72;
export const CROSSFADE_SECONDS = 1.2;
export const TRACK_START_SECONDS = 0.5;
export const MENU_RAMP_SECONDS = 0.7;
export const EQUAL_POWER_STEPS = 16;

export const MIX_NORMAL: MusicMix = { dry: 1, wet: 0.08, tone: 18000 };
export const MIX_MENU: MusicMix = { dry: 0.3, wet: 0.95, tone: 900 };

export function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

/** Tracks the dry/wet/tone targets and fills the ramp when a menu opens
 * mid-transition, so rapid or stacked menu changes never jump. */
export class MusicMixState {
  private from: MusicMix;
  private to: MusicMix;
  private menu: boolean;
  private startedAt = 0;
  private duration = 0;

  constructor(menu = false) {
    this.menu = menu;
    this.from = this.to = menu ? MIX_MENU : MIX_NORMAL;
  }

  get target(): MusicMix {
    return this.to;
  }

  setMenu(menu: boolean, now: number, duration = MENU_RAMP_SECONDS): boolean {
    if (menu === this.menu) return false;
    this.from = this.preview(now);
    this.menu = menu;
    this.to = menu ? MIX_MENU : MIX_NORMAL;
    this.startedAt = now;
    this.duration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    return true;
  }

  preview(now: number): MusicMix {
    if (this.duration <= 0 || now >= this.startedAt + this.duration) return { ...this.to };
    if (now <= this.startedAt) return { ...this.from };
    const progress = clampUnit((now - this.startedAt) / this.duration);
    return {
      dry: lerp(this.from.dry, this.to.dry, progress),
      wet: lerp(this.from.wet, this.to.wet, progress),
      tone: lerp(this.from.tone, this.to.tone, progress),
    };
  }
}

/** Equal-power deck gains for a clean crossfade: the two squared gains sum
 * to a constant so the transition does not dip in the middle. */
export function equalPowerFade(
  steps = EQUAL_POWER_STEPS,
  trim = MUSIC_TRACK_TRIM,
): { incoming: Float32Array; outgoing: Float32Array } {
  const count = Math.max(2, Math.floor(Number.isFinite(steps) ? steps : 2));
  const level = clampUnit(trim);
  const incoming = new Float32Array(count);
  const outgoing = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    if (i === count - 1) {
      incoming[i] = level;
      outgoing[i] = 0;
      continue;
    }
    const progress = i / (count - 1);
    incoming[i] = Math.sin((progress * Math.PI) / 2) * level;
    outgoing[i] = Math.cos((progress * Math.PI) / 2) * level;
  }
  return { incoming, outgoing };
}

export const REVERB_SECONDS = 2.4;
export const REVERB_DECAY = 2.9;
export const REVERB_PREDELAY = 0.018;

/** Deterministic stereo decaying-noise impulse: no assets, no network, and
 * dark enough to sit under the soundtrack instead of washing it out. */
export function reverbImpulse(
  sampleRate: number,
  seconds = REVERB_SECONDS,
  decay = REVERB_DECAY,
): [Float32Array, Float32Array] {
  const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  const length = Math.max(1, Math.round(rate * seconds));
  const channels: [Float32Array, Float32Array] = [new Float32Array(length), new Float32Array(length)];
  const preDelay = Math.min(length, Math.round(rate * REVERB_PREDELAY));
  const attack = Math.max(1, Math.round(rate * 0.006));
  const tailLength = Math.max(1, length - preDelay);
  let seed = 0x6d2b79f5;
  for (let channel = 0; channel < 2; channel++) {
    const data = channels[channel];
    seed = (seed + 0x9e3779b9) >>> 0;
    let smooth = 0;
    const smoothing = channel === 0 ? 0.28 : 0.22;
    for (let i = preDelay; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      smooth += (noise - smooth) * smoothing;
      const index = i - preDelay;
      const t = index / rate;
      const fadeIn = Math.min(1, (index + 1) / attack);
      const remaining = (length - i) / tailLength;
      const envelope = Math.exp(-t * decay) * remaining * remaining;
      data[i] = Math.max(-1, Math.min(1, smooth * fadeIn * envelope));
    }
  }
  return channels;
}
