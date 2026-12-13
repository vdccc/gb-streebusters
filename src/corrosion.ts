// At full buildup a soaked drive still runs at 0.81 × 0.64 of dry speed.
const ONSET = 0.7;
export const FULL_RUST = ONSET + 1;
export const RUST_HOLD = 0.5;
export function rustStrength(exposure = 0) {
  return Math.max(0, exposure - ONSET);
}
