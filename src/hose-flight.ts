import type { Pattern } from './expansion/behavior';
import type { Attribution } from './polygon/events';
import type { Point } from './model';
import { impulse, type FlightPose } from './flight';
import { NOZZLES, ROTOR, orbitRadius, rotorScale, type Mutator, type NozzleId } from './nozzles';

/** Angular steering rate (rad/s) for Crossroads side jets; finite inertia, not a kink. */
export const BEND_RATE = 24;
/** Maximum chord length when sampling a curved lane; keeps the swept hit trace continuous. */
export const BEND_STEP = 0.125;

export class Strand implements FlightPose {
  readonly from = { x: 0, z: 0 };
  readonly origin = { x: 0, z: 0 };
  x = 0;
  z = 0;
  height = 0.56;
  fromY = 0.56;
  ux = 0;
  uz = 0;
  mass = 0;
  speed = 0;
  width = 0;
  range = 0;

  travel = 0;
  id = 0;
  source = '';
  lane = 0;
  strands = 0;
  phase?: number;
  scale?: number;
  waist?: FlightPose['waist'];
  reflected = false;
  turn = Infinity;
  turnAngle = 0;
  bending = false;
  remainingTurn = 0;
  stopped = false;
  axis?: 'x' | 'z';
  cells!: Set<number>;

  launch(cast: Cast, angle: number, lane: number, strands: number) {
    this.id = cast.id;
    this.lane = lane;
    this.strands = strands;
    this.source = cast.source;
    this.mass = cast.mass;
    this.speed = cast.speed;
    this.width = cast.width;
    this.travel = 0;
    this.stopped = this.reflected = false;
    this.cells = cast.cells;
    this.axis = undefined;

    this.height = 0.56;
    this.x = this.origin.x = cast.x;
    this.z = this.origin.z = cast.z;

    const rotary = cast.source === 'rotary';
    this.phase = rotary ? cast.rotorTime + angle : undefined;
    this.scale = rotary ? rotorScale(cast.width, NOZZLES.rotary.width) : undefined;
    this.waist = cast.pattern?.shapes?.waist;
    this.ux = Math.cos(cast.heading + (rotary ? 0 : angle));
    this.uz = Math.sin(cast.heading + (rotary ? 0 : angle));
    const bend = cast.pattern?.bendAt;
    this.turn = bend && lane ? bend / Math.cos(angle) : Infinity;
    this.turnAngle = cast.heading - angle;
    this.bending = false;
    this.remainingTurn = 0;
    const fan = cast.pattern?.shapes?.fan?.(lane);
    this.range = cast.range * (fan?.reach ?? 1);
  }

  /** Start the smooth Crossroads turn instead of snapping to the inward heading. */
  beginBend() {
    if (this.bending) return;
    const current = Math.atan2(this.uz, this.ux);
    const delta = Math.atan2(Math.sin(this.turnAngle - current), Math.cos(this.turnAngle - current));
    this.turn = Infinity;
    this.remainingTurn = delta;
    this.bending = Math.abs(delta) > 1e-8;
  }

  /** Advance one curved chord of arc length `step`; returns the chord length. */
  curveStep(step: number, out: Point) {
    const maxTurn = (BEND_RATE * step) / Math.max(this.speed, 1e-6);
    const turn = Math.max(-maxTurn, Math.min(maxTurn, this.remainingTurn));
    const heading = Math.atan2(this.uz, this.ux);
    const arc = Math.abs(turn);
    const span = arc < 1e-9 ? step : ((2 * step) / arc) * Math.sin(arc / 2);
    const mid = heading + turn / 2;
    out.x = Math.cos(mid) * span;
    out.z = Math.sin(mid) * span;
    this.ux = Math.cos(heading + turn);
    this.uz = Math.sin(heading + turn);
    this.remainingTurn -= turn;
    if (Math.abs(this.remainingTurn) <= 1e-9) {
      this.remainingTurn = 0;
      this.bending = false;
    }
    return span;
  }

  startSegment() {
    this.from.x = this.x;
    this.from.z = this.z;
    this.fromY = this.height;
    this.axis = undefined;
  }

  turnAtCorner() {
    if (this.axis) {
      this.x -= this.ux * 0.0001;
      this.z -= this.uz * 0.0001;
      if (this.axis === 'x') this.ux *= -1;
      else this.uz *= -1;
      this.reflected = true;
    } else {
      this.ux = Math.cos(this.turnAngle);
      this.uz = Math.sin(this.turnAngle);
      this.turn = Infinity;
    }
    this.origin.x = this.x;
    this.origin.z = this.z;
    this.stopped = false;
  }

  spiralPoint(depth: number, out: Point) {
    const waist = this.waist;
    let radius = orbitRadius(depth) * this.scale!;
    if (waist) {
      const t = Math.min(1, Math.max(0, 3 - depth, depth - 5) / waist.blend);
      radius *= waist.inner + (waist.outer - waist.inner) * t * t * (3 - 2 * t);
    }
    const phase = depth * ROTOR.pitch - this.phase!;
    const offset = radius * Math.cos(phase);
    out.x = this.origin.x + this.ux * depth - this.uz * offset;
    out.z = this.origin.z + this.uz * depth + this.ux * offset;
    this.height = 0.56 + Math.sin(phase) * Math.min(0.35, radius);
  }
}

// A launch, not a lane or frame, owns its contact and perk budget. Keep the
// high-water mark of allocated strands to avoid transient allocations at 60 Hz.
export class Cast implements Point {
  readonly paths: Strand[] = [];
  readonly hit = new Set<number | string>();
  readonly cells = new Set<number>();
  readonly devices = new Set<number>();
  count = 0;
  id = 0;
  x = 0;
  z = 0;
  source: NozzleId | 'shrapnel' = 'narrow';
  modifier: Mutator = 'standard';
  pattern?: Pattern;
  activation?: Attribution;
  slot?: 0 | 1;
  heading = 0;
  rotorTime = 0;
  mass = 0;
  pressure = 0;
  speed = 0;
  width = 0;
  spread = 0;
  range = 0;
  damage = 0;
  baseDamage = 0;
  rotorGain = 0;
  exposure = 0;
  abrasion = 0;
  rust = 0;
  grinding = false;
  emit = false;
  strength = 1;
  force = 1;

  get push() {
    return impulse(this.mass, this.speed, 1) * this.pressure;
  }

  launch(at: Point, id: number, angles: readonly number[]) {
    this.id = id;
    this.x = at.x;
    this.z = at.z;
    this.hit.clear();
    this.cells.clear();
    this.devices.clear();
    this.count = angles.length;
    for (let i = 0; i < angles.length; i++) {
      const path = (this.paths[i] ??= new Strand());
      path.launch(this, angles[i], i, angles.length);
    }
  }
}
