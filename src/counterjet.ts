/** A two-tile mouth with straight sides and a rounded pressure front. */
export const JET_RANGE = 5;
export const JET_CORE = 3;
export const JET_HALF_ANGLE = (43.2 * Math.PI) / 180;
export const JET_WIDTH = 2;
const HALF_MOUTH = JET_WIDTH / 2;
const SLOPE = Math.tan(JET_HALF_ANGLE);

export function inCounterjet(forward: number, lateral: number) {
  return forward >= 0 && Math.abs(lateral) <= HALF_MOUTH + forward * SLOPE;
}

// Preserve the previous damage curve for the first two tiles, then fade to zero.
export function jetDamage(distance: number) {
  return 22 * (1 - distance / JET_RANGE) * Math.max(0, Math.min(1, JET_CORE - distance));
}

// Sample the rounded tip and both shoulders once. Each shot clips these spokes
// against the same grid as the enemy hits, including the two ends of the mouth.
const corner = JET_HALF_ANGLE + Math.asin((HALF_MOUTH * Math.cos(JET_HALF_ANGLE)) / JET_RANGE);
export const JET_SPOKES = Array.from({ length: 41 }, (_, i) => {
  const step = Math.abs(i - 20);
  const a = step <= 12 ? (corner * step) / 12 : corner + ((Math.PI / 2 - corner) * (step - 12)) / 8;
  const forward = Math.cos(a);
  const lateral = Math.sin(a);
  return {
    forward,
    lateral: Math.sign(i - 20) * lateral,
    reach: step <= 12 ? JET_RANGE : HALF_MOUTH / (lateral - forward * SLOPE),
  };
});
