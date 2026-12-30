import type { Point } from '../model';
import type { MachineId } from './ids';

/** A disk has identical endpoints. Compound attacks reserve one strip per leg or beat. */
export interface Strip {
  from: Point;
  to: Point;
  radius: number;
}

export interface IntentLock {
  actorId: number;
  kind: MachineId | 'roller' | 'dozer';
  /** Absolute combat ticks, end exclusive. */
  strike: number;
  end: number;
  strips: readonly Strip[];
  propertyIndex?: number;
}

export interface ScheduledMotion {
  unsafe?(x: number, z: number, radius: number, offset: number): boolean;
  drift?(x: number, z: number, offset: number): number;
}

export interface StreetSafety {
  tick: number;
  player: Point;
  radius: number;
  walkSpeed: number;
  /** Includes walls and predicted, time-dependent unsafe ground. */
  blocked(x: number, z: number, radius: number, tick: number): boolean;
  /** Includes the service apron, mandatory crossings and the protected dry route. */
  refill: readonly Strip[];
  usablePads: readonly Point[];
  scheduled: readonly (IntentLock | ScheduledMotion)[];
}

function touches(strip: Strip, x: number, z: number, radius: number) {
  const dx = strip.to.x - strip.from.x;
  const dz = strip.to.z - strip.from.z;
  const px = x - strip.from.x;
  const pz = z - strip.from.z;
  const d2 = dx * dx + dz * dz;
  const t = d2 ? Math.min(1, Math.max(0, (px * dx + pz * dz) / d2)) : 0;
  return (px - t * dx) ** 2 + (pz - t * dz) ** 2 <= (strip.radius + radius) ** 2;
}

function cross(line: Strip, p: Point) {
  return (
    (line.to.x - line.from.x) * (p.z - line.from.z) - (line.to.z - line.from.z) * (p.x - line.from.x)
  );
}

function intersects(a: Strip, b: Strip) {
  if (cross(a, b.from) * cross(a, b.to) < 0 && cross(b, a.from) * cross(b, a.to) < 0) return true;
  return (
    touches(a, b.from.x, b.from.z, b.radius) ||
    touches(a, b.to.x, b.to.z, b.radius) ||
    touches(b, a.from.x, a.from.z, a.radius) ||
    touches(b, a.to.x, a.to.z, a.radius)
  );
}

function crosses(a: readonly Strip[], b: readonly Strip[]) {
  for (const first of a) for (const second of b) if (intersects(first, second)) return true;
  return false;
}

function incompatible(a: IntentLock, b: IntentLock) {
  if (a.actorId === b.actorId) return true;
  if (a.propertyIndex !== undefined && a.propertyIndex === b.propertyIndex) return true;
  const hook = (a.kind === 'A01' && b.kind === 'S01') || (a.kind === 'S01' && b.kind === 'A01');
  const salvo = (a.kind === 'A02' && b.kind === 'roller') || (a.kind === 'roller' && b.kind === 'A02');
  return (hook || salvo) && crosses(a.strips, b.strips);
}

function unsafe(lock: IntentLock, x: number, z: number, radius: number, tick: number) {
  if (tick < lock.strike || tick >= lock.end) return false;
  for (const strip of lock.strips) if (touches(strip, x, z, radius)) return true;
  return false;
}

const headings = Array.from({ length: 16 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 8),
  z: Math.sin((i * Math.PI) / 8),
}));

/** A conservative witness: walk a straight dry line, stop before a wall, then hold
 * the exit through the impact. No dash, Glide, counter or refill is assumed. */
function escape(
  street: StreetSafety,
  locks: readonly IntentLock[],
  next: IntentLock,
  dx: number,
  dz: number,
) {
  const { tick, player, radius, blocked, scheduled } = street;
  let { x, z } = player;
  for (let at = tick; at < next.end; at++) {
    if (at > tick && at <= next.strike && (dx || dz)) {
      if (blocked(x + dx, z + dz, radius, at)) dx = dz = 0;
      else {
        x += dx;
        z += dz;
      }
    }
    if (blocked(x, z, radius, at) || unsafe(next, x, z, radius, at)) return false;
    for (const lock of locks) if (unsafe(lock, x, z, radius, at)) return false;
    for (const hazard of scheduled) {
      if ('strips' in hazard) {
        if (unsafe(hazard, x, z, radius, at)) return false;
        continue;
      }
      const offset = at - tick;
      if (hazard.unsafe?.(x, z, radius, offset)) return false;
      if (offset && hazard.drift) {
        const shift = hazard.drift(x, z, offset);
        if (shift && !blocked(x + shift, z, radius, at)) x += shift;
        if (unsafe(next, x, z, radius, at)) return false;
        for (const lock of locks) if (unsafe(lock, x, z, radius, at)) return false;
      }
    }
  }
  return true;
}

function protectedRoute(next: IntentLock, street: StreetSafety) {
  if (crosses(next.strips, street.refill)) return true;
  if (next.kind !== 'A03' || !street.usablePads.length) return false;
  for (const pad of street.usablePads) {
    if (!next.strips.some((strip) => touches(strip, pad.x, pad.z, 1))) return false;
  }
  return true;
}

export class IntentBoard {
  private readonly locks: IntentLock[] = [];
  get active(): readonly IntentLock[] {
    return this.locks;
  }

  canAdmit(kind: string, enemies: readonly { kind: string; hp: number }[]) {
    const role = kind[0];
    if (role !== 'S' && role !== 'A') return true;
    let free = role === 'S' ? 1 : 2;
    for (const enemy of enemies) {
      if (enemy.hp > 0 && enemy.kind[0] === role && !--free) return false;
    }
    return true;
  }

  clear() {
    this.locks.length = 0;
  }
  release(actorId: number) {
    const i = this.locks.findIndex((lock) => lock.actorId === actorId);
    if (i >= 0) this.locks.splice(i, 1);
  }

  /** Call after resolving counters and pad claims. Never revoke an earlier warning. */
  reserve(next: IntentLock, street: StreetSafety) {
    for (let i = this.locks.length - 1; i >= 0; i--) {
      if (this.locks[i].end <= street.tick) this.locks.splice(i, 1);
    }
    if (next.strike < street.tick || next.end <= next.strike || protectedRoute(next, street))
      return false;
    for (const lock of this.locks) if (incompatible(next, lock)) return false;
    for (const lock of street.scheduled)
      if ('strips' in lock && lock.end > street.tick && incompatible(next, lock)) return false;
    if (!this.hasExit(next, street)) return false;
    this.locks.push(next);
    return true;
  }

  private hasExit(next: IntentLock, street: StreetSafety) {
    if (escape(street, this.locks, next, 0, 0)) return true;
    const speed = street.walkSpeed / 60;
    for (const { x, z } of headings) {
      if (escape(street, this.locks, next, x * speed, z * speed)) return true;
    }
    return false;
  }

  /** Candidate arrays belong to the simulation scratch space, never to the renderer. */
  commit(candidates: IntentLock[], street: StreetSafety, accept: (lock: IntentLock) => void) {
    candidates.sort((a, b) => a.actorId - b.actorId);
    for (const lock of candidates) if (this.reserve(lock, street)) accept(lock);
  }
}
