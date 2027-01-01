import type { ScheduledMotion } from './intents';
import type { Game } from '../game';
import { t } from '../i18n';
import type { Point } from '../model';
import type { DistrictLayout, Rect, Region } from './layout';
import {
  HEADER,
  HEADER_TRANSFER,
  PAD_DISTANCE,
  pressureReach,
  pressureTransfer,
  type PressureRay,
  VALVES,
  ValveBank,
  type ValveId,
} from './valves';

const housing: Rect = [-0.5, -0.5, 1.5, 1.5];
const roads: readonly Region[] = [
  [-0.5, -13.5, 1.5, 13.5],
  [-13.5, -0.5, 13.5, 1.5],
  { center: HEADER, radius: 7.5, width: 2.5 },
];

export const SPILLWAY: DistrictLayout<'spillway'> = {
  district: 'spillway',
  properties: [
    { x: -10.5, z: 9.5, name: t('West Service House', 'Западный служебный дом') },
    { x: 10.5, z: 9.5, name: t('East Service House', 'Восточный служебный дом') },
    { x: -5.5, z: -11.5, name: t('Pump Office', 'Диспетчерская насосной') },
  ],
  solids: [{ bounds: housing }],
  taps: [
    { x: 0.5, z: 10.5 },
    { x: -10.5, z: 4.5 },
  ],
  start: { x: 0.5, z: 8.5 },
  helper: { x: 4.5, z: 10.5 },
  streets: roads,
  reservations: [
    ...roads,
    [-2.5, -6.5, 3.5, -4.5],
    [-6.5, -2.5, -4.5, 3.5],
    [5.5, -2.5, 7.5, 3.5],
    [6.5, 4.5, 9.5, 6.5],
    [-10.5, 3.5, -6.5, 5.5],
    [-0.5, 9.5, 4.5, 11.5],
    // The outer lane skirts the Receiver's spent-pad strikes.
    { center: HEADER, radius: 9.5, width: 2.5 },
  ],
};

function setting(name: string, shipped: number, unit: 'ticks' | 'tiles', max: number) {
  const step = unit === 'ticks' ? 1 : 0.1;
  return {
    kind: 'number' as const,
    name,
    unit,
    shipped,
    min: step,
    max,
    step,
    timing: 'nextCast' as const,
  };
}

export const SPILLWAY_RULES = {
  track: setting(t('Tracking', 'Наведение'), 72, 'ticks', 360),
  locked: setting(t('Locked warning', 'Предупреждение после прицеливания'), 60, 'ticks', 360),
  discharge: setting(t('Discharge', 'Сброс'), 12, 'ticks', 120),
  rest: setting(t('Header recovery', 'Перерыв между сбросами'), 336, 'ticks', 1800),
  halfWidth: setting(t('Jet half-width', 'Половина ширины струи'), 1, 'tiles', 3),
  reach: setting(t('Return range', 'Дальность отвода'), 5, 'tiles', 20),
  mechPush: setting(t('Mech displacement', 'Сдвиг меха'), 1, 'tiles', 5),
  botPush: setting(t('Bot displacement', 'Сдвиг бота'), 2, 'tiles', 5),
};

type Cycle = Game['rules']['hazard']['spillway'];
type Phase = 'track' | 'locked' | 'discharge' | 'rest';

function inside(point: Point, origin: Point, heading: Point, length: number, width: number) {
  const x = point.x - origin.x;
  const z = point.z - origin.z;
  const along = x * heading.x + z * heading.z;
  return along >= 0 && along <= length && Math.abs(x * heading.z - z * heading.x) <= width;
}

function shove(game: Game, point: Point, heading: Point, distance: number, radius: number) {
  // Game.slide tests the destination, so sweep longer impulses in short steps.
  const steps = Math.ceil(distance / 0.2);
  const dx = (heading.x * distance) / steps;
  const dz = (heading.z * distance) / steps;
  for (let i = 0; i < steps; i++) game.combat.move(point, dx, dz, radius);
}

export class Spillway {
  readonly valves = new ValveBank();
  phase: Phase = 'rest';
  remaining = 0;
  ray?: PressureRay;
  returned?: ValveId;
  continuation?: PressureRay;
  private cycle?: Cycle;
  private readonly pushed = new Set<number>();
  private hitMech = false;

  get halfWidth() {
    return this.cycle?.halfWidth ?? SPILLWAY_RULES.halfWidth.shipped;
  }

  private get travel() {
    return pressureReach(this.cycle!.discharge - this.remaining + 1);
  }

  get front() {
    if (!this.ray || this.phase !== 'discharge') return 0;
    return Math.min(this.ray.length, this.travel);
  }

  get returnFront() {
    if (!this.continuation) return 0;
    return Math.min(this.continuation.length, Math.max(0, this.travel - PAD_DISTANCE));
  }

  reset() {
    this.valves.reset();
    this.phase = 'rest';
    this.remaining = 0;
    this.cycle = undefined;
    this.clearJet();
  }

  /** Frozen wave 17 rehearsal; never reserves or spends a live valve. */
  preview(game: Game) {
    const pad = VALVES[0];
    const ray = this.valves.forecast(HEADER, pad);
    const { reach, halfWidth } = game.rules.hazard.spillway;
    return {
      ray: { ...ray, length: ray.farEdge },
      returned: pad.id,
      continuation: { heading: ray.heading, length: reach, farEdge: reach },
      halfWidth,
    };
  }

  private clearJet() {
    this.ray = this.continuation = undefined;
    this.returned = undefined;
    this.hitMech = false;
    this.pushed.clear();
  }

  beforeMove(game: Game) {
    if (this.phase === 'track' && this.remaining === 1) {
      this.ray = this.valves.lock(HEADER, game.player, this.cycle);
    }
  }

  forecast(game: Game, delay: number): ScheduledMotion {
    const cycle = this.phase === 'rest' ? game.rules.hazard.spillway : this.cycle!;
    const remaining = this.remaining || delay;
    const live = this.phase === 'discharge';
    let strike = live ? 0 : remaining;
    if (this.phase === 'rest') strike += cycle.track;
    if (this.phase === 'rest' || this.phase === 'track') strike += cycle.locked;
    const end = live ? remaining : strike + cycle.discharge;
    const ray = this.ray ?? this.valves.forecast(HEADER, game.player);
    const returned = !!this.returned || this.hitMech;
    const width = cycle.halfWidth;
    const elapsed = live ? cycle.discharge - remaining : 0;
    return {
      unsafe(x, z, radius, offset) {
        if (returned || offset < strike || offset >= end) return false;
        const dx = x - HEADER.x,
          dz = z - HEADER.z;
        const along = dx * ray.heading.x + dz * ray.heading.z;
        return (
          along >= -radius &&
          along <= Math.min(ray.length, pressureReach(elapsed + offset - strike + 1)) + radius &&
          Math.abs(dx * ray.heading.z - dz * ray.heading.x) <= width + radius
        );
      },
    };
  }

  step(game: Game) {
    this.valves.occupy(game.player);
    if (this.remaining > 1) this.remaining--;
    else this.advance(game);

    if (this.phase === 'track') {
      this.ray = this.valves.forecast(HEADER, game.player, this.cycle);
    }
    if (this.phase === 'discharge') this.resolve(game, this.cycle!);
  }

  private advance(game: Game) {
    switch (this.phase) {
      case 'rest':
        this.cycle = game.rules.hazard.spillway;
        this.phase = 'track';
        break;
      case 'track':
        this.phase = 'locked';
        break;
      case 'locked':
        this.phase = 'discharge';
        this.returned = this.valves.discharge();
        if (this.returned) {
          const ray = this.ray!;
          this.ray = { ...ray, length: ray.farEdge };
          const length = this.cycle!.reach;
          this.continuation = { heading: ray.heading, length, farEdge: length };
        }
        break;
      case 'discharge':
        this.phase = 'rest';
        this.clearJet();
        break;
    }
    this.remaining = this.cycle![this.phase];
  }

  private resolve(game: Game, cycle: Cycle) {
    if (!this.returned) {
      const ray = this.ray!;
      if (!this.hitMech && inside(game.player, HEADER, ray.heading, this.front, this.halfWidth)) {
        this.hitMech = true;
        shove(game, game.player, ray.heading, cycle.mechPush * HEADER_TRANSFER, 0.25);
      }
      return;
    }

    const length = this.returnFront;
    if (!length) return;
    const origin = VALVES[this.returned - 1];
    const jet = this.continuation!;
    for (const unit of game.enemies) {
      if (unit.hp <= 0 || unit.kind === 'drone' || unit.fixture?.controller === 'fixed') continue;
      if (this.pushed.has(unit.id) || !inside(unit, origin, jet.heading, length, this.halfWidth))
        continue;
      this.pushed.add(unit.id);
      const state = game.combat.statuses.get(unit.id);
      if (state?.floorShield && (state.shieldUntil ?? 0) > game.combatTick) {
        state.floorShield = false;
        continue;
      }
      const hull = unit.tuning ?? game.rules.enemy[unit.kind];
      shove(game, unit, jet.heading, cycle.botPush * pressureTransfer(hull.mass), hull.radius);
    }
  }
}
