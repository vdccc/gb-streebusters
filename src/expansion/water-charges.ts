import { impulse } from '../flight';
import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Footprint } from './contracts';
import { sweepWater, type WaterTarget as Target } from './water-flight';

type Source = 'W04' | 'W05' | 'W06';
const MASS = { W04: 0.06, W05: 0.032, W06: 0.03 } as const;
type Launch = {
  cost: number;
  interval: number;
  speed: number;
  width: number;
  range: number;
  damage: number;
};
type Capsule = Launch & { jet: number; timeout: number };
type Hoop = Launch & { graze: number; returnRange: number };
type Bladder = Launch & { fuse: number; radius: number; limit: number; burst: number };

function launch(cost: number, interval: number, range: number, speed: number, damage: number) {
  return {
    cost: knob(t('Launch cost', 'Расход на выстрел'), 'L', cost, 0, 100, 0.1),
    interval: knob(t('Launch interval', 'Интервал выстрелов'), 'ticks', interval, 1),
    speed: knob(t('Flight speed', 'Скорость полёта'), 'tiles/s', speed, 1, 120),
    width: knob(t('Half width', 'Полуширина'), 'tiles', 0.2, 0, 1, 0.01),
    range: knob(t('Range', 'Дальность'), 'tiles', range, 0.1, 20, 0.1),
    damage: knob(t('Impact damage', 'Урон при попадании'), 'HP', damage, 0, 120, 0.1),
  };
}

interface Flank extends Point {
  dx: number;
  dz: number;
  left: number;
  hit?: Target;
}

interface Shot<R extends Launch> extends Point {
  source: Source;
  rules: R;
  mass: number;
  jets?: [Flank, Flank];
  wave?: { depth: number; hit: Set<Enemy> };
  start: number;
  dx: number;
  dz: number;
  left: number;
  released: boolean;
  grazed?: Enemy;
  returning?: boolean;
  host?: Enemy;
  expiry: number;
}

function weapon<R extends Launch>(
  source: Source,
  read: (ctx: CombatContext) => R,
  advance: (ctx: CombatContext, shot: Shot<R>) => boolean,
  destroyed?: (ctx: CombatContext, shot: Shot<R>) => void,
): { create(): Mechanic } {
  return {
    create() {
      let ready = 0;
      const shots: Shot<R>[] = [];
      return {
        fire(ctx, frame) {
          const held = frame.selected && frame.held;
          if (held && ctx.tick >= ready) {
            const rules = read(ctx);
            const cost = rules.cost * (1 - 0.12 * ctx.game.levels.recycle);
            if (ctx.spend(cost, source)) {
              frame.paid = true;
              ready = ctx.tick + rules.interval;
              shots.push({
                source,
                rules,
                mass: MASS[source],
                start: ctx.tick,
                x: ctx.player.x,
                z: ctx.player.z,
                dx: frame.aim.x,
                dz: frame.aim.z,
                left: rules.range,
                released: false,
                expiry: 0,
              });
              ctx.signal('spray', ctx.player);
            }
          }

          let keep = 0;
          for (const shot of shots) {
            if (!held) shot.released = true;
            if (advance(ctx, shot)) shots[keep++] = shot;
          }
          shots.length = keep;
        },
        wreck:
          destroyed &&
          ((ctx, unit) => {
            for (const shot of shots) if (shot.host === unit && !shot.wave) destroyed(ctx, shot);
          }),
        endWave() {
          shots.length = ready = 0;
        },
      };
    },
  };
}

function mark(
  ctx: CombatContext,
  shot: Shot<Launch>,
  shape: Footprint['shape'],
  at: Point,
  radius: number,
  duration: number,
  lane = 0,
) {
  ctx.effect({
    source: shot.source,
    id: shot.start * 3 + lane,
    shape,
    x: shot.x,
    z: shot.z,
    end: { x: at.x, z: at.z },
    radius,
    duration,
    remaining: duration,
    target: shot.host?.id,
  });
}

function strike(
  ctx: CombatContext,
  shot: Shot<Launch>,
  target: Target,
  damage = shot.rules.damage,
  direct = true,
  from: Point = shot,
  fraction = 1,
) {
  const force = 1 + 0.19 * ctx.game.levels.force;
  const push = impulse(shot.mass * fraction, shot.rules.speed, 1);
  ctx.hit(target, damage * force, shot.source, push * force, from, direct, direct && !shot.wave);
  // A Cistern burst explicitly soaks its host and up to two escorts on release.
  if (shot.source === 'W06' && 'kind' in target) ctx.wet(target, ctx.rules.combat.status.wet);
  ctx.signal('splash', target);
}

function flight(ctx: CombatContext, shot: Shot<Launch>, graze?: number) {
  const step = shot.rules.speed / 60;
  const length = Math.min(step, shot.left);
  const cast = () =>
    sweepWater(ctx, shot, shot.dx, shot.dz, length, shot.rules.width, length / step, shot.grazed);
  let contact = cast();
  if (
    graze !== undefined &&
    !shot.returning &&
    !shot.grazed &&
    contact.target &&
    'kind' in contact.target
  ) {
    shot.grazed = contact.target;
    strike(ctx, shot, shot.grazed, graze, true, shot, 0.25);
    shot.mass *= 0.75;
    // Search the same sweep, not a second full tick, for a closely following hull.
    contact = cast();
  }
  shot.x = contact.end.x;
  shot.z = contact.end.z;
  shot.left -= contact.distance;
  if (shot.left < 1e-8) shot.left = 0;
  if (contact.blocked) ctx.signal('splash', shot);
  return contact;
}

function cut(ctx: CombatContext, shot: Shot<Capsule>) {
  const { width, speed, damage } = shot.rules;
  const jets = shot.jets!;
  for (const jet of jets) {
    if (!jet.left) continue;
    const step = Math.min(jet.left, speed / 60);
    const hit = sweepWater(ctx, jet, jet.dx, jet.dz, step, width, (step * 60) / speed);
    ctx.effect({
      source: shot.source,
      id: shot.start * 3 + (jet === jets[0] ? 1 : 2),
      shape: 'line',
      x: jet.x,
      z: jet.z,
      end: hit.end,
      radius: width,
      duration: 7,
      remaining: 7,
    });
    const other = jet === jets[0] ? jets[1] : jets[0];
    if (hit.target && hit.target !== other.hit) strike(ctx, shot, hit.target, damage, true, jet, 0.5);
    jet.hit = hit.target;
    jet.left = hit.blocked || hit.target ? 0 : jet.left - step;
    jet.x = hit.end.x;
    jet.z = hit.end.z;
  }
  return jets[0].left > 0 || jets[1].left > 0;
}

function crosscut(ctx: CombatContext, shot: Shot<Capsule>) {
  if (shot.jets) return cut(ctx, shot);
  const { timeout, width, jet } = shot.rules;
  if (!shot.released && ctx.tick - shot.start < timeout) {
    const { target, blocked } = flight(ctx, shot);
    if (target) strike(ctx, shot, target);
    if (target || blocked) return false;
  }
  const left = sweepWater(ctx, shot, shot.dz, -shot.dx, jet, width, 0);
  const right = sweepWater(ctx, shot, -shot.dz, shot.dx, jet, width, 0);
  const flanked = left.target && right.target && left.target !== right.target;
  const split = shot.released || !shot.left || ctx.tick - shot.start + 1 >= timeout || flanked;
  mark(ctx, shot, 'ring', shot, width, split ? 7 : 1);
  if (!split) {
    mark(ctx, shot, 'line', left.end, width / 3, 1, 1);
    mark(ctx, shot, 'line', right.end, width / 3, 1, 2);
    return true;
  }
  const { x, z, dx, dz } = shot;
  shot.jets = [
    { x, z, dx: dz, dz: -dx, left: jet },
    { x, z, dx: -dz, dz: dx, left: jet },
  ];
  return true;
}

function hoop(ctx: CombatContext, shot: Shot<Hoop>) {
  const { target, blocked } = flight(ctx, shot, shot.rules.graze);
  if (target) strike(ctx, shot, target);
  if (blocked || target) return false;
  if (!shot.left) {
    if (shot.returning) return false;
    const dx = ctx.player.x - shot.x,
      dz = ctx.player.z - shot.z;
    const distance = Math.hypot(dx, dz);
    if (!distance) return false;
    shot.dx = dx / distance;
    shot.dz = dz / distance;
    shot.left = shot.rules.returnRange;
    shot.grazed = undefined;
    shot.returning = true;
    ctx.signal('relay', shot);
  }
  const heading = { x: shot.x + shot.dx, z: shot.z + shot.dz };
  mark(ctx, shot, 'ring', heading, shot.rules.width, 1);
  if (shot.returning) mark(ctx, shot, 'disk', shot, shot.rules.width * 0.6, 1, 1);
  return true;
}

function rupture(ctx: CombatContext, shot: Shot<Bladder>) {
  const host = shot.host!;
  shot.x = host.x;
  shot.z = host.z;
  shot.wave = { depth: 0, hit: new Set() };
  ctx.signal('burst', host);
  if (host.hp > 0) {
    shot.wave.hit.add(host);
    strike(ctx, shot, host, shot.rules.burst, true, shot, 1 / shot.rules.limit);
  }
  return true;
}

function expand(ctx: CombatContext, shot: Shot<Bladder>) {
  const { radius, speed, limit, burst } = shot.rules;
  const wave = shot.wave!;
  const inner = wave.depth;
  wave.depth = Math.min(radius, inner + speed / 60);
  mark(ctx, shot, 'disk', shot, wave.depth, 2);
  while (wave.hit.size < limit) {
    let best: Enemy | undefined;
    let nearest = wave.depth;
    for (const unit of ctx.units) {
      if (unit.hp <= 0 || wave.hit.has(unit)) continue;
      const gap = Math.hypot(unit.x - shot.x, unit.z - shot.z);
      if (gap < inner || gap > nearest || (gap === nearest && best && best.id < unit.id)) continue;
      if (!ctx.visible(shot, unit) || ctx.clip(shot, unit) < gap - 1e-8) continue;
      nearest = gap;
      best = unit;
    }
    if (!best) break;
    wave.hit.add(best);
    strike(ctx, shot, best, burst, false, shot, 1 / limit);
  }
  return wave.depth < radius;
}

function charge(ctx: CombatContext, shot: Shot<Bladder>) {
  if (shot.wave) return expand(ctx, shot);
  if (!shot.host) {
    const { target, blocked } = flight(ctx, shot);
    if (!target) {
      if (blocked || !shot.left) return false;
      mark(ctx, shot, 'disk', shot, shot.rules.width, 1);
      return true;
    }
    if (!('kind' in target)) {
      strike(ctx, shot, target, shot.rules.damage + shot.rules.burst);
      mark(ctx, shot, 'disk', shot, shot.rules.width * 2, 8);
      return false;
    }
    shot.host = target;
    shot.expiry = ctx.tick + shot.rules.fuse;
    ctx.signal('latch', target);
    strike(ctx, shot, target);
  }
  if (shot.released || shot.host.hp <= 0 || ctx.tick >= shot.expiry) return rupture(ctx, shot);
  shot.x = shot.host.x;
  shot.z = shot.host.z;
  const progress = 1 - (shot.expiry - ctx.tick) / shot.rules.fuse;
  mark(ctx, shot, 'ring', shot, shot.rules.radius, 1);
  mark(ctx, shot, 'disk', shot, shot.rules.width + progress * 0.4, 1, 1);
  return true;
}

export const entries = {
  W04: {
    label: t('Crosscut', 'Поперечный рез'),
    description: t(
      'Hold for a direct hit. The capsule splits between two enemies or at range. Release early to cut across one flank.',
      'Удерживайте огонь для прямого удара. Между двумя врагами или в конце пути капсула бьёт в обе стороны. Отпустите раньше, чтобы задеть один фланг.',
    ),
    tuning: {
      ...launch(8, 54, 10.5, 15, 27),
      jet: knob(t('Side jet length', 'Длина боковой струи'), 'tiles', 2.5, 0.1, 10, 0.1),
      timeout: knob(t('Release window', 'Время до раскрытия'), 'ticks', 42, 1),
    },
    behavior: weapon<Capsule>('W04', (ctx): Capsule => ctx.rules.mechanic.W04, crosscut),
  },
  W05: {
    label: t('Return Main', 'Обратная магистраль'),
    description: t(
      'Graze the first bot and slam the next, or hit the first again on return. Strafe to bend the return path. Walls burst the hoop.',
      'Кольцо задевает первого бота и бьёт второго или возвращается и бьёт первого повторно. Шаг вбок меняет обратный путь. Стены гасят удар.',
    ),
    tuning: {
      ...launch(10, 60, 10, 40, 28),
      graze: knob(t('Graze damage', 'Урон по касательной'), 'HP', 10, 0, 120, 0.1),
      returnRange: knob(t('Return range', 'Обратный путь'), 'tiles', 10, 0.1, 20, 0.1),
    },
    behavior: weapon<Hoop>('W05', (ctx): Hoop => ctx.rules.mechanic.W05, hoop),
  },
  W06: {
    label: t('Cistern Charge', 'Водяной заряд'),
    description: t(
      'Strike and attach a charge. It soaks up to three bots on release, host destruction or timeout. Boss parts take both hits at once.',
      'Заряд наносит урон и прилипает. Отпустите огонь, чтобы окатить до трёх ботов. Заряд также лопнет по таймеру или при гибели носителя. Детали босса получают весь урон сразу.',
    ),
    tuning: {
      ...launch(10, 72, 10, 44, 14),
      burst: knob(t('Rupture damage', 'Урон при разрыве'), 'HP', 24, 0, 120, 0.1),
      fuse: knob(t('Fuse after attachment', 'Задержка после захвата'), 'ticks', 60, 1),
      radius: knob(t('Rupture radius', 'Радиус разрыва'), 'tiles', 1.5, 0.1, 10, 0.1),
      limit: knob(t('Target limit', 'Число целей'), 'bots', 3, 1, 12),
    },
    behavior: weapon<Bladder>('W06', (ctx): Bladder => ctx.rules.mechanic.W06, charge, rupture),
  },
} satisfies Family<Source>;
