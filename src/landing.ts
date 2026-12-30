import { language, t } from './i18n';
import { districtRadius, rimRadius } from './island';
import type { GameView, District, EnemyKind, Point, Surrounding } from './model';
import type { ExtraDistrict } from './progression';

export const BEARINGS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Bearing = (typeof BEARINGS)[number];
export const bearingName: Record<Bearing, string> = {
  N: t('North', 'Север'),
  NE: t('Northeast', 'Северо-восток'),
  E: t('East', 'Восток'),
  SE: t('Southeast', 'Юго-восток'),
  S: t('South', 'Юг'),
  SW: t('Southwest', 'Юго-запад'),
  W: t('West', 'Запад'),
  NW: t('Northwest', 'Северо-запад'),
};

const compass: Record<Bearing, string> = {
  N: 'С',
  NE: 'СВ',
  E: 'В',
  SE: 'ЮВ',
  S: 'Ю',
  SW: 'ЮЗ',
  W: 'З',
  NW: 'СЗ',
};

export function bearingLabel(bearing: Bearing) {
  return language === 'ru' ? compass[bearing] : bearing;
}

const arrivals: readonly (readonly [Bearing, Bearing])[] = [
  ['W', 'NE'],
  ['NW', 'E'],
  ['W', 'E'],
  ['N', 'SW'],
  ['NE', 'W'],
  ['N', 'S'],
  ['E', 'NW'],
  ['SW', 'N'],
  ['NW', 'SE'],
];
const routes = arrivals.map((pair) => [...pair, ...BEARINGS.filter((b) => !pair.includes(b))]);

export function bearingFor(wave: number, trip: number): Bearing {
  const route = routes[wave - 11];
  if (route) return route[trip % route.length];
  return BEARINGS[(4 + 2 * (wave - 1) + 3 * trip) % BEARINGS.length];
}

export type Transport = 'ship' | 'carrier' | 'catapult';
export type Cargo = { kind: EnemyKind; escort: boolean; roller?: boolean };
export type LandingPhase = 'approach' | 'ramp' | 'unload' | 'depart';

export interface Berth {
  transport: Transport;
  bearing: Bearing;
  apron: Point;
  lip: Point;
  outward: Point;
  yaw: number;
  /** Center, left, right as seen facing inland. */
  files: readonly [readonly Point[], readonly Point[], readonly Point[]];
}

export interface LandingCraft {
  transport: Transport;
  progress: number;
  bearing: Bearing;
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
  adjusted?: boolean;
  boss: boolean;
  diversion: boolean;
  delay: number;
  minimumTick: number;
  berth: Berth;
  cargo: Cargo[];
  craft: LandingCraft | null;
  phaseTime: number;
  gap: number;
  waited: number;
  stalled: boolean;
}

export const CRAFT_LIMIT = 2;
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

function landingFile(start: Point, dx: number, dz: number): readonly Point[] {
  const file = [start];
  let { x, z } = start;
  // All three diagonal files turn on the same step, keeping their cells disjoint.
  for (let step = 0; step < 3; step++) {
    if (dx && (!dz || step % 2 === 0)) x -= dx;
    else z -= dz;
    file.push({ x, z });
  }
  return file;
}

export function berthFor(
  district: District | ExtraDistrict,
  bearing: Bearing,
  surrounding: Surrounding = 'island',
): Berth {
  const dx = bearing.includes('E') ? 1 : bearing.includes('W') ? -1 : 0;
  const dz = bearing.includes('S') ? 1 : bearing.includes('N') ? -1 : 0;
  const diagonal = dx !== 0 && dz !== 0;
  const scale = diagonal ? Math.SQRT1_2 : 1;
  const outward = { x: dx * scale, z: dz * scale };
  const radius = districtRadius(district) - 2.5;
  const offset = diagonal ? Math.floor(radius * scale) + 0.5 : radius;
  const apron = { x: dx ? dx * offset : 0.5, z: dz ? dz * offset : -0.5 };
  const rim = rimRadius(Math.atan2(dz, dx), district);
  const lip = { x: dx ? outward.x * rim : apron.x, z: dz ? outward.z * rim : apron.z };

  const center = landingFile(apron, dx, dz);
  const left = landingFile({ x: apron.x - dz, z: apron.z + dx }, dx, dz);
  const right = landingFile({ x: apron.x + dz, z: apron.z - dx }, dx, dz);
  return {
    transport: surrounding === 'island' ? 'ship' : diagonal ? 'catapult' : 'carrier',
    bearing,
    apron,
    lip,
    outward,
    yaw: Math.atan2(-outward.x, -outward.z),
    files: [center, left, right],
  };
}

interface LandingEvents {
  inbound(craft: LandingCraft): void;
  ramp(craft: LandingCraft): void;
  admit?(cargo: Cargo): boolean;
  unload(cargo: Cargo, berth: Berth, seat: number): boolean;
  divert(cargo: Cargo[], berth: Berth): boolean;
}

/** Samples last-second combat outcomes. Only an unlaunched regular manifest can move. */
class ConvoyPace {
  private elapsed = 0;
  private second = 1;
  private hp = 0;
  private disabled = 0;
  private readonly properties: number[] = [];
  private phase: 'build' | 'peak' | 'fade' | 'recovery' = 'build';
  private remaining = 0;
  launched = 0;

  constructor(
    private readonly game: GameView,
    private readonly duration: number,
  ) {
    this.snapshot();
  }

  private snapshot() {
    const { map, player, disabled } = this.game;
    this.hp = player.hp;
    this.disabled = disabled;
    for (let i = 0; i < map.objectives.length; i++) this.properties[i] = map.objectives[i].hp;
  }

  step(dt: number, jobs: readonly Shipment[]) {
    this.elapsed += dt;
    while (this.elapsed + 1e-8 >= this.second) {
      this.second++;
      if (this.launched >= 2) this.sample(jobs);
      this.snapshot();
    }
  }

  private sample(jobs: readonly Shipment[]) {
    if (this.phase !== 'build') {
      if (--this.remaining > 0) return;
      if (this.phase === 'peak') {
        this.phase = 'fade';
        this.remaining = 1;
      } else if (this.phase === 'fade') {
        this.phase = 'recovery';
        this.remaining = 4;
        this.shift(jobs, 1.5);
      } else this.phase = 'build';
      return;
    }
    const { player, map, enemies, disabled } = this.game;
    let close = 0,
      damaged = 0;
    for (const unit of enemies) {
      if (unit.hp > 0 && (unit.x - player.x) ** 2 + (unit.z - player.z) ** 2 <= 36) close++;
    }
    for (let i = 0; i < map.objectives.length; i++) {
      const hp = map.objectives[i].hp;
      if (hp > 0 && hp < this.properties[i]) damaged++;
    }
    const loss = this.hp - player.hp;
    if (close >= 10 || loss >= 10 || damaged >= 2 || (close >= 5 && player.water < player.tank * 0.15)) {
      this.phase = 'peak';
      this.remaining = 2;
    } else if (close <= 3 && loss <= 0 && !damaged && disabled - this.disabled >= 4)
      this.shift(jobs, -1);
  }

  private shift(jobs: readonly Shipment[], delta: number) {
    let prior = 0;
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      if (job.craft || job.diversion) continue;
      if (job.delay <= 1e-8 || job.boss) {
        prior = Math.max(prior, job.delay);
        continue;
      }
      if (job.adjusted) return;
      let latest = this.duration * 0.75 - this.elapsed - 2.35;
      for (let j = i + 1; j < jobs.length; j++) {
        const next = jobs[j];
        if (!next.craft && !next.diversion) {
          latest = Math.min(latest, next.delay);
          break;
        }
      }
      if (delta > 0 && job.delay >= latest) return;
      job.delay = Math.max(prior, Math.min(job.delay + delta, latest));
      job.adjusted = true;
      return;
    }
  }
}

/** Bills of lading are part of the wave queue. Each seat either clears the ramp,
 * or moves to another ship if the pier is blocked. Never spawn aboard,
 * in the water, or twice. Timers advance only with the combat simulation. */
export class LandingFleet {
  readonly vessels: LandingCraft[] = [];
  private readonly shipments: Shipment[] = [];

  private pace?: ConvoyPace;
  private readonly held: { berth: Berth; cargo: Cargo[] }[] = [];
  private elapsed = 0;
  private absolute = false;

  begin(game: GameView, duration: number, fixed = false) {
    this.absolute = fixed || (!game.call && game.wave >= 11 && game.short);
    if (!fixed && !game.short && !game.call && game.wave >= 2 && game.wave <= 19)
      this.pace = new ConvoyPace(game, duration);
  }

  schedule(berth: Berth, cargo: readonly Cargo[], delay: number, diversion = false, minimumTick = 0) {
    if (!cargo.length) return;
    this.shipments.push({
      berth,
      cargo: cargo.slice(),
      diversion,
      boss: cargo.some(({ kind }) => kind === 'permit' || kind === 'fund' || kind === 'market'),
      delay,
      minimumTick,
      craft: null,
      phaseTime: 0,
      gap: 0,
      waited: 0,
      stalled: false,
    });
  }

  redirect(berth: Berth, cargo: Cargo[]) {
    // Both blocked ships may request the same relief while still occupying the fleet slots.
    let relief: Shipment | undefined;
    for (const job of this.shipments) {
      if (job.berth.bearing !== berth.bearing || job.craft?.phase === 'depart') continue;
      if (job.craft) {
        relief = job;
        break;
      }
      if (job.delay <= 0) relief ??= job;
    }
    if (relief) relief.cargo.push(...cargo);
    else this.schedule(berth, cargo, 0, true);
  }

  // Unlaunched cargo counts; empty ships sailing home do not.
  get pendingCargo() {
    return this.held.length > 0 || this.shipments.some((job) => job.craft?.phase !== 'depart');
  }

  /** When the street is clear, skip only the idle wait before the next convoy.
   * Keep the approach, ramp, crowd, and spacing between later launches intact. */
  callNext() {
    if (this.absolute) return;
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
    this.pace = undefined;
    this.held.length = 0;
    this.elapsed = 0;
    this.absolute = false;
    this.shipments.length = this.vessels.length = 0;
  }

  step(dt: number, quick: boolean, events: LandingEvents) {
    if (this.held.length) this.retryHeld(events);
    const tick = Math.round(this.elapsed * 60);
    this.elapsed += dt;
    const approach = quick ? 3.6 : APPROACH_DISTANCE;
    const gap = quick ? 0.18 : 0.32;
    let queued = false;
    for (let i = 0; i < this.shipments.length; i++) {
      const job = this.shipments[i];
      let craft = job.craft;
      if (!craft) {
        job.delay -= dt;
        if (job.delay > 1e-8 || tick < job.minimumTick || queued) continue;
        const { berth } = job;
        // A retiring hull still occupies both its berth and a fleet slot.
        if (
          this.vessels.length >= CRAFT_LIMIT ||
          this.vessels.some((v) => v.bearing === berth.bearing)
        ) {
          queued = true;
          continue;
        }
        craft = this.launch(job, approach);
        if (this.pace && !job.diversion) this.pace.launched++;
        events.inbound(craft);
      }

      job.phaseTime += dt;
      switch (craft.phase) {
        case 'approach': {
          const t = fit(job.phaseTime / (quick ? 0.93 : 2.35));
          craft.progress = t;
          const braking = t * (2 - t);
          this.position(craft, (1 - braking) * approach);
          craft.wake = (1 - t) * 0.92;
          if (t < 1) break;
          craft.phase = 'ramp';
          job.phaseTime = 0;
          break;
        }
        case 'ramp':
          craft.ramp = ease(job.phaseTime / RAMP_TIME);
          if (job.phaseTime < RAMP_TIME) break;
          craft.phase = 'unload';
          job.phaseTime = 0;
          job.gap = gap;
          events.ramp(craft);
          break;
        case 'unload': {
          job.gap -= dt;
          job.waited += dt;
          craft.crossing = job.stalled ? 0.88 : ease(1 - job.gap / gap);
          if (job.gap > 0) break;
          job.gap = gap;
          this.releaseRow(job, craft, events, quick);
          break;
        }
        case 'depart': {
          const t = job.phaseTime;
          craft.progress = fit(t / DEPART_TIME);
          craft.ramp = 1 - ease(t / RAMP_TIME);
          const retreat = fit((t - RAMP_TIME) / (DEPART_TIME - RAMP_TIME));
          this.position(craft, ease(retreat) * APPROACH_DISTANCE);
          craft.wake = retreat * 0.72;
          if (t < DEPART_TIME) break;
          this.vessels.splice(this.vessels.indexOf(craft), 1);
          this.shipments.splice(i--, 1);
          break;
        }
      }
    }
    this.pace?.step(dt, this.shipments);
  }

  private launch(job: Shipment, approach: number) {
    const { berth, cargo } = job;
    const craft: LandingCraft = {
      progress: 0,
      transport: berth.transport,
      bearing: berth.bearing,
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
    job.craft = craft;
    return craft;
  }

  private retryHeld(events: LandingEvents) {
    for (let i = 0; i < this.held.length; i++) {
      const { cargo, berth } = this.held[i];
      if (events.admit && !events.admit(cargo[0])) continue;
      this.held.splice(i, 1);
      this.redirect(berth, cargo);
      return;
    }
  }

  private releaseRow(job: Shipment, craft: LandingCraft, events: LandingEvents, quick: boolean) {
    const before = craft.unloaded;
    const until = Math.min(job.cargo.length, before + ROW);
    while (craft.unloaded < until && craft.unloaded < job.cargo.length) {
      const seat = job.cargo[craft.unloaded];
      if (!seat.escort && events.admit && !events.admit(seat)) {
        let end = craft.unloaded + 1;
        while (job.cargo[end]?.escort) end++;
        const cargo = job.cargo.splice(craft.unloaded, end - craft.unloaded);
        this.held.push({ berth: job.berth, cargo });
        continue;
      }
      if (!events.unload(job.cargo[craft.unloaded], job.berth, craft.unloaded)) break;
      craft.unloaded++;
      job.waited = 0;
    }

    job.stalled = before === craft.unloaded;
    craft.crossing = job.stalled ? 0.88 : 0;
    if (job.stalled && job.waited >= (quick ? 1 : 2.5)) {
      job.waited = 0;
      if (events.divert(job.cargo.slice(craft.unloaded), job.berth)) job.cargo.length = craft.unloaded;
    }
    if (craft.unloaded === job.cargo.length) {
      craft.phase = 'depart';
      craft.progress = 0;
      job.phaseTime = 0;
    }
  }

  private position(craft: LandingCraft, extra: number) {
    const { lip, outward } = craft.berth;
    craft.x = lip.x + outward.x * (DOCK_OFFSET + extra);
    craft.z = lip.z + outward.z * (DOCK_OFFSET + extra);
  }
}
