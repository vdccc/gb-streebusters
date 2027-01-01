import type { Player, Point } from './model';

// Distances in tiles, time in seconds, mass relative to a clerk. Calibration uses
// the fitting's design speed, never the current velocity of an airborne packet.
export const JET_SPEED = 42;
export const MAX_FLIGHTS = 384;
export const HOSE_SPEED = 44;
export const MECH_MASS = 4;

export function projectileMass(push: number, referenceSpeed: number) {
  return push / referenceSpeed;
}

export function impulse(mass: number, speed: number, targetMass: number) {
  return (mass * speed) / targetMass;
}

export function kickMech(player: Player, dx: number, dz: number, push: number) {
  player.glideVelocity.x += (dx * push) / MECH_MASS;
  player.glideVelocity.z += (dz * push) / MECH_MASS;
}

/** A swept portion of this tick, including the final segment on impact. */
export interface FlightPose extends Point {
  id: number;
  source: string;
  from: Point;
  fromY: number;
  height: number;
  ux: number;
  uz: number;
  mass: number;
  speed: number;
  width: number;
  travel: number;
  range: number;
  lane: number;
  strands: number;
  phase?: number;
  scale?: number;
  waist?: { inner: number; outer: number; blend: number };
  reflected?: boolean;
  fan?: readonly Point[];
}
