import { impulse, MECH_MASS } from './flight';
import type { Input, Player, Point, Tile } from './model';

/** Propulsion in liters per second and tile units per simulation second. */
export const GLIDE_DRAIN = 19;
export const GLIDE_RAM_SPEED = 6.5;
export const GLIDE_MAX_SPEED = 13;
export const SLIPSTREAM_SPEED = 15;
export const SLIPSTREAM_DRAIN = GLIDE_DRAIN * 0.8;
export const RECOIL_LIMIT = 17;

// Both thrusters together eject two clerk-masses of water per second.
const exhaustFlow = 2;
export const GLIDE_EXHAUST_SPEED = 24;
export const LAUNCH_EXHAUST_SPEED = 66;
export const GLIDE_ACCEL = impulse(exhaustFlow, GLIDE_EXHAUST_SPEED, MECH_MASS);
export const GLIDE_LAUNCH_ACCEL = impulse(exhaustFlow, LAUNCH_EXHAUST_SPEED, MECH_MASS);
const GLIDE_LAUNCH_LIMIT = GLIDE_MAX_SPEED * 0.78;
export const GLIDE_BRAKE = 12;
export const GLIDE_MIN_SPEED = 0.25;
export const GLIDE_REVERSE_BRAKE = 48;
const COAST_STEER = 24;
const WALK_ACCEL = 108;
export const COAST_REDUCTION = 0.08;
export const WAKE_REACH = 2.5;
export const DASH_SPEED = 24;
export const DASH_SECONDS = 0.2;
export const DASH_COST = 12;
export const DASH_COOLDOWN = 1.6;
export const DASH_MIN_SPEED = GLIDE_RAM_SPEED;

/** Chain Conductor energy reserve, in percent-like units. Movement recharges it. */
export const CONDUCTOR_CAPACITOR_MAX = 100;
/** Capacitor units restored per tile travelled by walking, gliding or dashing. */
export const CONDUCTOR_CAPACITOR_CHARGE = 5;
/** Capacitor units drained per second at standard Chain Conductor flow. */
export const CONDUCTOR_CAPACITOR_DRAIN = 24;

/** Restores capacitor charge for distance travelled; holding the Conductor suspends it. */
export function chargeCapacitor(player: Player, moved: number, firing: boolean) {
  if (firing || moved <= 0.001 || player.capacitor >= CONDUCTOR_CAPACITOR_MAX) return;
  player.capacitor = Math.min(
    CONDUCTOR_CAPACITOR_MAX,
    player.capacitor + moved * CONDUCTOR_CAPACITOR_CHARGE,
  );
}

export function isSlipstream(tile: Tile) {
  return tile.ground === 'road' && !tile.solid && !tile.claimed && tile.dirt === 0 && tile.wet >= 0.25;
}

/** Limit velocity changes as a vector so diagonal thrust has the same power. */
export function approachVelocity(
  velocity: Point,
  x: number,
  z: number,
  dt: number,
  mode: 'thrust' | 'coast' | 'walk',
  allowLaunch = true,
  boosted = false,
  coastRank = 0,
) {
  let delta = WALK_ACCEL * dt;
  if (mode !== 'walk') {
    const targetSpeed = Math.hypot(x, z);
    const speed = Math.hypot(velocity.x, velocity.z);
    const alignment =
      speed * targetSpeed > 1e-8 ? (velocity.x * x + velocity.z * z) / (speed * targetSpeed) : 1;
    const drag = GLIDE_BRAKE * (1 - COAST_REDUCTION * coastRank);
    const rate = mode === 'thrust' ? GLIDE_ACCEL : targetSpeed > 0 ? COAST_STEER : drag;
    // Reverse input digs in progressively; perpendicular turns retain their drift.
    delta = (rate + Math.max(0, -alignment) * (GLIDE_REVERSE_BRAKE - rate)) * dt;
    if (mode === 'thrust' && boosted) delta *= 1 - 0.15 * Math.max(0, 1 - 2 * Math.abs(alignment));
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
export const kickturnLimit = (upgrades: number) => (upgrades > 0 ? Infinity : 1);

/** A fresh countersteer on release redirects existing speed; it never creates any. */
export class Kickturn {
  private window = 0;
  private used = 0;
  private braking = false;

  cancelWindow() {
    this.window = 0;
  }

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
