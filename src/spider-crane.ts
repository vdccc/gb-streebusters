import { rustSlow, rustStrength } from './corrosion';
import type { Coupling, CranePartId } from './expansion/receiver';
import type { Game } from './game';
import { CORROSION_SOFTEN } from './hardness';
import { t } from './i18n';
import type { Deployable, Objective, Point } from './model';
import { openDistance } from './threats';

const TICK_SECONDS = 1 / 60;
const RUST_RANKS = 4;

function ticks(name: string, shipped: number) {
  return {
    kind: 'number',
    name,
    unit: 'ticks',
    shipped,
    min: 1,
    max: 1800,
    step: 1,
    timing: 'nextCast',
  } as const;
}

function damage(name: string, shipped: number) {
  return {
    kind: 'number',
    name,
    unit: 'HP',
    shipped,
    min: 0,
    max: 1000,
    step: 0.1,
    timing: 'nextCast',
  } as const;
}

export const SPIDER_CRANE_RULES = {
  hp: {
    ...damage(t('Crane part health', 'Прочность узла крана'), 72.6),
    min: 0.1,
    timing: 'nextSpawn' as const,
  },
  ready: ticks(t('Crane ready', 'Кран замирает'), 45),
  straightWarn: ticks(t('Straight windup', 'Замах прямого удара'), 48),
  straightStrike: ticks(t('Straight slam', 'Прямой удар'), 14),
  sweepWarn: ticks(t('Sweep windup', 'Замах размаха'), 60),
  sweepStrike: ticks(t('Sweep', 'Размах'), 24),
  exposed: ticks(t('Weak point open', 'Слабое место открыто'), 210),
  stagger: ticks(t('Stagger', 'Оглушение'), 90),
  straightHit: damage(t('Straight slam damage', 'Урон прямого удара'), 18),
  sweepHit: damage(t('Sweep damage', 'Урон размаха'), 14),
  straightBuild: damage(t('Straight structure damage', 'Урон строению от удара'), 55),
  sweepBuild: damage(t('Sweep structure damage', 'Урон строению от размаха'), 40),
  straightProperty: damage(t('Straight property damage', 'Урон зданию от удара'), 8),
  sweepProperty: damage(t('Sweep property damage', 'Урон зданию от размаха'), 6),
};

export type SpiderCranePhase =
  | 'ready'
  | 'straightWarn'
  | 'straightStrike'
  | 'sweepWarn'
  | 'sweepStrike'
  | 'exposed'
  | 'stagger'
  | 'shutdown';
export type CraneAttack = 'straight' | 'sweep';

export const CRANE_ORIGIN = { x: 0.5, z: 0.5 } as const;
export const CRANE_PART_RADIUS = 0.68;
export const CRANE_BLOCK_START = 2.15;
export const STRAIGHT_REACH = 12.5;
export const STRAIGHT_HALF_WIDTH = 1.15;
export const SWEEP_REACH = 6.5;
export const SWEEP_HALF_ANGLE = 1.15;
export const SWEEP_PUSH = 1.15;

const PART_OFFSETS: Record<CranePartId, Point> = {
  1: { x: 0, z: 1.65 },
  2: { x: -1.65, z: 0 },
  3: { x: 1.65, z: 0 },
};
const PART_NAMES: Record<CranePartId, readonly [string, string]> = {
  1: ['Cargo winch', 'Грузовая лебёдка'],
  2: ['Boom hinge', 'Шарнир стрелы'],
  3: ['Power core', 'Силовой сердечник'],
};
const LOT_SAMPLES = [-1.35, -0.68, 0, 0.68, 1.35];
const TILE_CLEAR = 1e-6;

export function cranePartName(id: CranePartId) {
  return t(...PART_NAMES[id]);
}

export function cranePartPoint(id: CranePartId): Point {
  const offset = PART_OFFSETS[id];
  return { x: CRANE_ORIGIN.x + offset.x, z: CRANE_ORIGIN.z + offset.z };
}

function angleDelta(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** A fixed-legged tower crane whose slewing boom swings a cargo block as a mace. */
export class SpiderCrane {
  readonly x = CRANE_ORIGIN.x;
  readonly z = CRANE_ORIGIN.z;
  readonly couplings: readonly Coupling[];
  readonly breakOrder: CranePartId[] = [];
  phase: SpiderCranePhase = 'ready';
  ageTicks = 0;
  remaining: number;
  yaw = 0;
  attack: CraneAttack = 'straight';
  exposedPart?: CranePartId;
  heading: Point = { x: 0, z: 1 };

  private rules: Game['rules']['boss']['crane'];
  private lastAttack?: CraneAttack;
  private struckMech = false;
  private struckBuilds = new Set<Deployable>();
  private struckLots = new Set<number>();

  constructor(private readonly game: Game) {
    this.rules = game.rules.boss.crane;
    this.remaining = this.rules.ready;
    const hp = this.rules.hp;
    this.couplings = ([1, 2, 3] as const).map((id) => ({
      id,
      hp,
      maxHp: hp,
      radius: CRANE_PART_RADIUS,
      wet: 0 as const,
      corrosion: 0,
      rustHold: 0,
      rustStunned: false,
      rustRank: 0,
      stun: 0,
      ...cranePartPoint(id),
    }));
  }

  get done() {
    return this.phase === 'shutdown';
  }

  get active(): Coupling | undefined {
    if (this.phase !== 'exposed' || !this.exposedPart) return undefined;
    const face = this.couplings[this.exposedPart - 1];
    return face.hp > 0 ? face : undefined;
  }

  get winding() {
    return this.phase === 'straightWarn' || this.phase === 'sweepWarn';
  }

  get enraged() {
    return this.couplings[0].hp <= 0 && this.couplings[1].hp <= 0 && this.couplings[2].hp > 0;
  }

  /** Strongest active corrosion slow among the live parts, 0..0.48. */
  get actionSlow() {
    let slow = 0;
    for (const face of this.couplings) {
      if (face.hp <= 0) continue;
      const strength = Math.min(1, Math.max(0, rustStrength(face.corrosion ?? 0)));
      if (strength <= 0) continue;
      const rank = Math.min(
        RUST_RANKS,
        Math.max(1, Math.floor(face.rustRank || this.game.survivors.rank.rust || 1)),
      );
      slow = Math.max(slow, rustSlow(rank) * strength);
    }
    return slow;
  }

  get stunned() {
    return this.couplings.some((face) => face.hp > 0 && (face.stun ?? 0) > 0);
  }

  /** Damage multiplier from corrosion, matching the hull softening share. */
  static damageScale(corrosion = 0) {
    return 1 + CORROSION_SOFTEN * Math.min(1, Math.max(0, rustStrength(corrosion)));
  }

  get progress() {
    if (this.phase === 'shutdown') return 1;
    const duration = this.rules[this.phase];
    return Math.min(1, Math.max(0, (duration - this.remaining) / duration));
  }

  /** Current angular offset of the swinging cargo block during a sweep. */
  get sweepOffset() {
    if (this.phase === 'sweepStrike') return -SWEEP_HALF_ANGLE + 2 * SWEEP_HALF_ANGLE * this.progress;
    if (this.phase === 'sweepWarn' || this.phase === 'exposed') return -SWEEP_HALF_ANGLE;
    return 0;
  }

  get straightReach() {
    return STRAIGHT_REACH;
  }

  get sweepReach() {
    return SWEEP_REACH;
  }

  private angleTo(point: Point) {
    return Math.atan2(point.x - this.x, point.z - this.z);
  }

  private markProperty() {
    const lots = this.game.map.objectives;
    for (let i = 0; i < lots.length; i++) {
      if (lots[i].hp <= 0) continue;
      if (this.phase === 'sweepWarn' || this.phase === 'sweepStrike') {
        if (this.hitsLotSweep(lots[i])) return i;
      } else if (this.phase === 'straightWarn' || this.phase === 'straightStrike') {
        if (this.hitsLotStraight(lots[i], 0.35)) return i;
      }
    }
    return -1;
  }

  /** First property currently inside the announced attack, for HUD warning outlines. */
  threatenedProperty() {
    if (this.phase !== 'straightWarn' && this.phase !== 'straightStrike') {
      if (this.phase !== 'sweepWarn' && this.phase !== 'sweepStrike') return -1;
    }
    return this.markProperty();
  }

  private enter(phase: SpiderCranePhase): void {
    this.rules = this.game.rules.boss.crane;
    this.phase = phase;
    this.remaining = phase === 'shutdown' ? 0 : this.rules[phase];
    this.struckMech = false;
    this.struckBuilds.clear();
    this.struckLots.clear();
    if (phase === 'straightWarn' || phase === 'sweepWarn') {
      this.lastAttack = this.attack;
      const bearing = this.angleTo(this.game.player);
      const dx = Math.sin(bearing);
      const dz = Math.cos(bearing);
      this.heading = { x: dx, z: dz };
      this.yaw = bearing;
      this.game.signal('hoist', this);
    } else if (phase === 'straightStrike') {
      this.game.signal('crash', this);
    } else if (phase === 'sweepStrike') {
      this.game.signal('skid', this);
    } else if (phase === 'exposed') {
      this.exposedPart = this.pickExposed(this.attack);
      if (!this.exposedPart) {
        this.enter('shutdown');
        return;
      }
      this.game.signal('latch', this.active ?? this);
    } else if (phase === 'stagger') {
      this.exposedPart = undefined;
    } else if (phase === 'shutdown') {
      this.exposedPart = undefined;
      this.game.signal('crash', this);
    }
    this.game.observe?.emit(
      'receiver',
      this.exposedPart ?? 'receiver',
      { kind: 'phase', phase, wave: this.game.wave },
      'receiver',
    );
  }

  private pickExposed(attack: CraneAttack): CranePartId | undefined {
    const primary: CranePartId = attack === 'straight' ? 1 : 2;
    const other: CranePartId = primary === 1 ? 2 : 1;
    if (this.couplings[primary - 1].hp > 0) return primary;
    if (this.couplings[other - 1].hp > 0) return other;
    if (this.couplings[2].hp > 0) return 3;
    return undefined;
  }

  private chooseAttack(): SpiderCranePhase {
    this.attack = this.lastAttack === 'straight' ? 'sweep' : 'straight';
    return this.attack === 'straight' ? 'straightWarn' : 'sweepWarn';
  }

  private advance(): SpiderCranePhase {
    switch (this.phase) {
      case 'ready':
      case 'exposed':
      case 'stagger':
        return this.chooseAttack();
      case 'straightWarn':
        return 'straightStrike';
      case 'sweepWarn':
        return 'sweepStrike';
      case 'straightStrike':
      case 'sweepStrike':
        return 'exposed';
      case 'shutdown':
        return 'shutdown';
    }
  }

  /** Leave the last tick of an opening targetable through the entire Fight step. */
  beforeMove() {
    if (this.done) return;
    if (!this.ageTicks) {
      this.rules = this.game.rules.boss.crane;
      this.enter('ready');
    } else if (!this.remaining && !this.stunned) this.enter(this.advance());
  }

  private tickStatus(dt: number) {
    for (const face of this.couplings) {
      if (face.hp <= 0) {
        face.stun = 0;
        continue;
      }
      if ((face.stun ?? 0) > 0) {
        const left = (face.stun ?? 0) - dt;
        face.stun = left <= 1e-6 ? 0 : left;
      }
      if ((face.rustHold ?? 0) > 0) face.rustHold = Math.max(0, (face.rustHold ?? 0) - dt);
      else if ((face.corrosion ?? 0) > 0) {
        face.corrosion = Math.max(0, (face.corrosion ?? 0) - dt);
        if (!face.corrosion) face.rustStunned = false;
      }
    }
  }

  step() {
    if (this.done) return;
    const stunned = this.stunned;
    this.tickStatus(TICK_SECONDS);
    this.ageTicks++;
    if (stunned) return;
    if (this.phase === 'straightStrike') this.strikeStraight();
    else if (this.phase === 'sweepStrike') this.strikeSweep();
    const tick = this.remaining - (1 - this.actionSlow);
    this.remaining = tick <= 1e-9 ? 0 : tick;
  }

  private laneX(x: number, z: number) {
    const dx = x - this.x;
    const dz = z - this.z;
    return {
      along: dx * this.heading.x + dz * this.heading.z,
      lateral: Math.abs(dx * this.heading.z - dz * this.heading.x),
    };
  }

  private clearPath(along: number) {
    if (along <= CRANE_BLOCK_START) return true;
    const span = along - CRANE_BLOCK_START;
    const startX = this.x + this.heading.x * CRANE_BLOCK_START;
    const startZ = this.z + this.heading.z * CRANE_BLOCK_START;
    return (
      openDistance(this.game.blocked, startX, startZ, this.heading.x, this.heading.z, span) >=
      span - TILE_CLEAR
    );
  }

  private inStraight(point: Point, radius: number, clip: boolean) {
    const { along, lateral } = this.laneX(point.x, point.z);
    if (along < 0 || along > STRAIGHT_REACH + radius) return false;
    if (lateral > STRAIGHT_HALF_WIDTH + radius) return false;
    return !clip || this.clearPath(along);
  }

  private hitsLotStraight(lot: Objective, radius: number) {
    for (const ox of LOT_SAMPLES) {
      for (const oz of LOT_SAMPLES) {
        if (this.inStraight({ x: lot.x + ox, z: lot.z + oz }, radius, false)) return true;
      }
    }
    return false;
  }

  private sweepSlice() {
    const step = (2 * SWEEP_HALF_ANGLE) / this.rules.sweepStrike;
    return step / 2 + 0.24;
  }

  private inSweepSlice(point: Point, radius: number, clip: boolean) {
    const dx = point.x - this.x;
    const dz = point.z - this.z;
    const gap = Math.hypot(dx, dz);
    if (gap > SWEEP_REACH + radius) return false;
    if (clip && !this.clearPath(gap)) return false;
    if (gap < 0.2) return true;
    const relative = angleDelta(Math.atan2(dx, dz) - this.yaw);
    const angle = this.sweepOffset;
    const tolerance = this.sweepSlice() + radius / gap;
    return Math.abs(angleDelta(relative - angle)) <= tolerance;
  }

  private hitsLotSweep(lot: Objective) {
    for (const ox of LOT_SAMPLES) {
      for (const oz of LOT_SAMPLES) {
        if (this.inSweepSlice({ x: lot.x + ox, z: lot.z + oz }, 0.35, false)) return true;
      }
    }
    return false;
  }

  private strikeStraight() {
    const { player, deployables, map } = this.game;
    if (!this.struckMech && this.inStraight(player, 0.28, true)) {
      this.struckMech = true;
      this.game.damageMech(this.rules.straightHit, 'crane');
    }
    for (let i = deployables.length - 1; i >= 0; i--) {
      const item = deployables[i];
      if (this.struckBuilds.has(item) || !this.inStraight(item, 0.35, false)) continue;
      this.struckBuilds.add(item);
      this.game.damageBuild(item, this.rules.straightBuild);
    }
    for (let i = 0; i < map.objectives.length; i++) {
      const lot = map.objectives[i];
      if (lot.hp <= 0 || this.struckLots.has(i) || !this.hitsLotStraight(lot, 0.35)) continue;
      this.struckLots.add(i);
      this.game.damageObjective(i, this.rules.straightProperty);
    }
  }

  private strikeSweep() {
    const { player, deployables, map } = this.game;
    if (!this.struckMech && this.inSweepSlice(player, 0.3, true)) {
      this.struckMech = true;
      this.game.damageMech(this.rules.sweepHit, 'crane');
      const dx = player.x - this.x;
      const dz = player.z - this.z;
      const gap = Math.hypot(dx, dz) || 1;
      const ux = dx / gap;
      const uz = dz / gap;
      const steps = Math.ceil(SWEEP_PUSH / 0.18);
      for (let i = 0; i < steps; i++) {
        this.game.slide(player, (ux * SWEEP_PUSH) / steps, (uz * SWEEP_PUSH) / steps, 0.25);
      }
    }
    for (let i = deployables.length - 1; i >= 0; i--) {
      const item = deployables[i];
      if (this.struckBuilds.has(item) || !this.inSweepSlice(item, 0.35, false)) continue;
      this.struckBuilds.add(item);
      this.game.damageBuild(item, this.rules.sweepBuild);
    }
    for (let i = 0; i < map.objectives.length; i++) {
      const lot = map.objectives[i];
      if (lot.hp <= 0 || this.struckLots.has(i) || !this.hitsLotSweep(lot)) continue;
      this.struckLots.add(i);
      this.game.damageObjective(i, this.rules.sweepProperty);
    }
  }

  /** Only the hit adapter calls this after clipping against solids and range. */
  damage(face: Coupling, amount: number) {
    if (face !== this.active || amount <= 0) return 0;
    const before = face.hp;
    const taken = amount * SpiderCrane.damageScale(face.corrosion);
    // Avoid a phantom final contact from accumulated fractional Needle damage.
    face.hp = before - taken < 1e-9 ? 0 : before - taken;
    if (!face.hp) {
      this.breakOrder.push(face.id);
      this.game.signal('crash', face);
      this.game.signal('splash', face, 1.4);
      if (this.breakOrder.length === this.couplings.length) this.enter('shutdown');
      else this.enter('stagger');
    }
    return before - face.hp;
  }
}
