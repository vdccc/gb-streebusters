import type { EnemyKind, Point } from './model';

export const QUAYS = ['south', 'east', 'west'] as const;
export type Quay = (typeof QUAYS)[number];
export type Cargo = { kind: EnemyKind; escort: boolean };
export type LandingPhase = 'approach' | 'ramp' | 'unload' | 'depart';

export interface Berth {
  quay: Quay;
  apron: Point;
  lip: Point;
  outward: Point;
  yaw: number;
}

export interface LandingCraft {
  quay: Quay;
  berth: Berth;
  phase: LandingPhase;
  x: number;
  z: number;
  ramp: number;
  wake: number;
  cargo: readonly Cargo[];
  unloaded: number;
  crossing: number;
}

interface Shipment {
  delay: number;
  berth: Berth;
  cargo: Cargo[];
  craft: LandingCraft | null;
  phaseTime: number;
  gap: number;
  waited: number;
  stalled: boolean;
}

export const CRAFT_LIMIT = QUAYS.length;
const DOCK_OFFSET = 4;
const APPROACH_DISTANCE = 9;
const RAMP_TIME = 0.54;
const DEPART_TIME = 2.6;
const ROW = 3;

const fit = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => {
  const x = fit(n);
  return x * x * (3 - 2 * x);
};

export function berthFor(radius: number, quay: Quay): Berth {
  const south = quay === 'south';
  const side = quay === 'west' ? -1 : 1;
  return {
    quay,
    apron: south ? { x: 0.5, z: radius - 2.5 } : { x: side * (radius - 2.5), z: -0.5 },
    lip: south ? { x: 0.5, z: radius - 0.6 } : { x: side * (radius - 0.6), z: -0.5 },
    outward: south ? { x: 0, z: 1 } : { x: side, z: 0 },
    yaw: south ? Math.PI : (-side * Math.PI) / 2,
  };
}

interface LandingEvents {
  inbound(craft: LandingCraft): void;
  ramp(craft: LandingCraft): void;
  unload(cargo: Cargo, berth: Berth, seat: number): boolean;
  divert(cargo: Cargo[], berth: Berth): boolean;
}

/** Bills of lading are part of the wave queue. Each seat either clears the ramp,
 * or moves to another ship if the pier is blocked. Never spawn aboard,
 * in the water, or twice. Timers advance only with the combat simulation. */
export class LandingFleet {
  readonly vessels: LandingCraft[] = [];
  private readonly shipments: Shipment[] = [];

  schedule(berth: Berth, cargo: Cargo[], delay: number) {
    if (!cargo.length) return;
    this.shipments.push({
      berth,
      cargo: cargo.slice(),
      delay,
      craft: null,
      phaseTime: 0,
      gap: 0,
      waited: 0,
      stalled: false,
    });
  }

  redirect(berth: Berth, cargo: Cargo[]) {
    // Reuse a ship already landing there, otherwise bring in a relief boat.
    const relief = this.shipments.find(
      (job) => job.berth.quay === berth.quay && job.craft && job.craft.phase !== 'depart',
    );
    if (relief) relief.cargo.push(...cargo);
    else this.schedule(berth, cargo, 0);
  }

  // Unlaunched cargo counts; empty ships sailing home do not.
  get pendingCargo() {
    return this.shipments.some((job) => job.craft?.phase !== 'depart');
  }

  /** When the street is clear, skip only the idle wait before the next convoy.
   * Keep the approach, ramp, crowd, and spacing between later launches intact. */
  callNext() {
    let delay = Infinity;
    for (const job of this.shipments) {
      if (job.craft?.phase === 'depart') continue;
      if (job.craft || job.delay <= 0) return;
      delay = Math.min(delay, job.delay);
    }
    if (delay < Infinity) {
      for (const job of this.shipments) if (!job.craft) job.delay -= delay;
    }
  }

  clear() {
    this.shipments.length = this.vessels.length = 0;
  }

  step(dt: number, quick: boolean, events: LandingEvents) {
    const approach = quick ? 3.6 : APPROACH_DISTANCE;
    const gap = quick ? 0.18 : 0.32;
    for (let i = 0; i < this.shipments.length; i++) {
      const job = this.shipments[i];
      let craft = job.craft;
      if (!craft) {
        job.delay -= dt;
        if (job.delay > 1e-8 || this.vessels.some((v) => v.quay === job.berth.quay)) continue;
        const { berth, cargo } = job;
        job.craft = craft = {
          quay: berth.quay,
          berth,
          phase: 'approach',
          x: berth.lip.x,
          z: berth.lip.z,
          ramp: 0,
          wake: 0.34,
          cargo,
          unloaded: 0,
          crossing: 0,
        };
        this.position(craft, approach);
        this.vessels.push(craft);
        events.inbound(craft);
      }

      job.phaseTime += dt;
      switch (craft.phase) {
        case 'approach': {
          const t = fit(job.phaseTime / (quick ? 0.93 : 2.35));
          const braking = t * (2 - t);
          this.position(craft, (1 - braking) * approach);
          craft.wake = (1 - t) * 0.92;
          if (t >= 1) {
            craft.phase = 'ramp';
            job.phaseTime = 0;
          }
          break;
        }
        case 'ramp':
          craft.ramp = ease(job.phaseTime / RAMP_TIME);
          if (job.phaseTime >= RAMP_TIME) {
            craft.phase = 'unload';
            job.phaseTime = 0;
            job.gap = gap;
            events.ramp(craft);
          }
          break;
        case 'unload': {
          job.gap -= dt;
          job.waited += dt;
          craft.crossing = job.stalled ? 0.88 : ease(1 - job.gap / gap);
          if (job.gap > 0) break;
          job.gap = gap;
          const before = craft.unloaded;
          const until = Math.min(job.cargo.length, craft.unloaded + ROW);
          while (craft.unloaded < until) {
            if (!events.unload(job.cargo[craft.unloaded], job.berth, craft.unloaded)) break;
            craft.unloaded++;
            job.waited = 0;
          }
          job.stalled = before === craft.unloaded;
          craft.crossing = job.stalled ? 0.88 : 0;
          if (job.stalled && job.waited >= (quick ? 1 : 2.5)) {
            job.waited = 0;
            if (events.divert(job.cargo.slice(craft.unloaded), job.berth))
              job.cargo.length = craft.unloaded;
          }
          if (craft.unloaded === job.cargo.length) {
            craft.phase = 'depart';
            job.phaseTime = 0;
          }
          break;
        }
        case 'depart': {
          const t = job.phaseTime;
          craft.ramp = 1 - ease(t / RAMP_TIME);
          const retreat = fit((t - RAMP_TIME) / (DEPART_TIME - RAMP_TIME));
          this.position(craft, ease(retreat) * APPROACH_DISTANCE);
          craft.wake = retreat * 0.72;
          if (t >= DEPART_TIME) {
            this.vessels.splice(this.vessels.indexOf(craft), 1);
            this.shipments.splice(i--, 1);
          }
          break;
        }
      }
    }
  }

  private position(craft: LandingCraft, extra: number) {
    const { lip, outward } = craft.berth;
    craft.x = lip.x + outward.x * (DOCK_OFFSET + extra);
    craft.z = lip.z + outward.z * (DOCK_OFFSET + extra);
  }
}
