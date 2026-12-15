import type { Input, Player, Point } from './model';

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
  allowLaunch = true,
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
    if (allowLaunch && mode === 'thrust' && speed < GLIDE_LAUNCH_LIMIT) {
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

export const KICKTURN_COST = 4;
export const kickturnLimit = (upgrades: number) => (upgrades >= 3 ? Infinity : 1 + upgrades);

/** A fresh countersteer on release redirects existing speed; it never creates any. */
export class Kickturn {
  private window = 0;
  private used = 0;
  private braking = false;

  reset() {
    this.window = 0;
    this.used = 0;
    this.braking = false;
  }

  remaining(upgrades: number, gliding: boolean) {
    return Math.max(0, kickturnLimit(upgrades) - (gliding ? this.used : 0));
  }

  steer(player: Player, input: Input, stick: number, dt: number, upgrades = 0) {
    if (!player.gliding) this.reset();
    if (!player.gliding) return false;

    const v = player.glideVelocity;
    const speed = Math.hypot(v.x, v.z);
    const reverse = stick >= 0.5 && v.x * input.x + v.z * input.z < -0.5 * speed * stick;
    if (input.glide) {
      // Already braking while powered? Keep braking rather than spending water on release.
      this.braking = reverse;
      this.window = 0;
      return false;
    }
    if (player.thrusting && !this.braking) this.window = 0.15;
    if (this.window <= 1e-8) return false;
    this.window = Math.max(0, this.window - dt);
    if (!reverse) return false;
    this.window = 0;
    if (speed < 8 || player.water < KICKTURN_COST || !this.remaining(upgrades, true)) return false;

    const carry = (speed * 0.8) / stick;
    v.x = input.x * carry;
    v.z = input.z * carry;
    this.used++;
    return true;
  }
}
