import type { Point } from './model';

/** Propulsion in liters per second and tile units per simulation second. */
export const GLIDE_DRAIN = 19;
export const GLIDE_RAM_SPEED = 6.5;
export const GLIDE_MAX_SPEED = 13;
export const GLIDE_ACCEL = 12;
export const GLIDE_BRAKE = 12;
export const GLIDE_MIN_SPEED = 0.25;

/** Limit velocity changes as a vector so diagonal thrust has the same power. */
export function approachVelocity(velocity: Point, x: number, z: number, delta: number) {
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
