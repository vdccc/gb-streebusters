/** Seconds of continuous water contact needed to soak a baseline hull. */
export const SOAK_SECONDS = 0.6;
/** Exposure credited by a single water burst or landing droplet, in seconds. */
export const SOAK_BURST_SECONDS = 0.3;
/** Seconds for unsoaked exposure progress to drain back to zero after spray stops. */
export const SOAK_DECAY_SECONDS = 3;
/** Seconds a soaked hull takes to dry out at the shipped rules. */
export const WET_SECONDS = 2.5;
/** Seconds of renewed spraying needed to refill soaked wetness. */
export const WET_REFRESH_SECONDS = 0.35;
/** Heavier hulls take up to this much longer to saturate. */
const SOAK_MASS_CAP = 1.6;

/** Continuous contact a hull of this mass needs, scaled up for heavier hulls. */
export function soakSeconds(mass: number) {
  return SOAK_SECONDS * Math.min(SOAK_MASS_CAP, 1 + 0.1 * Math.max(0, mass - 1));
}

/** Blue tint strength: fills with soak progress, then fades as soaked wetness dries. */
export function wetTint(wet: number, soak = 0) {
  const value = wet > 0 ? wet : soak;
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}
