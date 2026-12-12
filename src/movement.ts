import type { Point } from './model';

/** Propulsion in liters per second and tile units per simulation second. */
export const GLIDE_DRAIN = 19;
export const GLIDE_RAM_SPEED = 6.5;
export const GLIDE_MAX_SPEED = 13;
export const GLIDE_ACCEL = 12;
export const GLIDE_LAUNCH_ACCEL = 33;
const GLIDE_LAUNCH_LIMIT = GLIDE_MAX_SPEED * 0.78;
export const GLIDE_BRAKE = 12;
export const GLIDE_MIN_SPEED = 0.25;
export const GLIDE_REVERSE_BRAKE = 48;
const COAST_STEER = 24;
const WALK_ACCEL = 108;

/** Limit velocity changes as a vector so diagonal thrust has the same power. */
export function approachVelocity(
  velocity: Point,
  x: number,
  z: number,
  dt: number,
  mode: 'thrust' | 'coast' | 'walk',
) {
  let delta = WALK_ACCEL * dt;
  if (mode !== 'walk') {
    const targetSpeed = Math.hypot(x, z);
    const speed = Math.hypot(velocity.x, velocity.z);
    const alignment =
      speed * targetSpeed > 1e-8 ? (velocity.x * x + velocity.z * z) / (speed * targetSpeed) : 1;
    const rate = mode === 'thrust' ? GLIDE_ACCEL : targetSpeed > 0 ? COAST_STEER : GLIDE_BRAKE;
    // Reverse input digs in progressively; perpendicular turns retain their drift.
    delta = (rate + Math.max(0, -alignment) * (GLIDE_REVERSE_BRAKE - rate)) * dt;
    if (mode === 'thrust' && speed < GLIDE_LAUNCH_LIMIT) {
      const forward = Math.max(0, Math.min(1, (alignment - 0.9) / 0.08));
      const boost = 1 + forward * (GLIDE_LAUNCH_ACCEL / GLIDE_ACCEL - 1);
      const launchDelta = Math.min(GLIDE_LAUNCH_LIMIT - speed, delta * boost);
      // Spend the remainder of this step at normal acceleration below the cap.
      delta += launchDelta * (1 - 1 / boost);
    }
  }
  const dx = x - velocity.x;
  const dz = z - velocity.z;
  const offset = Math.hypot(dx, dz);
  if (offset <= delta) {
    velocity.x = x;
    velocity.z = z;
  } else {
    velocity.x += (dx / offset) * delta;
    velocity.z += (dz / offset) * delta;
  }
}
