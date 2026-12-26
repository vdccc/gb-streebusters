import type { Point } from './model';

export const NOZZLE_ORDER = ['narrow', 'triple', 'wide', 'rotary', 'hammer', 'conductor'] as const;
export type NozzleId = (typeof NOZZLE_ORDER)[number];
export type Spiral = { heading: number; phase: number; length: number; scale: number };
export type HoseLane = { from: Point; at: Point; width: number; reflected?: boolean; spiral?: Spiral };
export const MUTATORS = {
  standard: { label: 'Standard', reach: 1, consumption: 1, push: 1 },
  bank: { label: 'Bank Shot', reach: 0.85, consumption: 1.15, push: 1 },
  saver: { label: 'Flow Saver', reach: 1, consumption: 0.8, push: 0.7 },
  backstop: { label: 'Backstop', reach: 0.85, consumption: 1, push: 1 },
};
export type Mutator = keyof typeof MUTATORS;

export const BACKSTOP = { distance: 0.75, damage: 1.4 };

export function compatible(id: NozzleId, value: unknown): Mutator {
  if (value === 'bank' && id === 'narrow') return value;
  if (value === 'backstop' && id === 'hammer') return value;
  return value === 'saver' ? value : 'standard';
}

interface Fitting {
  label: string;
  description: string;
  /** Multipliers relative to the district's standard hose. */
  reach: number;
  damage: number;
  push: number;
  consumption: number;
  width: number;
  flare: number;
  angles: readonly number[];
}

export const NOZZLES: Record<NozzleId, Fitting> = {
  narrow: {
    label: 'Needle',
    description: 'Long, precise jet. Pick off the lead clanker.',
    reach: 1.24,
    damage: 1.1,
    push: 1.05,
    consumption: 0.88,
    width: 0.2,
    flare: 0.025,
    angles: [0],
  },
  triple: {
    label: 'Trident',
    description: 'Three angled jets cover one street and both flanks.',
    reach: 1,
    damage: 0.88,
    push: 0.89,
    consumption: 1.02,
    width: 0.22,
    flare: 0.035,
    angles: [0, -0.31, 0.31],
  },
  wide: {
    label: 'Street Fan',
    description: 'A short, broad sheet for clearing a whole crowd.',
    reach: 0.78,
    damage: 0.64,
    push: 0.82,
    consumption: 1.06,
    width: 0.26,
    flare: 0.074,
    angles: [0, -0.24, 0.24, -0.48, 0.48],
  },
  rotary: {
    label: 'Twin Rotor',
    description: 'Twin spirals flare into a tornado. Twice the width, half the damage and shove.',
    reach: 1.06,
    damage: 0.76,
    push: 1.02,
    consumption: 0.97,
    width: 0.32,
    flare: 0,
    angles: [0, Math.PI],
  },
  hammer: {
    label: 'Water Hammer',
    description: 'Heavy pressure slugs knock the lead clanker back.',
    reach: 0.94,
    // A hard impact but only 0.18 / 0.48 duty cycle: 0.675 sustained per jet.
    damage: 1.8,
    push: 6.4,
    consumption: 2.45,
    width: 0.39,
    flare: 0.068,
    angles: [0],
  },
  conductor: {
    label: 'Chain Conductor',
    description: 'Hit a wet bot to arc through three more. Soak the pack with Street Fan first.',
    reach: 0.9,
    damage: 0.7,
    push: 0.35,
    consumption: 1.15,
    width: 0.22,
    flare: 0.02,
    angles: [0],
  },
};

/** Time follows a running pump, not render frames. Holding a hammer valve builds a new slug every 0.48s. */
export function valveOpen(id: NozzleId, t: number) {
  return id !== 'hammer' || t % 0.48 < 0.18;
}

// The two strands share a pitch and rotate half a turn apart. Keep the throat
// straight inside the mech, then open out along a quadratic profile.
export const ROTOR = { throat: 0.5, slope: 0.18, curve: 0.04, pitch: 2.4, speed: 7.5 };

export function orbitRadius(distance: number) {
  const d = Math.max(0, distance - ROTOR.throat);
  return d * (ROTOR.slope + ROTOR.curve * d);
}

export function rotorPressure(distance: number) {
  const width = NOZZLES.rotary.width;
  return width / (width + orbitRadius(distance));
}

export function rotorOffset(distance: number, phase: number) {
  return orbitRadius(distance) * Math.cos(distance * ROTOR.pitch - phase);
}

/** Damped angular momentum at the outlet and finite travel time of the water front. */
export class HoseMotion {
  heading = 0;
  front = 0;
  private turning = 0;
  private live = false;

  reset() {
    this.live = false;
    this.front = this.turning = 0;
  }

  advance(dt: number, x: number, z: number, reach: number) {
    const target = Math.hypot(x, z) < 0.03 ? -Math.PI / 2 : Math.atan2(z, x);
    if (!this.live) {
      this.heading = target;
      this.live = true;
    }
    const error = Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading));
    // Exact critically damped spring solution keeps turns consistent across tick rates.
    const stiffness = 15;
    const decay = Math.exp(-stiffness * dt);
    const c = this.turning - stiffness * error;
    this.heading += error + (-error + c * dt) * decay;
    this.turning = (this.turning - stiffness * c * dt) * decay;
    this.front = Math.min(reach, this.front + 44 * dt);
  }
}
