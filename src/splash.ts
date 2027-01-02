import type { CombatContext } from './expansion/contracts';
import { sweepWater } from './expansion/water-flight';
import type { FlightPose } from './flight';
import type { Enemy } from './model';
import { SOAK_BURST_SECONDS } from './soak';

export const MAX_SPLASHES = 32;
export const SPLASH_REACH = 8;
const FAN = 3;
const SPEED = 16;
const WIDTH = 0.075;
const HEIGHT = 0.45;

export function splashHeight(travel: number, range: number) {
  const t = travel / range;
  return HEIGHT + 1.6 * t * (1 - t);
}

type Drop = FlightPose & { primary: Enemy; target: Enemy; landed: boolean };

export class Splashes {
  readonly poses: Drop[] = [];
  private readonly pool: Drop[] = [];
  private readonly neighbors: Enemy[] = [];
  private readonly reserved = new Set<Enemy>();
  private serial = 0;

  clear() {
    this.poses.length = this.pool.length = this.serial = 0;
    this.reserved.clear();
  }

  launch(ctx: CombatContext, primary: Enemy, source: string) {
    const limit = Math.min(FAN, MAX_SPLASHES - this.poses.length);
    if (!limit || ctx.units.length < 2) return false;
    const targets = this.neighbors;
    for (const unit of ctx.units) {
      if (unit === primary || unit.hp <= 0 || unit.kind === 'drone') continue;
      if (unit.wet > 0 || this.reserved.has(unit)) continue;
      const dx = unit.x - primary.x;
      const dz = unit.z - primary.z;
      const gap = dx * dx + dz * dz;
      if (!gap || gap > SPLASH_REACH * SPLASH_REACH) continue;
      let i = 0;
      for (const other of targets) {
        const d = (other.x - primary.x) ** 2 + (other.z - primary.z) ** 2;
        if (gap < d || (gap === d && unit.id < other.id)) break;
        i++;
      }
      if (i >= limit) continue;
      // Only aim at the first exposed hull in each lane. Simulate the trip separately
      // so moving bots, closing screens and dodges still change the actual contact.
      const range = Math.sqrt(gap);
      const lane = sweepWater(ctx, primary, dx / range, dz / range, range, WIDTH, 0, primary);
      if (lane.target !== unit) continue;
      for (let j = Math.min(targets.length, limit - 1); j > i; j--) targets[j] = targets[j - 1];
      targets[i] = unit;
    }

    if (!targets.length) return false;
    for (let lane = 0; lane < targets.length; lane++) {
      const dx = targets[lane].x - primary.x;
      const dz = targets[lane].z - primary.z;
      const range = Math.hypot(dx, dz);
      const drop = this.pool.pop() ?? {
        from: { x: 0, z: 0 },
        mass: 0.001,
        speed: SPEED,
        width: WIDTH,
        id: 0,
        x: 0,
        z: 0,
        ux: 0,
        uz: 0,
        fromY: HEIGHT,
        height: HEIGHT,
        travel: 0,
        range,
        source,
        primary,
        target: targets[lane],
        landed: false,
        lane,
        strands: targets.length,
      };
      drop.id = ++this.serial;
      drop.primary = primary;
      drop.target = targets[lane];
      this.reserved.add(drop.target);
      drop.source = source;
      drop.from.x = drop.x = primary.x;
      drop.from.z = drop.z = primary.z;
      drop.fromY = drop.height = HEIGHT;
      drop.ux = dx / range;
      drop.uz = dz / range;
      drop.travel = 0;
      drop.range = range;
      drop.lane = lane;
      drop.strands = targets.length;
      drop.landed = false;
      this.poses.push(drop);
    }
    targets.length = 0;
    return true;
  }

  step(ctx: CombatContext, dt: number) {
    let live = 0;
    for (const drop of this.poses) {
      // Keep the terminal segment for exactly one rendered tick.
      if (drop.landed) {
        this.pool.push(drop);
        continue;
      }
      const span = Math.min(drop.range - drop.travel, drop.speed * dt);
      const motion = span / (drop.speed * dt);
      const hit = sweepWater(ctx, drop, drop.ux, drop.uz, span, drop.width, motion, drop.primary);
      drop.from.x = drop.x;
      drop.from.z = drop.z;
      drop.fromY = drop.height;
      drop.x = hit.end.x;
      drop.z = hit.end.z;
      drop.travel += hit.distance;
      drop.height = splashHeight(drop.travel, drop.range);
      drop.landed = !!hit.target || hit.blocked || drop.travel >= drop.range - 1e-8;
      this.poses[live++] = drop;
      if (drop.landed) this.reserved.delete(drop.target);

      const unit = hit.target;
      if (!unit || !('kind' in unit) || unit.kind === 'drone') continue;
      // Droplets only soak; they never deal damage, so the hardness model does not apply.
      ctx.wet(unit, SOAK_BURST_SECONDS);
    }
    this.poses.length = live;
  }
}
