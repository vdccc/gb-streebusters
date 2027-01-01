import { impulse, MECH_MASS, projectileMass } from '../flight';
import { districtRadius, rimDistance } from '../island';
import type { Point } from '../model';

export type ValveId = 1 | 2 | 3;
export const HEADER = { x: 0.5, z: 0.5 } as const;
export const VALVES = [
  { id: 1, x: 0.5, z: -5.5 },
  { id: 2, x: -5.5, z: 0.5 },
  { id: 3, x: 6.5, z: 0.5 },
] as const;

// At 60 Hz the shipped 12-tick blast travels 38.4 tiles; the furthest
// possible rim is at most 35 + 0.43 + 0.26 + |HEADER| < 36.4 tiles away.
const headerMass = projectileMass(4, 192);
const outletMass = projectileMass(1, 192);
const pressureSpeed = 192;
export const HEADER_TRANSFER = impulse(headerMass, pressureSpeed, MECH_MASS);
export const PAD_DISTANCE = HEADER.z - VALVES[0].z;

export function pressureReach(ticks: number) {
  return (ticks * pressureSpeed) / 60;
}

export function pressureTransfer(targetMass: number) {
  return Math.min(1, impulse(outletMass, pressureSpeed, targetMass));
}

// Explicit test/geometry ranges replace the rim. A timed cycle can only shorten it.
type PressureLimit = number | { readonly discharge: number };

export interface ValvePad extends Point {
  readonly id: ValveId;
  charge: number;
  primed: boolean;
  offTicks: number;
  occupied: boolean;
  spent: boolean;
  broken: boolean;
  diverted: number;
}

export interface PressureRay {
  readonly heading: Point;
  readonly length: number;
  readonly candidate?: ValveId;
  readonly farEdge: number;
}

function clear(pad: ValvePad) {
  pad.charge = 0;
  pad.primed = false;
  pad.offTicks = 0;
}

function usable(pad: ValvePad) {
  return !pad.broken && !pad.diverted && !pad.spent;
}

/** A horizontal pressure baffle, not a wall for movement or projectiles. */
function pressureRange(origin: Point, heading: Point, range: number) {
  if (!heading.z) return range;
  const distance = (6 - origin.z) / heading.z;
  if (distance < 0 || distance > range) return range;
  const x = origin.x + heading.x * distance;
  return x >= -2.5 && x <= 3.5 ? distance : range;
}

export class ValveBank {
  readonly pads: readonly ValvePad[] = VALVES.map((position) => ({
    ...position,
    charge: 0,
    primed: false,
    offTicks: 0,
    occupied: false,
    spent: false,
    broken: false,
    diverted: 0,
  }));
  private selected?: ValvePad;

  constructor(
    readonly chargeTicks = 24,
    readonly holdTicks = 90,
  ) {}

  get candidate() {
    return this.selected?.id;
  }

  reset() {
    this.selected = undefined;
    for (const pad of this.pads) {
      clear(pad);
      pad.occupied = pad.spent = pad.broken = false;
      pad.diverted = 0;
    }
  }

  /** Called once per combat tick after movement, before discharge and new diversions. */
  occupy(point: Point) {
    for (const pad of this.pads) {
      if (pad.diverted) pad.diverted--;
      pad.occupied = (point.x - pad.x) ** 2 + (point.z - pad.z) ** 2 <= 1;
      if (!pad.occupied) {
        pad.spent = false;
        if (!pad.primed || ++pad.offTicks > this.holdTicks) clear(pad);
      } else if (usable(pad)) {
        pad.offTicks = 0;
        if (!pad.primed) pad.primed = ++pad.charge >= this.chargeTicks;
      }
    }
  }

  private rimRange(origin: Point, heading: Point) {
    let low = 0;
    let high = 2 * (districtRadius('spillway') + 1);
    const point = { x: 0, z: 0 };
    while (high - low > 0.001) {
      const step = (low + high) / 2;
      point.x = origin.x + heading.x * step;
      point.z = origin.z + heading.z * step;
      if (rimDistance(point, 'spillway') < 0) high = step;
      else low = step;
    }
    return low;
  }

  /** Track without reserving a valve. Aim is a world position, not a direction. */
  forecast(origin: Point, aim: Point, limit?: PressureLimit): PressureRay {
    const dx = aim.x - origin.x;
    const dz = aim.z - origin.z;
    const norm = Math.hypot(dx, dz);
    if (!norm) return { heading: { x: 0, z: 0 }, length: 0, farEdge: 0 };
    const heading = { x: dx / norm, z: dz / norm };
    let reach = typeof limit === 'number' ? limit : this.rimRange(origin, heading);
    if (typeof limit === 'object') reach = Math.min(reach, pressureReach(limit.discharge));
    const length = pressureRange(origin, heading, reach);
    let nearest = Infinity;
    let candidate: ValveId | undefined;
    let farEdge = length;

    for (const pad of this.pads) {
      if (!usable(pad)) continue;
      const x = pad.x - origin.x;
      const z = pad.z - origin.z;
      const lateral = x * heading.z - z * heading.x;
      if (Math.abs(lateral) > 1) continue;
      const along = x * heading.x + z * heading.z;
      const half = Math.sqrt(1 - lateral * lateral);
      const entry = along - half;
      if (along + half < 0 || entry > length || entry >= nearest) continue;
      nearest = entry;
      farEdge = Math.min(length, along + half);
      candidate = pad.id;
    }
    return { heading, length, candidate, farEdge };
  }

  lock(origin: Point, aim: Point, limit?: PressureLimit) {
    const ray = this.forecast(origin, aim, limit);
    this.selected = ray.candidate && this.pads[ray.candidate - 1];
    return ray;
  }

  discharge(): ValveId | undefined {
    const pad = this.selected;
    this.selected = undefined;
    if (!pad?.primed) return;
    clear(pad);
    pad.spent = pad.occupied;
    return pad.id;
  }

  canDivert(id: ValveId) {
    const pad = this.pads[id - 1];
    if (!usable(pad) || pad.occupied || pad.primed || pad === this.selected) return false;
    return this.pads.some((other) => other !== pad && usable(other));
  }

  divert(id: ValveId, ticks: number) {
    if (!this.canDivert(id) || !Number.isInteger(ticks) || ticks <= 0) return false;
    this.pads[id - 1].diverted = Math.min(120, ticks);
    return true;
  }

  breakBranch(id: ValveId) {
    const pad = this.pads[id - 1];
    if (pad === this.selected) this.selected = undefined;
    clear(pad);
    pad.broken = true;
    pad.diverted = 0;
    if (!this.pads.some(usable)) {
      for (const other of this.pads) other.diverted = 0;
    }
  }
}
