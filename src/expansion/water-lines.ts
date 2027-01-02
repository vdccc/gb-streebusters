import { ABRASION_LEVELS } from '../abrasion';
import {
  FULL_RUST,
  GRIND_RATE,
  GRIND_WINDOW,
  RUST_GATES,
  RUST_HOLD,
  RUST_STUN,
  isFullyRusted,
} from '../corrosion';
import { impulse } from '../flight';
import { DEPTH, WIDTH, cellAt, hullEntry } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { SOAK_BURST_SECONDS } from '../soak';
import { knob, type Family, type Frame, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';
import { sweepWater, type WaterTarget as Target } from './water-flight';

type Id = 'W01' | 'W02' | 'W03';
const MASS = { W01: 0.02, W02: 0.023 } as const;
const EXPOSURE_PER_TICK = 1 / 60;
// Effective reach of a stock Needle: 7.6 tiles × 1.24 reach multiplier.
const NEEDLE_REACH = 9.42;
type Settings = CombatContext['rules']['mechanic'];
type BossTarget = CombatContext['bossTargets'][number];

function launch(cost: number, interval: number, damage: number, width: number, speed = 44) {
  return {
    cost: knob(t('Launch cost', 'Расход на выстрел'), 'L', cost, 0, 100, 0.5),
    interval: knob(t('Launch interval', 'Интервал выстрелов'), 'ticks', interval, 1),
    damage: knob(t('Direct damage', 'Прямой урон'), 'HP', damage, 0, 100),
    speed: knob(t('Front speed', 'Скорость струи'), 'tiles/s', speed, 1, 100),
    width: knob(t('Front radius', 'Радиус струи'), 'tiles', width, 0.05, 2, 0.05),
  };
}

function strip(span: number, lifetime: number) {
  return {
    span: knob(t('Wall span', 'Длина стены'), 'tiles', span, 0.5, 16, 0.5),
    lifetime: knob(t('Wall lifetime', 'Время жизни стены'), 'ticks', lifetime, 1),
  };
}

export const entries = {
  W01: {
    label: t('Foam Loom', 'Пенная завеса'),
    description: t(
      'Launch a big foam bubble. On impact or at the end of its range it spreads a thick wall across the road for 5 s. Bots in the foam are slowed and soaked.',
      'Запустите большой пенный пузырь. При попадании или в конце дальности он оставляет поперёк дороги толстую стену пены на 5 с. Попавшие в пену боты замедляются и намокают.',
    ),
    tuning: {
      ...launch(8, 48, 26, 0.4),
      ...strip(12, 300),
      thickness: knob(t('Wall thickness', 'Толщина стены'), 'tiles', 0.75, 0.25, 2, 0.05),
      reach: knob(t('Range', 'Дальность'), 'tiles', NEEDLE_REACH, 1, 20, 0.01),
      growth: knob(t('Spread time', 'Время растекания'), 'ticks', 36, 0, 120),
      slow: knob(t('Speed loss', 'Снижение скорости'), '%', 50, 0, 100),
      duration: knob(t('Slow duration', 'Длительность замедления'), 'ticks', 36, 1),
      limit: knob(t('Active walls', 'Активные стены'), 'walls', 8, 1, 16),
    },
    behavior: { create: (): Mechanic => new FoamLoom() },
  },
  W02: {
    label: t('Washboard', 'Стиральная доска'),
    description: t(
      'A floor jet hits the first target and leaves up to three ridges. Each kicks one bot toward your strafe at launch, or right if stationary.',
      'Струя бьёт по первой цели и оставляет до трёх гребней. Каждый сдвигает одного бота в сторону вашего шага при выстреле. Стоите на месте — толкнёт вправо.',
    ),
    tuning: {
      ...launch(9, 54, 27, 0.35),
      ...strip(2, 90),
      reach: knob(t('Range', 'Дальность'), 'tiles', 10.5, 1, 20, 0.5),
      count: knob(t('Ridges', 'Гребни'), 'lines', 3, 1, 10),
      spacing: knob(t('Ridge spacing', 'Шаг гребней'), 'tiles', 2, 0.25, 4, 0.25),
      ridgeDamage: knob(t('Ridge damage', 'Урон гребня'), 'HP', 6, 0, 100),
      kick: knob(t('Lateral kick', 'Боковой толчок'), 'tiles', 0.8, 0, 3, 0.1),
    },
    behavior: { create: (): Mechanic => new Washboard() },
  },
  W03: {
    label: t('Baller', 'Катающий мяч'),
    description: t(
      'Roll a big water ball that grows as it travels. It captures light bots and shoves heavy ones, then bursts at the end of its range, scattering everything it caught for a little damage.',
      'Запустите большой водяной шар, который растёт по пути. Он подхватывает лёгких ботов и отталкивает тяжёлых, а в конце дальности лопается, разбрасывая задетых ботов и нанося немного урона.',
    ),
    tuning: {
      ...launch(11, 72, 10, 0.6, 24),
      damage: knob(t('Burst damage', 'Урон при разрыве'), 'HP', 10, 0, 100),
      reach: knob(t('Range', 'Дальность'), 'tiles', NEEDLE_REACH, 1, 20, 0.01),
      grow: knob(t('Growth at full range', 'Прирост радиуса'), 'tiles', 0.7, 0, 3, 0.05),
      capture: knob(t('Capture mass', 'Масса захвата'), '×', 1.5, 0.1, 10, 0.1),
      push: knob(t('Push margin', 'Запас толчка'), 'tiles', 0.15, 0, 1, 0.05),
      throw: knob(t('Throw speed', 'Скорость броска'), 'tiles/s', 7, 0, 30, 0.5),
    },
    behavior: { create: (): Mechanic => new Baller() },
  },
} satisfies Family<Id>;

function offset(origin: Point, aim: Point, distance: number) {
  return { x: origin.x + aim.x * distance, z: origin.z + aim.z * distance };
}

// A swept disk enters either an end cap or one of the two straight sides.
function crossing(mark: Footprint, start: Point, end: Point, radius: number) {
  const dx = end.x - start.x,
    dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  if (!length) return touching(mark, end, radius) ? 0 : Infinity;
  const ux = dx / length,
    uz = dz / length;
  const ax = mark.x - start.x,
    az = mark.z - start.z;
  const bx = mark.end.x - start.x,
    bz = mark.end.z - start.z;
  const cap = Math.min(hullEntry(ax, az, ux, uz, radius), hullEntry(bx, bz, ux, uz, radius));
  const width = Math.hypot(bx - ax, bz - az);
  if (!width) return cap / length;
  const x = (bx - ax) / width,
    z = (bz - az) / width;
  const normal = ax * z - az * x,
    speed = dx * z - dz * x;
  const time = Math.abs(normal) <= radius ? 0 : (normal - Math.sign(normal) * radius) / speed;
  const along = (time * dx - ax) * x + (time * dz - az) * z;
  return time >= 0 && along >= 0 && along <= width ? Math.min(time, cap / length) : cap / length;
}

function touching(mark: Footprint, unit: Point, radius: number) {
  const dx = mark.end.x - mark.x,
    dz = mark.end.z - mark.z;
  const x = unit.x - mark.x,
    z = unit.z - mark.z;
  const f = Math.max(0, Math.min(1, (dx * x + dz * z) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - f * dx, z - f * dz) <= radius;
}

function shove(ctx: CombatContext, unit: Enemy, aim: Point, amount: number) {
  if (unit.hp <= 0 || unit.roll || ctx.status(unit).attacking) return;
  const { radius, mass } = ctx.rules.enemy[unit.kind];
  const steps = Math.ceil(Math.abs(amount) / (mass * radius));
  if (!steps) return;
  const step = amount / (mass * steps);
  for (let i = 0; i < steps; i++) ctx.move(unit, aim.x * step, aim.z * step, radius);
}

function carry(ctx: CombatContext, unit: Enemy, x: number, z: number) {
  const dx = x - unit.x,
    dz = z - unit.z;
  if (Math.hypot(dx, dz) < 1e-6) return;
  const radius = ctx.rules.enemy[unit.kind].radius;
  const steps = Math.ceil(Math.hypot(dx, dz) / 0.12);
  const startX = unit.x,
    startZ = unit.z;
  for (let i = 1; i <= steps; i++) {
    const tx = startX + (dx * i) / steps,
      tz = startZ + (dz * i) / steps;
    ctx.move(unit, tx - unit.x, tz - unit.z, radius);
    if (Math.hypot(tx - unit.x, tz - unit.z) > 1e-4) break;
  }
}

type FoamKind = 'wall' | 'round' | 'cone' | 'strip' | 'diluted';
type FoamMark = Footprint & { foam?: FoamKind; cells?: Point[] };
type FoamMutator = 'M22' | 'M23' | 'M24' | 'M25';
const FOAM = {
  radius: 2.6,
  coneLength: 6,
  coneAngle: 0.5,
  stripLength: 10,
  stripWidth: 1.5,
  dilutedPower: 0.5,
  dilutedArea: 2,
  dilutedGrowth: 8,
} as const;
// Gear upgrades on foam: Abrasive Jet adds half a second of wall lifetime per
// rank and lets foam corrode slowly; Grinding Paste adds another second and
// raises foam corrosion. Shares are of a stock Needle's 1/s corrosion; an
// overlapping wall never adds a second dose per tick (the strongest wall wins).
// Abrasive Jet I: 0.16/s -> rust onset (0.7) at 4.38 s, full rust (1.7) at 10.63 s.
// Abrasive Jet IV: 0.205/s -> onset 3.41 s, full 8.29 s.
// Grinding Paste I: 0.25/s (heavy x1.5 = 0.375/s) -> clerk onset 2.80 s / full
// 6.80 s; dozer onset 1.87 s / full 4.53 s.
// Grinding Paste IV: 0.295/s (heavy 0.4425/s) -> onset 2.37 s / full 5.76 s;
// dozer onset 1.58 s / full 3.84 s.
const FOAM_LIFETIME_ABRASION = 30; // ticks (+0.5 s) per Abrasive Jet rank
const FOAM_LIFETIME_GRINDING = 60; // ticks (+1 s) with Grinding Paste
const FOAM_CORROSION_BASE = 0.16; // share of a stock Needle jet's 1/s corrosion
const FOAM_CORROSION_RANK = 0.015; // extra share per Abrasive Jet rank above I
const FOAM_CORROSION_PASTE = 0.25; // share with Grinding Paste before the 1.5x heavy bonus

interface FoamTune {
  radius?: number;
  length?: number;
  angle?: number;
  width?: number;
  power?: number;
  area?: number;
  growth?: number;
  slow?: number;
  duration?: number;
  lifetime?: number;
}

interface FoamParams {
  kind: FoamKind;
  growth: number;
  lifetime: number;
  slow: number;
  soak: number;
  duration: number;
  radius: number;
  length: number;
  angle: number;
  width: number;
  /** Diluted tile-claiming expansion in tiles/s. */
  speed: number;
  /** Diluted target tile count, measured as area × round footprint area. */
  target: number;
  /** Corrosion exposure/s applied while standing in foam; 0 without gear. */
  corrosion: number;
  rustRank: number;
  grinding: boolean;
}

function numberOr(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function foamKind(mutator: unknown): FoamKind {
  switch (mutator) {
    case 'M22':
      return 'round';
    case 'M23':
      return 'cone';
    case 'M24':
      return 'strip';
    case 'M25':
      return 'diluted';
    default:
      return 'wall';
  }
}

function foamTune(ctx: CombatContext, id: FoamMutator): FoamTune {
  const table = ctx.rules.mechanic as unknown as Record<string, FoamTune | undefined>;
  return table[id] ?? {};
}

function foamLifetime(base: number, abrasion: number, grinding: boolean) {
  const rank = Math.min(ABRASION_LEVELS.length, Math.max(0, Math.floor(abrasion)));
  return base + rank * FOAM_LIFETIME_ABRASION + (grinding ? FOAM_LIFETIME_GRINDING : 0);
}

function foamCorrosion(abrasion: number, grinding: boolean) {
  // A stock Needle builds rust at 1/s (hardness CORROSION_BY_SOURCE.narrow);
  // foam carries only a fraction of that rate.
  const rank = Math.max(1, Math.min(ABRASION_LEVELS.length, Math.floor(abrasion)));
  const share =
    (grinding ? FOAM_CORROSION_PASTE : FOAM_CORROSION_BASE) + FOAM_CORROSION_RANK * (rank - 1);
  return share;
}

function foamParams(
  ctx: CombatContext,
  mutator: string | undefined,
  config: Settings['W01'],
): FoamParams {
  const kind = foamKind(mutator);
  const growth = numberOr(config.growth, 36);
  const baseLifetime = numberOr(config.lifetime, 300);
  const slow = numberOr(config.slow, 50);
  const duration = numberOr(config.duration, 36);
  const kit = ctx.game.survivors;
  const abrasion = Math.max(0, Math.floor(kit.rank.abrasion));
  const rustRank = Math.max(0, Math.floor(kit.rank.rust));
  const grinding = Boolean(kit.grinding);
  const corrosion = abrasion > 0 || grinding ? foamCorrosion(abrasion, grinding) : 0;
  const base: FoamParams = {
    kind,
    growth,
    lifetime: foamLifetime(baseLifetime, abrasion, grinding),
    slow,
    soak: 1,
    duration,
    radius: 0,
    length: 0,
    angle: 0,
    width: 0,
    speed: 0,
    target: 0,
    corrosion,
    rustRank,
    grinding,
  };
  const id =
    mutator === 'M22' || mutator === 'M23' || mutator === 'M24' || mutator === 'M25'
      ? mutator
      : undefined;
  if (!id) return base;
  const tune = foamTune(ctx, id);
  const shared = {
    growth: numberOr(tune.growth, growth),
    lifetime: foamLifetime(numberOr(tune.lifetime, baseLifetime), abrasion, grinding),
    slow: numberOr(tune.slow, slow),
    duration: numberOr(tune.duration, duration),
  };
  switch (kind) {
    case 'round':
      return { ...base, ...shared, radius: numberOr(tune.radius, FOAM.radius) };
    case 'cone':
      return {
        ...base,
        ...shared,
        length: numberOr(tune.length, FOAM.coneLength),
        angle: numberOr(tune.angle, FOAM.coneAngle),
      };
    case 'strip':
      return {
        ...base,
        ...shared,
        length: numberOr(tune.length, FOAM.stripLength),
        width: numberOr(tune.width, FOAM.stripWidth),
      };
    case 'diluted': {
      const round = numberOr(foamTune(ctx, 'M22').radius, FOAM.radius);
      const power = numberOr(tune.power, FOAM.dilutedPower);
      const area = Math.max(0.01, numberOr(tune.area, FOAM.dilutedArea));
      const radius = Math.sqrt(area) * round;
      const speed = Math.max(0.1, numberOr(tune.growth, FOAM.dilutedGrowth));
      // Count tiles by area: the Round patch covers π·r² tiles, so Diluted
      // claims round(area × π·r²) passable tiles (42 at the shipped values).
      const target = Math.max(1, Math.round(area * Math.PI * round * round));
      return {
        ...base,
        ...shared,
        kind,
        growth: Math.max(1, Math.round((radius / speed) * 60)),
        slow: slow * power,
        soak: power,
        radius,
        speed,
        target,
      };
    }
    default:
      return base;
  }
}

function diskTouching(mark: Footprint, point: Point, margin: number) {
  const dx = point.x - mark.x,
    dz = point.z - mark.z;
  const reach = mark.radius + margin;
  return dx * dx + dz * dz <= reach * reach;
}

function diskCrossing(mark: Footprint, start: Point, end: Point, margin: number) {
  const reach = mark.radius + margin;
  if (reach <= 0) return Infinity;
  const dx = end.x - start.x,
    dz = end.z - start.z;
  const length = dx * dx + dz * dz;
  if (!length) return diskTouching(mark, end, margin) ? 0 : Infinity;
  const t = Math.max(0, Math.min(1, ((mark.x - start.x) * dx + (mark.z - start.z) * dz) / length));
  const px = start.x + dx * t - mark.x,
    pz = start.z + dz * t - mark.z;
  return px * px + pz * pz <= reach * reach ? t : Infinity;
}

function conePoint(mark: Footprint, x: number, z: number, margin: number) {
  const dx = mark.end.x - mark.x,
    dz = mark.end.z - mark.z;
  const length = Math.hypot(dx, dz);
  const px = x - mark.x,
    pz = z - mark.z;
  if (length < 1e-6) return px * px + pz * pz <= margin * margin;
  const ux = dx / length,
    uz = dz / length;
  const along = px * ux + pz * uz;
  if (along < -margin || along > length + margin) return false;
  const lateral = Math.abs(px * uz - pz * ux);
  const at = Math.max(0, Math.min(length, along));
  return lateral <= mark.radius * (at / length) + margin;
}

function coneCrossing(mark: Footprint, start: Point, end: Point, margin: number) {
  const dx = end.x - start.x,
    dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  if (!length) return conePoint(mark, end.x, end.z, margin) ? 0 : Infinity;
  const steps = Math.min(16, Math.max(2, Math.ceil(length / 0.3)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (conePoint(mark, start.x + dx * t, start.z + dz * t, margin)) return t;
  }
  return Infinity;
}

interface FoamCorrosion {
  unit: Enemy;
  wall: FoamWall;
  rate: number;
}

interface FoamBubble extends Point {
  id: number;
  aim: Point;
  origin: Point;
  traveled: number;
  mutator: string;
  rules: Settings;
}

interface FoamWall {
  mark: FoamMark;
  kind: FoamKind;
  expiry: number;
  inside: Set<number>;
  start: number;
  growth: number;
  slow: number;
  slowDuration: number;
  soak: number;
  source: Point;
  from: Point;
  to: Point;
  radius: number;
  corrosion: number;
  rustRank: number;
  grinding: boolean;
  speed: number;
  target: number;
  plan: number[];
  depths: number[];
  cursor: number;
  claimed: Set<number>;
}

class FoamLoom implements Mechanic {
  private ready = 0;
  private serial = 0;
  private bubbles: FoamBubble[] = [];
  private walls: FoamWall[] = [];
  private previous = new Map<number, Point>();

  preMove(ctx: CombatContext, frame: Frame) {
    if (!this.walls.length && !this.bubbles.length && !(frame.selected && frame.held)) return;
    for (const unit of ctx.units) {
      let point = this.previous.get(unit.id);
      if (!point) this.previous.set(unit.id, (point = { x: 0, z: 0 }));
      point.x = unit.x;
      point.z = unit.z;
    }
  }

  fire(ctx: CombatContext, frame: Frame) {
    const rules = ctx.rules.mechanic;
    const config = rules.W01;
    if (
      frame.held &&
      frame.selected &&
      ctx.tick >= this.ready &&
      ctx.spend(config.cost * (1 - 0.12 * ctx.game.levels.recycle), 'W01')
    ) {
      this.ready = ctx.tick + config.interval;
      frame.paid = true;
      const { x, z } = ctx.player;
      this.bubbles.push({
        x,
        z,
        id: ++this.serial,
        aim: { ...frame.aim },
        origin: { x, z },
        traveled: 0,
        mutator: ctx.player.mutator,
        rules,
      });
      ctx.signal('spray', ctx.player);
    }
    let keep = 0;
    for (const bubble of this.bubbles) if (!this.advance(ctx, bubble)) this.bubbles[keep++] = bubble;
    this.bubbles.length = keep;
  }

  private advance(ctx: CombatContext, shot: FoamBubble) {
    const config = shot.rules.W01;
    const range = config.reach;
    const step = Math.min(config.speed / 60, Math.max(0, range - shot.traveled));
    const motion = (step * 60) / config.speed;
    const start = { x: shot.x, z: shot.z };
    const hit = sweepWater(ctx, start, shot.aim.x, shot.aim.z, step, config.width, motion);
    shot.x = hit.end.x;
    shot.z = hit.end.z;
    shot.traveled += hit.distance;
    const done = !!hit.target || hit.blocked || shot.traveled >= range - 1e-8;
    ctx.effect({
      id: shot.id,
      source: 'W01',
      shape: 'disk',
      x: shot.x,
      z: shot.z,
      end: hit.end,
      radius: config.width,
      remaining: 1,
      duration: 1,
    });
    if (!done) return false;
    const foam = foamParams(ctx, shot.mutator, config);
    if (hit.target) this.strike(ctx, shot, hit.target, start, foam);
    while (this.walls.length >= config.limit) this.walls.shift()!.mark.remaining = 0;
    const at = hit.target || hit.blocked ? shot : offset(shot.origin, shot.aim, range);
    this.spread(ctx, shot, at, config, foam);
    return true;
  }

  private strike(ctx: CombatContext, shot: FoamBubble, target: Target, from: Point, foam: FoamParams) {
    if (target.hp <= 0) return;
    const { damage, speed } = shot.rules.W01;
    const force = 1 + 0.19 * ctx.game.levels.force;
    const push = impulse(MASS.W01, speed, 1);
    ctx.hit(target, damage * force, 'W01', push * force, from, true);
    if (!('kind' in target) || target.hp <= 0 || target.kind === 'drone') return;
    this.slow(ctx, target, foam.slow, foam.duration);
    ctx.wet(target, SOAK_BURST_SECONDS * 2 * foam.soak);
  }

  private spread(
    ctx: CombatContext,
    shot: FoamBubble,
    at: Point,
    config: Settings['W01'],
    foam: FoamParams,
  ) {
    const source = { x: at.x, z: at.z };
    let from: Point = source;
    let to: Point = source;
    let radius = 0;
    switch (foam.kind) {
      case 'round':
      case 'diluted':
        radius = foam.radius;
        break;
      case 'cone': {
        const full = offset(source, shot.aim, foam.length);
        const length = Math.max(0, Math.min(foam.length, ctx.clip(source, full)));
        to = offset(source, shot.aim, length);
        radius = Math.tan(foam.angle) * length;
        break;
      }
      case 'strip': {
        const half = foam.length / 2;
        const back = offset(source, shot.aim, -half);
        const front = offset(source, shot.aim, half);
        from = offset(source, shot.aim, -Math.min(half, ctx.clip(source, back)));
        to = offset(source, shot.aim, Math.min(half, ctx.clip(source, front)));
        radius = foam.width / 2;
        break;
      }
      default: {
        const right = { x: -shot.aim.z, z: shot.aim.x };
        const edge = (sign: number) => {
          const full = offset(source, right, (sign * config.span) / 2);
          return offset(source, right, sign * ctx.clip(source, full));
        };
        from = edge(-1);
        to = edge(1);
        radius = config.thickness / 2;
      }
    }
    const mark: FoamMark = {
      x: source.x,
      z: source.z,
      end: { x: source.x, z: source.z },
      source: 'W01',
      id: ++this.serial,
      shape: foam.kind === 'round' || foam.kind === 'diluted' ? 'disk' : 'line',
      radius: foam.kind === 'wall' || foam.kind === 'strip' ? radius : 0,
      remaining: foam.lifetime,
      duration: foam.lifetime,
      foam: foam.kind,
      cells: foam.kind === 'diluted' ? [] : undefined,
    };
    const wall: FoamWall = {
      mark,
      kind: foam.kind,
      expiry: ctx.tick + foam.lifetime,
      inside: new Set(),
      start: ctx.tick,
      growth: foam.growth,
      slow: foam.slow,
      slowDuration: foam.duration,
      soak: foam.soak,
      source,
      from,
      to,
      radius,
      corrosion: foam.corrosion,
      rustRank: foam.rustRank,
      grinding: foam.grinding,
      speed: foam.speed,
      target: foam.target,
      plan: [],
      depths: [],
      cursor: 0,
      claimed: new Set(),
    };
    if (foam.kind === 'diluted') this.planDiluted(ctx, wall);
    this.walls.push(wall);
    ctx.effect(mark);
    ctx.signal('splash', at);
  }

  private planDiluted(ctx: CombatContext, wall: FoamWall) {
    const tiles = ctx.game.map.tiles;
    const start = this.tileStart(tiles, wall.source);
    if (start < 0 || !tiles.length) return;
    const seen = new Set<number>([start]);
    const queue = [start];
    const depth = new Map<number, number>([[start, 0]]);
    let head = 0;
    const visit = (next: number, nextDepth: number) => {
      if (seen.has(next) || !tiles[next] || tiles[next].solid) return;
      seen.add(next);
      depth.set(next, nextDepth);
      queue.push(next);
    };
    while (head < queue.length && wall.plan.length < wall.target) {
      const index = queue[head++];
      const d = depth.get(index)!;
      wall.plan.push(index);
      wall.depths.push(d);
      const col = index % WIDTH;
      const row = Math.floor(index / WIDTH);
      const nextDepth = d + 1;
      if (col > 0) visit(index - 1, nextDepth);
      if (col < WIDTH - 1) visit(index + 1, nextDepth);
      if (row > 0) visit(index - WIDTH, nextDepth);
      if (row < DEPTH - 1) visit(index + WIDTH, nextDepth);
    }
  }

  private tileStart(tiles: readonly { x: number; z: number; solid: boolean }[], at: Point) {
    const direct = cellAt(at.x, at.z);
    if (direct >= 0 && tiles[direct] && !tiles[direct].solid) return direct;
    const col = Math.floor(at.x + WIDTH / 2);
    const row = Math.floor(at.z + DEPTH / 2);
    let best = -1;
    let gap = 3;
    for (let z = row - 2; z <= row + 2; z++) {
      for (let x = col - 2; x <= col + 2; x++) {
        if (x < 0 || z < 0 || x >= WIDTH || z >= DEPTH) continue;
        const index = z * WIDTH + x;
        const tile = tiles[index];
        if (!tile || tile.solid) continue;
        const d = Math.hypot(tile.x - at.x, tile.z - at.z);
        if (d < gap) {
          gap = d;
          best = index;
        }
      }
    }
    return best;
  }

  settle(ctx: CombatContext) {
    const doses = new Map<number, FoamCorrosion>();
    let keep = 0;
    for (const wall of this.walls) {
      if (ctx.tick >= wall.expiry) {
        wall.mark.remaining = 0;
        continue;
      }
      this.grow(ctx, wall);
      this.foam(ctx, wall, doses);
      this.walls[keep++] = wall;
    }
    this.walls.length = keep;
    for (const { unit, wall, rate } of doses.values()) this.rust(ctx, wall, unit, rate);
  }

  private grow(ctx: CombatContext, wall: FoamWall) {
    const progress =
      wall.growth <= 0 ? 1 : Math.max(0, Math.min(1, (ctx.tick - wall.start) / wall.growth));
    const { mark, source } = wall;
    if (wall.kind === 'diluted') {
      const frontier = (Math.max(0, ctx.tick - wall.start) / 60) * wall.speed;
      const cells = (mark.cells ??= []);
      while (
        wall.cursor < wall.plan.length &&
        wall.claimed.size < wall.target &&
        wall.depths[wall.cursor] <= frontier + 1e-9
      ) {
        const index = wall.plan[wall.cursor++];
        wall.claimed.add(index);
        const tile = ctx.game.map.tiles[index];
        if (tile) cells.push({ x: tile.x, z: tile.z });
      }
      mark.x = source.x;
      mark.z = source.z;
      mark.end.x = source.x;
      mark.end.z = source.z;
      mark.radius = Math.sqrt(wall.claimed.size / Math.PI);
      return;
    }
    if (wall.kind === 'round') {
      mark.x = source.x;
      mark.z = source.z;
      mark.end.x = source.x;
      mark.end.z = source.z;
      mark.radius = wall.radius * progress;
      return;
    }
    if (wall.kind === 'cone') {
      mark.x = source.x;
      mark.z = source.z;
      mark.end.x = source.x + (wall.to.x - source.x) * progress;
      mark.end.z = source.z + (wall.to.z - source.z) * progress;
      mark.radius = wall.radius * progress;
      return;
    }
    mark.x = source.x + (wall.from.x - source.x) * progress;
    mark.z = source.z + (wall.from.z - source.z) * progress;
    mark.radius = wall.radius;
    mark.end.x = source.x + (wall.to.x - source.x) * progress;
    mark.end.z = source.z + (wall.to.z - source.z) * progress;
  }

  private foam(ctx: CombatContext, wall: FoamWall, doses: Map<number, FoamCorrosion>) {
    const { mark } = wall;
    for (const unit of ctx.units) {
      if (unit.hp <= 0 || unit.kind === 'drone') continue;
      const margin = ctx.rules.enemy[unit.kind].radius;
      const from = this.previous.get(unit.id);
      let contact: boolean;
      switch (wall.kind) {
        case 'diluted':
          contact = wall.claimed.has(cellAt(unit.x, unit.z));
          break;
        case 'round':
          contact =
            diskTouching(mark, unit, margin) || (!!from && diskCrossing(mark, from, unit, margin) <= 1);
          break;
        case 'cone':
          contact =
            conePoint(mark, unit.x, unit.z, margin) ||
            (!!from && coneCrossing(mark, from, unit, margin) <= 1);
          break;
        default: {
          const reach = margin + mark.radius;
          contact = touching(mark, unit, reach) || (!!from && crossing(mark, from, unit, reach) <= 1);
        }
      }
      if (!contact) {
        wall.inside.delete(unit.id);
        continue;
      }
      if (!wall.inside.has(unit.id)) {
        wall.inside.add(unit.id);
        ctx.wet(unit, SOAK_BURST_SECONDS * wall.soak);
      }
      this.slow(ctx, unit, wall.slow, wall.slowDuration);
      ctx.wet(unit, EXPOSURE_PER_TICK * wall.soak);
      if (wall.corrosion <= 0) continue;
      const heavy = wall.grinding && (ctx.rules.enemy[unit.kind]?.mass ?? 1) >= 3;
      const rate = wall.corrosion * (heavy ? GRIND_RATE : 1);
      const current = doses.get(unit.id);
      if (!current || rate > current.rate) doses.set(unit.id, { unit, wall, rate });
    }
  }

  private rust(ctx: CombatContext, wall: FoamWall, unit: Enemy, rate: number) {
    const hull = unit as Enemy & { rustHold?: number; rustStunned?: boolean };
    const mass = ctx.rules.enemy[unit.kind]?.mass ?? 1;
    const heavy = wall.grinding && mass >= 3;
    const dose = EXPOSURE_PER_TICK * rate;
    const before = isFullyRusted(hull.corrosion);
    hull.corrosion = Math.min(FULL_RUST, (hull.corrosion ?? 0) + dose);
    const full = isFullyRusted(hull.corrosion);
    hull.rustHold = Math.max(
      hull.rustHold ?? 0,
      (heavy && full ? GRIND_WINDOW : RUST_HOLD) + EXPOSURE_PER_TICK,
    );
    if (heavy && !before && full) ctx.signal('splash', unit, 1.35);
    if (wall.rustRank === RUST_GATES.length && full && !hull.rustStunned) {
      hull.rustStunned = true;
      if (unit.hp > 0 && !unit.stun) unit.stun = RUST_STUN;
    }
  }

  private slow(ctx: CombatContext, unit: Enemy, loss: number, duration: number) {
    const status = ctx.status(unit);
    if (!loss || unit.roll || status.attacking) return;
    const until = ctx.tick + 1 + duration;
    const previous = status.slowUntil ?? 0;
    if (previous >= until) return;
    const fresh = previous <= ctx.tick;
    status.slow = loss / 100;
    status.slowUntil = until;
    if (fresh) ctx.observe?.emit('W01', unit.id, { kind: 'status', status: 'slow', duration });
  }

  endWave() {
    for (const wall of this.walls) wall.mark.remaining = 0;
    this.ready = 0;
    this.bubbles.length = 0;
    this.walls.length = 0;
    this.previous.clear();
  }
}

interface RidgeFront extends Point {
  id: number;
  aim: Point;
  mass: number;
  side: number;
  traveled: number;
  next: number;
  rules: Settings;
  origin: Point;
  start: Point;
}

interface Ridge {
  mark: Footprint;
  front: RidgeFront;
  expiry: number;
}

class Washboard implements Mechanic {
  private ready = 0;
  private serial = 0;
  private fronts: RidgeFront[] = [];
  private strips: Ridge[] = [];
  private previous = new Map<number, Point>();

  preMove(ctx: CombatContext, frame: Frame) {
    if (!this.strips.length && !this.fronts.length && !(frame.selected && frame.held)) return;
    for (const unit of ctx.units) {
      let point = this.previous.get(unit.id);
      if (!point) this.previous.set(unit.id, (point = { x: 0, z: 0 }));
      point.x = unit.x;
      point.z = unit.z;
    }
  }

  fire(ctx: CombatContext, frame: Frame) {
    const rules = ctx.rules.mechanic;
    const config = rules.W02;
    if (
      frame.held &&
      frame.selected &&
      ctx.tick >= this.ready &&
      ctx.spend(config.cost * (1 - 0.12 * ctx.game.levels.recycle), 'W02')
    ) {
      this.ready = ctx.tick + config.interval;
      frame.paid = true;
      const { x, z } = ctx.player;
      const side = frame.input.z * frame.aim.x - frame.input.x * frame.aim.z < 0 ? -1 : 1;
      this.fronts.push({
        x,
        z,
        id: ++this.serial,
        side,
        aim: { ...frame.aim },
        mass: MASS.W02,
        rules,
        origin: { x, z },
        start: { x, z },
        traveled: 0,
        next: 1,
      });
      ctx.signal('spray', ctx.player);
    }
    let keep = 0;
    for (const shot of this.fronts) if (!this.advance(ctx, shot)) this.fronts[keep++] = shot;
    this.fronts.length = keep;
  }

  private advance(ctx: CombatContext, shot: RidgeFront) {
    const config = shot.rules.W02;
    const range = config.reach;
    const step = Math.min(config.speed / 60, range - shot.traveled);
    const motion = (step * 60) / config.speed;
    shot.start.x = shot.x;
    shot.start.z = shot.z;
    const hit = sweepWater(ctx, shot.start, shot.aim.x, shot.aim.z, step, config.width, motion);
    shot.x = hit.end.x;
    shot.z = hit.end.z;
    shot.traveled += hit.distance;
    const done = !!hit.target || hit.blocked || shot.traveled >= range - 1e-8;
    ctx.effect({
      id: shot.id,
      source: 'W02',
      shape: 'box',
      x: shot.x,
      z: shot.z,
      end: hit.end,
      radius: config.width,
      remaining: 1,
      duration: 1,
    });
    this.ridges(ctx, shot);
    if (!done) return false;
    if (hit.target) this.strike(ctx, shot, hit.target);
    return true;
  }

  private strike(ctx: CombatContext, shot: RidgeFront, target: Target) {
    if (target.hp <= 0) return;
    const { damage, speed } = shot.rules.W02;
    const force = 1 + 0.19 * ctx.game.levels.force;
    const push = impulse(shot.mass, speed, 1);
    ctx.hit(target, damage * force, 'W02', push * force, shot.start, true);
    ctx.signal('splash', shot);
    if (!('kind' in target) || target.hp <= 0 || target.kind === 'drone') return;
    this.kick(ctx, shot, target);
  }

  private ridges(ctx: CombatContext, shot: RidgeFront) {
    const config = shot.rules.W02;
    while (shot.next <= config.count && shot.next * config.spacing <= shot.traveled + 1e-8) {
      const d = shot.next++ * config.spacing;
      this.deposit(ctx, shot, offset(shot.origin, shot.aim, d), config);
    }
  }

  private deposit(
    ctx: CombatContext,
    front: RidgeFront,
    at: Point,
    { span, lifetime }: Settings['W02'],
  ) {
    const right = { x: -front.aim.z * front.side, z: front.aim.x * front.side };
    const edge = (sign: number) => {
      const end = offset(at, right, (sign * span) / 2);
      return offset(at, right, sign * ctx.clip(at, end));
    };
    const mark: Footprint = {
      ...edge(-1),
      end: edge(1),
      source: 'W02',
      id: ++this.serial,
      shape: 'line',
      radius: 0,
      remaining: lifetime,
      duration: lifetime,
    };
    this.strips.push({ mark, front, expiry: ctx.tick + lifetime });
    ctx.effect(mark);
    ctx.signal('splash', at);
  }

  settle(ctx: CombatContext) {
    let keep = 0;
    for (const ridge of this.strips) {
      if (ctx.tick >= ridge.expiry) {
        ridge.mark.remaining = 0;
        continue;
      }
      if (!this.crossings(ctx, ridge)) this.strips[keep++] = ridge;
      else ridge.mark.remaining = 0;
    }
    this.strips.length = keep;
  }

  private crossings(ctx: CombatContext, ridge: Ridge) {
    const { front, mark } = ridge;
    let first: Enemy | undefined,
      time = Infinity;
    for (const unit of ctx.units) {
      if (unit.hp <= 0 || unit.kind === 'drone') continue;
      const from = this.previous.get(unit.id);
      if (!from) continue;
      const radius = ctx.rules.enemy[unit.kind].radius;
      const at = crossing(mark, from, unit, radius);
      if (at > 1) continue;
      if (at < time || (at === time && first && unit.id < first.id)) {
        first = unit;
        time = at;
      }
    }
    if (!first) return false;
    const damage = front.rules.W02.ridgeDamage * (1 + 0.19 * ctx.game.levels.force);
    ctx.hit(first, damage, 'W02', 0, mark);
    this.kick(ctx, front, first);
    return true;
  }

  private kick(ctx: CombatContext, front: RidgeFront, unit: Enemy) {
    const right = { x: -front.aim.z, z: front.aim.x };
    shove(ctx, unit, right, front.side * front.rules.W02.kick);
  }

  endWave() {
    for (const ridge of this.strips) ridge.mark.remaining = 0;
    this.ready = 0;
    this.fronts.length = 0;
    this.strips.length = 0;
    this.previous.clear();
  }
}

type MovingHull = Enemy & {
  vx?: number;
  vz?: number;
  target?: unknown;
  threat?: unknown;
  impact?: unknown;
  roll?: unknown;
};

interface Captured {
  unit: Enemy;
  /** Slot angle inside the ball, spun by its roll. */
  angle: number;
  /** Distance from the ball centre as a fraction of its radius. */
  reach: number;
}

function interruptAttack(ctx: CombatContext, unit: Enemy) {
  const hull = unit as MovingHull;
  hull.windup = 0;
  hull.target = null;
  hull.impact = undefined;
  hull.roll = undefined;
  if (hull.threat === undefined) return;
  hull.threat = undefined;
  // Fight owns the ThreatRack volley lock until endWindup; release it as
  // wreckUnit does so a captured volley unit cannot strand the rack.
  const game: unknown = ctx.game;
  if (!game || typeof game !== 'object' || !('fight' in game)) return;
  const fight = game.fight;
  if (!fight || typeof fight !== 'object' || !('threats' in fight)) return;
  const threats = fight.threats;
  if (!threats || typeof threats !== 'object' || !('cancel' in threats)) return;
  if (typeof threats.cancel === 'function') threats.cancel(unit.id);
}

interface BallShot extends Point {
  id: number;
  aim: Point;
  traveled: number;
  radius: number;
  spin: number;
  rules: Settings;
  captured: Map<number, Captured>;
  pushed: Set<number>;
  bosses: Set<BossTarget>;
}

class Baller implements Mechanic {
  private ready = 0;
  private serial = 0;
  private shots: BallShot[] = [];
  private owners = new Map<number, BallShot>();

  fire(ctx: CombatContext, frame: Frame) {
    const rules = ctx.rules.mechanic;
    const config = rules.W03;
    if (
      frame.held &&
      frame.selected &&
      ctx.tick >= this.ready &&
      ctx.spend(config.cost * (1 - 0.12 * ctx.game.levels.recycle), 'W03')
    ) {
      this.ready = ctx.tick + config.interval;
      frame.paid = true;
      const { x, z } = ctx.player;
      this.shots.push({
        x,
        z,
        id: ++this.serial,
        aim: { ...frame.aim },
        traveled: 0,
        radius: config.width,
        spin: 0,
        rules,
        captured: new Map(),
        pushed: new Set(),
        bosses: new Set(),
      });
      ctx.signal('spray', ctx.player);
    }
    let keep = 0;
    for (const shot of this.shots) if (!this.advance(ctx, shot)) this.shots[keep++] = shot;
    this.shots.length = keep;
  }

  private advance(ctx: CombatContext, shot: BallShot) {
    const config = shot.rules.W03;
    const range = config.reach;
    const remaining = Math.max(0, range - shot.traveled);
    const step = Math.min(config.speed / 60, remaining);
    const wall = step > 0 ? ctx.clip(shot, offset(shot, shot.aim, step + shot.radius)) : 0;
    const hitWall = step > 0 && wall < step + shot.radius - 1e-8;
    const room = Math.max(0, wall - shot.radius);
    const blocked = hitWall && room < step - 1e-8;
    const travel = blocked ? room : step;
    const next = offset(shot, shot.aim, travel);
    shot.x = next.x;
    shot.z = next.z;
    shot.traveled += travel;
    shot.radius = config.width + config.grow * Math.min(1, shot.traveled / range);
    shot.spin += travel / Math.max(0.25, shot.radius);
    this.touch(ctx, shot, config);
    ctx.effect({
      id: shot.id,
      source: 'W03',
      shape: 'ring',
      x: shot.x,
      z: shot.z,
      end: {
        x: shot.x + Math.cos(shot.spin) * shot.radius,
        z: shot.z + Math.sin(shot.spin) * shot.radius,
      },
      radius: shot.radius,
      remaining: 1,
      duration: 1,
    });
    if (!blocked && shot.traveled < range - 1e-8) return false;
    this.burst(ctx, shot, config);
    return true;
  }

  private touch(ctx: CombatContext, shot: BallShot, config: Settings['W03']) {
    for (const unit of ctx.units) {
      if (unit.hp <= 0 || unit.kind === 'drone' || shot.captured.has(unit.id)) continue;
      if (this.owners.has(unit.id) && this.owners.get(unit.id) !== shot) continue;
      const radius = ctx.rules.enemy[unit.kind].radius;
      const dx = unit.x - shot.x,
        dz = unit.z - shot.z;
      const gap = Math.hypot(dx, dz);
      if (gap > shot.radius + radius + 0.02 || !ctx.visible(shot, unit)) continue;
      const mass = ctx.rules.enemy[unit.kind].mass;
      if (mass <= config.capture) this.capture(ctx, shot, unit, dx, dz, gap);
      else this.push(ctx, shot, unit, dx, dz, gap, config);
    }
    for (const [id, entry] of shot.captured) {
      const unit = entry.unit;
      if (unit.hp <= 0 || !ctx.units.includes(unit)) {
        const status = ctx.status(unit);
        if ((status.heldUntil ?? 0) > ctx.tick) status.heldUntil = ctx.tick;
        shot.captured.delete(id);
        if (this.owners.get(id) === shot) this.owners.delete(id);
        continue;
      }
      this.hold(ctx, unit);
      this.carryCaptured(ctx, shot, entry);
    }
    for (const target of ctx.bossTargets) {
      if (target.hp <= 0) continue;
      if (Math.hypot(target.x - shot.x, target.z - shot.z) > shot.radius + target.radius + 0.02)
        continue;
      if (!ctx.visible(shot, target)) continue;
      shot.bosses.add(target);
    }
  }

  private hold(ctx: CombatContext, unit: Enemy) {
    const status = ctx.status(unit);
    status.heldUntil = Math.max(status.heldUntil ?? 0, ctx.tick + 2);
    const hull = unit as MovingHull;
    if (typeof hull.vx === 'number') hull.vx = 0;
    if (typeof hull.vz === 'number') hull.vz = 0;
  }

  private carryCaptured(ctx: CombatContext, shot: BallShot, entry: Captured) {
    const { unit } = entry;
    const angle = entry.angle + shot.spin * 0.75;
    const x = shot.x + Math.cos(angle) * shot.radius * entry.reach;
    const z = shot.z + Math.sin(angle) * shot.radius * entry.reach;
    if (Math.hypot(x - unit.x, z - unit.z) < 1e-5) return;
    carry(ctx, unit, x, z);
  }

  private capture(ctx: CombatContext, shot: BallShot, unit: Enemy, dx: number, dz: number, gap: number) {
    const angle = gap > 1e-4 ? Math.atan2(dz, dx) : (unit.id * 2.399963) % (Math.PI * 2);
    const entry: Captured = { unit, angle, reach: 0.2 + 0.1 * (unit.id % 3) };
    shot.captured.set(unit.id, entry);
    this.owners.set(unit.id, shot);
    interruptAttack(ctx, unit);
    this.hold(ctx, unit);
    this.carryCaptured(ctx, shot, entry);
    ctx.observe?.emit('W03', unit.id, { kind: 'status', status: 'captured', duration: 2 });
  }

  private push(
    ctx: CombatContext,
    shot: BallShot,
    unit: Enemy,
    dx: number,
    dz: number,
    gap: number,
    config: Settings['W03'],
  ) {
    const known = shot.pushed.has(unit.id);
    shot.pushed.add(unit.id);
    const radius = ctx.rules.enemy[unit.kind].radius;
    const length = Math.hypot(dx, dz);
    const dir = length > 1e-4 ? { x: dx / length, z: dz / length } : shot.aim;
    const overlap = shot.radius + radius + config.push - gap;
    if (overlap > 0) {
      const hull = unit as MovingHull;
      if (typeof hull.vx === 'number' && typeof hull.vz === 'number') {
        const along = hull.vx * dir.x + hull.vz * dir.z;
        const want = Math.min(config.speed * 2, Math.max(config.speed, overlap * 60));
        if (want > along) {
          hull.vx += dir.x * (want - along);
          hull.vz += dir.z * (want - along);
        }
      } else {
        carry(ctx, unit, unit.x + dir.x * overlap, unit.z + dir.z * overlap);
      }
    }
    if (!known) ctx.observe?.emit('W03', unit.id, { kind: 'status', status: 'pushed', duration: 1 });
  }

  private burst(ctx: CombatContext, shot: BallShot, config: Settings['W03']) {
    const targets: { unit: Enemy; captured?: Captured }[] = [];
    const seen = new Set<number>();
    for (const [id, entry] of shot.captured) {
      if (this.owners.get(id) === shot) this.owners.delete(id);
      const unit = entry.unit;
      const status = ctx.status(unit);
      if ((status.heldUntil ?? 0) > ctx.tick) status.heldUntil = ctx.tick;
      if (unit.hp > 0 && ctx.units.includes(unit)) {
        targets.push({ unit, captured: entry });
        seen.add(id);
      }
    }
    shot.captured.clear();
    for (const unit of ctx.units) {
      if (unit.hp <= 0 || unit.kind === 'drone' || seen.has(unit.id)) continue;
      if (this.owners.has(unit.id)) continue;
      const radius = ctx.rules.enemy[unit.kind].radius;
      if (Math.hypot(unit.x - shot.x, unit.z - shot.z) > shot.radius + radius + config.push + 0.25)
        continue;
      if (!ctx.visible(shot, unit)) continue;
      targets.push({ unit });
      seen.add(unit.id);
    }
    const bosses = new Set(shot.bosses);
    for (const target of ctx.bossTargets) {
      if (target.hp <= 0) continue;
      if (Math.hypot(target.x - shot.x, target.z - shot.z) > shot.radius + target.radius + 0.25)
        continue;
      if (!ctx.visible(shot, target)) continue;
      bosses.add(target);
    }
    const force = 1 + 0.19 * ctx.game.levels.force;
    for (const { unit, captured } of targets) {
      if (unit.hp <= 0) continue;
      if (captured) {
        const hull = unit as MovingHull;
        if (typeof hull.vx === 'number') hull.vx = 0;
        if (typeof hull.vz === 'number') hull.vz = 0;
      }
      let dir: Point;
      if (captured) {
        const angle = captured.angle + shot.spin;
        dir = { x: Math.cos(angle), z: Math.sin(angle) };
      } else {
        const dx = unit.x - shot.x,
          dz = unit.z - shot.z;
        const gap = Math.hypot(dx, dz);
        const angle = gap > 1e-4 ? Math.atan2(dz, dx) : (unit.id * 2.399963 + shot.spin) % (Math.PI * 2);
        dir = { x: Math.cos(angle), z: Math.sin(angle) };
      }
      const mass = ctx.rules.enemy[unit.kind].mass;
      const from = { x: unit.x - dir.x, z: unit.z - dir.z };
      ctx.hit(unit, config.damage * force, 'W03', config.throw * Math.sqrt(mass), from, true);
    }
    for (const target of bosses) {
      if (target.hp > 0) ctx.hit(target, config.damage * force, 'W03', 0, shot, true);
    }
    ctx.effect({
      id: ++this.serial,
      source: 'W03',
      shape: 'ring',
      x: shot.x,
      z: shot.z,
      end: { x: shot.x, z: shot.z },
      radius: shot.radius + 0.25,
      remaining: 8,
      duration: 8,
    });
    ctx.signal('splash', shot, shot.radius);
    ctx.signal('burst', shot);
  }

  endWave(ctx: CombatContext) {
    for (const shot of this.shots) {
      for (const [id, entry] of shot.captured) {
        const status = ctx.status(entry.unit);
        if ((status.heldUntil ?? 0) > ctx.tick) status.heldUntil = ctx.tick;
        if (this.owners.get(id) === shot) this.owners.delete(id);
      }
      shot.captured.clear();
    }
    this.owners.clear();
    this.ready = 0;
    this.shots.length = 0;
  }
}
