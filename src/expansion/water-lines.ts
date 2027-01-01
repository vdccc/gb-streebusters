import { impulse } from '../flight';
import { hullEntry } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point, ThreatBolt } from '../model';
import { knob, type Family, type Frame, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';
import { sweepWater, type WaterTarget as Target } from './water-flight';

type Id = 'W01' | 'W02' | 'W03';
const MASS = { W01: 0.02, W02: 0.023, W03: 0.05 } as const;
type Settings = CombatContext['rules']['mechanic'];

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
    span: knob(t('Strip length', 'Длина полосы'), 'tiles', span, 0.5, 10, 0.5),
    lifetime: knob(t('Strip lifetime', 'Срок действия полосы'), 'ticks', lifetime, 1),
  };
}

export const entries = {
  W01: {
    label: t('Foam Loom', 'Пенная завеса'),
    description: t(
      'Hit the lead bot and slow its column. Foam spreads across the road on impact or after five tiles. Keep two strips active.',
      'Ударьте по первому боту и замедлите колонну. При попадании или через пять клеток пена ляжет поперёк дороги. Остаются две последние полосы.',
    ),
    tuning: {
      ...launch(8, 48, 26, 0.3),
      ...strip(4, 144),
      reach: knob(t('Range', 'Дальность'), 'tiles', 5, 1, 20, 0.5),
      slow: knob(t('Speed loss', 'Снижение скорости'), '%', 35, 0, 100),
      duration: knob(t('Slow duration', 'Длительность замедления'), 'ticks', 36, 1),
      limit: knob(t('Active strips', 'Активные полосы'), 'lines', 2, 1, 8),
    },
    behavior: { create: (): Mechanic => new Lines('W01') },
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
      count: knob(t('Ridges', 'Гребни'), 'lines', 3, 1, 10),
      spacing: knob(t('Ridge spacing', 'Шаг гребней'), 'tiles', 2, 0.25, 4, 0.25),
      ridgeDamage: knob(t('Ridge damage', 'Урон гребня'), 'HP', 6, 0, 100),
      kick: knob(t('Lateral kick', 'Боковой толчок'), 'tiles', 0.8, 0, 3, 0.1),
    },
    behavior: { create: (): Mechanic => new Lines('W02') },
  },
  W03: {
    label: t('Safe Passage', 'Безопасный проход'),
    description: t(
      'Roll a water drum that bursts on the first target, dealing damage and pushing bots back. Catching two bolts spends it early.',
      'Водяной барабан лопается при ударе, наносит урон и отталкивает бота. Если перехватит два снаряда, лопнет раньше.',
    ),
    tuning: {
      ...launch(11, 72, 36, 0.6, 24),
      reach: knob(t('Range', 'Дальность'), 'tiles', 6, 1, 20, 0.5),
      capacity: knob(t('Bolt capacity', 'Перехват снарядов'), 'bolts', 2, 1, 10),
      shove: knob(t('Shove', 'Толчок'), 'tiles', 0.4, 0, 3, 0.1),
    },
    behavior: { create: (): Mechanic => new Lines('W03') },
  },
} satisfies Family<Id>;

interface Front extends Point {
  id: number;
  aim: Point;
  mass: number;
  side: number;
  traveled: number;
  next: number;
  rules: Settings;
  origin: Point;
  start: Point;
  done: boolean;
  caught: number;
  bot?: Target;
}

interface Line {
  mark: Footprint;
  front: Front;
  expiry: number;
  inside: Set<number>;
}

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

class Lines implements Mechanic {
  private ready = 0;
  private serial = 0;
  private fronts: Front[] = [];
  private lines: Line[] = [];
  private previous = new Map<Enemy, Point>();

  constructor(private readonly source: Id) {}

  preMove(ctx: CombatContext, frame: Frame) {
    if (
      this.source === 'W03' ||
      (!this.lines.length && !this.fronts.length && !(frame.selected && frame.held))
    )
      return;
    for (const unit of ctx.units) {
      let point = this.previous.get(unit);
      if (!point) this.previous.set(unit, (point = { x: 0, z: 0 }));
      point.x = unit.x;
      point.z = unit.z;
    }
  }

  fire(ctx: CombatContext, frame: Frame) {
    const rules = ctx.rules.mechanic;
    const config = rules[this.source];
    if (
      frame.held &&
      frame.selected &&
      ctx.tick >= this.ready &&
      ctx.spend(config.cost * (1 - 0.12 * ctx.game.levels.recycle), this.source)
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
        mass: MASS[this.source],
        rules,
        origin: { x, z },
        start: { x, z },
        traveled: 0,
        next: 1,
        done: false,
        caught: 0,
      });
      ctx.signal('spray', ctx.player);
    }
    for (const shot of this.fronts) this.advance(ctx, shot);
  }

  private advance(ctx: CombatContext, shot: Front) {
    const { aim, rules, start } = shot;
    const config = rules[this.source];
    const range = 'reach' in config ? config.reach : config.spacing * config.count;
    const step = Math.min(config.speed / 60, range - shot.traveled);
    start.x = shot.x;
    start.z = shot.z;
    const motion = (step * 60) / config.speed;
    const hit = sweepWater(ctx, start, aim.x, aim.z, step, config.width, motion);
    shot.bot = hit.target;
    shot.x = hit.end.x;
    shot.z = hit.end.z;
    shot.traveled += hit.distance;
    shot.done = !!hit.target || hit.blocked || shot.traveled >= range - 1e-8;
    ctx.effect({
      id: shot.id,
      source: this.source,
      shape: this.source === 'W01' ? 'disk' : this.source === 'W02' ? 'box' : 'ring',
      x: shot.x,
      z: shot.z,
      end: hit.end,
      radius: config.width,
      remaining: 1,
      duration: 1,
    });
    if (this.source === 'W02') this.ridges(ctx, shot);
    if (!shot.done || this.source === 'W03') return;
    if (shot.bot) this.strike(ctx, shot, shot.bot);
    if (this.source !== 'W01') return;
    while (this.lines.length >= rules.W01.limit) this.lines.shift()!.mark.remaining = 0;
    const at = shot.bot || hit.blocked ? shot : offset(shot.origin, aim, range);
    this.deposit(ctx, shot, at, rules.W01);
  }

  private strike(ctx: CombatContext, shot: Front, target: Target) {
    if (target.hp <= 0) return;
    const { damage, speed } = shot.rules[this.source];
    const force = 1 + 0.19 * ctx.game.levels.force;
    const push = impulse(shot.mass, speed, 1);
    ctx.hit(target, damage * force, this.source, push * force, shot.start, true);
    if (this.source !== 'W01') ctx.signal('splash', shot);
    if (!('kind' in target) || target.hp <= 0 || target.kind === 'drone') return;
    if (this.source === 'W01') this.slow(ctx, target, shot.rules.W01);
    else if (this.source === 'W02') this.kick(ctx, shot, target);
    else this.shove(ctx, target, shot.aim, shot.rules.W03.shove);
  }

  private ridges(ctx: CombatContext, shot: Front) {
    const config = shot.rules.W02;
    while (shot.next <= config.count && shot.next * config.spacing <= shot.traveled + 1e-8) {
      const d = shot.next++ * config.spacing;
      this.deposit(ctx, shot, offset(shot.origin, shot.aim, d), config);
    }
  }

  private deposit(
    ctx: CombatContext,
    front: Front,
    at: Point,
    { span, lifetime }: Settings['W01'] | Settings['W02'],
  ) {
    const side = this.source === 'W02' ? front.side : 1;
    const right = { x: -front.aim.z * side, z: front.aim.x * side };
    const edge = (sign: number) => {
      const end = offset(at, right, (sign * span) / 2);
      return offset(at, right, sign * ctx.clip(at, end));
    };
    const mark: Footprint = {
      ...edge(-1),
      end: edge(1),
      source: this.source,
      id: ++this.serial,
      shape: 'line',
      radius: 0,
      remaining: lifetime,
      duration: lifetime,
    };
    this.lines.push({ mark, front, expiry: ctx.tick + lifetime, inside: new Set() });
    ctx.effect(mark);
    ctx.signal('splash', at);
  }

  intercept(ctx: CombatContext, bolt: ThreatBolt) {
    if (this.source !== 'W03' || bolt.returned) return false;
    for (const shot of this.fronts) {
      const config = shot.rules.W03;
      if (shot.caught >= config.capacity) continue;
      const dx = (shot.aim.x * config.speed - bolt.dx * bolt.speed) / 60;
      const dz = (shot.aim.z * config.speed - bolt.dz * bolt.speed) / 60;
      const length = Math.hypot(dx, dz);
      const x = bolt.x - shot.start.x,
        z = bolt.z - shot.start.z;
      const entry = length
        ? hullEntry(x, z, dx / length, dz / length, config.width)
        : Math.hypot(x, z) <= config.width
          ? 0
          : Infinity;
      const fraction = (Math.hypot(shot.x - shot.start.x, shot.z - shot.start.z) * 60) / config.speed;
      if (entry > length * fraction + 1e-8 || !ctx.visible(shot.start, bolt)) continue;
      shot.done = ++shot.caught >= config.capacity || shot.done;
      ctx.signal('splash', bolt);
      ctx.observe?.emit('W03', 'bolt', { kind: 'status', status: 'intercept', duration: 1 });
      return true;
    }
    return false;
  }

  settle(ctx: CombatContext) {
    let keep = 0;
    for (const shot of this.fronts) {
      if (!shot.done) this.fronts[keep++] = shot;
      else if (this.source === 'W03' && shot.bot && shot.caught < shot.rules.W03.capacity)
        this.strike(ctx, shot, shot.bot);
    }
    this.fronts.length = keep;
    keep = 0;
    for (const line of this.lines) {
      if (ctx.tick >= line.expiry) continue;
      if (!this.crossings(ctx, line)) this.lines[keep++] = line;
      else line.mark.remaining = 0;
    }
    this.lines.length = keep;
  }

  private crossings(ctx: CombatContext, line: Line) {
    const { front, mark, inside } = line;
    let first: Enemy | undefined,
      time = Infinity;
    for (const unit of ctx.units) {
      if (unit.hp <= 0 || unit.kind === 'drone') continue;
      const from = this.previous.get(unit);
      if (!from) continue;
      const radius = ctx.rules.enemy[unit.kind].radius;
      const active = inside.has(unit.id);
      if (active && !touching(mark, unit, radius)) inside.delete(unit.id);
      if (active) continue;
      const at = crossing(mark, from, unit, radius);
      if (at > 1) continue;
      if (this.source === 'W01') {
        if (touching(mark, unit, radius)) inside.add(unit.id);
        this.slow(ctx, unit, front.rules.W01);
      } else if (at < time || (at === time && first && unit.id < first.id)) {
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

  private kick(ctx: CombatContext, front: Front, unit: Enemy) {
    const right = { x: -front.aim.z, z: front.aim.x };
    this.shove(ctx, unit, right, front.side * front.rules.W02.kick);
  }

  private slow(ctx: CombatContext, unit: Enemy, config: Settings['W01']) {
    const status = ctx.status(unit);
    if (!config.slow || unit.roll || status.attacking) return;
    const until = ctx.tick + 1 + config.duration;
    if ((status.slowUntil ?? 0) >= until) return;
    status.slow = config.slow / 100;
    status.slowUntil = until;
    ctx.observe?.emit('W01', unit.id, { kind: 'status', status: 'slow', duration: config.duration });
  }

  private shove(ctx: CombatContext, unit: Enemy, aim: Point, amount: number) {
    if (unit.hp <= 0 || unit.roll || ctx.status(unit).attacking) return;
    const { radius, mass } = ctx.rules.enemy[unit.kind];
    const steps = Math.ceil(Math.abs(amount) / (mass * radius));
    if (!steps) return;
    const step = amount / (mass * steps);
    for (let i = 0; i < steps; i++) ctx.move(unit, aim.x * step, aim.z * step, radius);
  }

  endWave() {
    this.ready = 0;
    this.fronts.length = 0;
    this.lines.length = 0;
    this.previous.clear();
  }
}
