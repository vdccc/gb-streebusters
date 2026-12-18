const SLOW_AT_FULL_RUST = [0, 0.36, 0.42, 0.48, 0.48] as const;
export const RUST_STUN = 0.5;
export const RUST_GATES = [
  { wave: 1, level: 4 },
  { wave: 4, level: 6 },
  { wave: 6, level: 8 },
  { wave: 7, level: 10 },
] as const;

export function rustSlow(rank: number) {
  return SLOW_AT_FULL_RUST[rank] ?? 0;
}

const ONSET = 0.7;
export const FULL_RUST = ONSET + 1;
export const RUST_HOLD = 0.5;
export function rustStrength(exposure = 0) {
  return Math.max(0, exposure - ONSET);
}

export const GRIND_RATE = 1.5;
export const GRIND_WINDOW = 1.2;
export const GRIND_RAM_SPEED = 9;
export const isFullyRusted = (exposure = 0) => exposure + 1e-8 >= FULL_RUST;

export function ramFinisherTarget(
  equipped: boolean | undefined,
  mass: number,
  kind: string,
  exposure?: number,
) {
  return Boolean(equipped && mass >= 3 && kind !== 'drone' && isFullyRusted(exposure));
}
