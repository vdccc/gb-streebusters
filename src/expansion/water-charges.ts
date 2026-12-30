import { hullEntry } from '../grid';
import { t } from '../i18n';
import type { Enemy, Point } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Device, Footprint } from './contracts';
import type { Coupling } from './receiver';

type Target = Enemy | Coupling | Device;

type Source = 'W04' | 'W05' | 'W06';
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
type Bladder = Launch & { fuse: number; radius: number; limit: number };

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

interface Shot<R extends Launch> extends Point {
  source: Source;
  rules: R;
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
            for (let i = shots.length - 1; i >= 0; i--) {
              if (shots[i].host !== unit) continue;
              const [shot] = shots.splice(i, 1);
              destroyed(ctx, shot);
            }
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
) {
  ctx.hit(target, damage * (1 + 0.19 * ctx.game.levels.force), shot.source, 0, shot, direct);
  ctx.signal('splash', target);
}

// Probe a hair beyond the endpoint so a wall exactly there wins a tie with a hull.
function ray(
  ctx: CombatContext,
  shot: Shot<Launch>,
  dx: number,
  dz: number,
  length: number,
  motion: number,
  skip?: Enemy,
) {
  const probe = length + 1e-8;
  const end = { x: shot.x + dx * probe, z: shot.z + dz * probe };
  const wall = ctx.clip(shot, end, shot.rules.width, motion);
  let distance = wall;
  let target: Target | undefined;
  const consider = (unit: Target) => {
    if (unit === skip || unit.hp <= 0) return;
    const radius = ('kind' in unit ? ctx.rules.enemy[unit.kind].radius : unit.radius) + shot.rules.width;
    const entry = hullEntry(unit.x - shot.x, unit.z - shot.z, dx, dz, radius, length);
    if (entry > length || entry >= wall || entry > distance) return;
    if (entry === distance && target && target.id < unit.id) return;
    target = unit;
    distance = entry;
  };
  for (const unit of ctx.units) consider(unit);
  for (const device of ctx.devices) consider(device);
  const face = ctx.game.receiver?.active;
  if (face) consider(face);
  distance = Math.min(distance, length);
  end.x = shot.x + dx * distance;
  end.z = shot.z + dz * distance;
  return { target, distance, end, blocked: !target && wall <= length };
}

function flight(ctx: CombatContext, shot: Shot<Launch>, graze?: number) {
  const step = shot.rules.speed / 60;
  const length = Math.min(step, shot.left);
  const cast = () => ray(ctx, shot, shot.dx, shot.dz, length, length / step, shot.grazed);
  let contact = cast();
  if (
    graze !== undefined &&
    !shot.returning &&
    !shot.grazed &&
    contact.target &&
    'kind' in contact.target
  ) {
    shot.grazed = contact.target;
    strike(ctx, shot, shot.grazed, graze);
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

function crosscut(ctx: CombatContext, shot: Shot<Capsule>) {
  const { timeout, width, jet } = shot.rules;
  if (!shot.released && ctx.tick - shot.start < timeout) {
    const { target, blocked } = flight(ctx, shot);
    if (target) strike(ctx, shot, target);
    if (target || blocked) return false;
  }
  const split = shot.released || !shot.left || ctx.tick - shot.start + 1 >= timeout;
  if (!split) mark(ctx, shot, 'ring', shot, width, 1);
  const length = split ? jet : Math.min(jet, 0.5);
  for (const sign of [-1, 1]) {
    const side = ray(ctx, shot, -sign * shot.dz, sign * shot.dx, length, 0);
    mark(ctx, shot, 'line', side.end, width, split ? 7 : 1, sign < 0 ? 1 : 2);
    if (split && side.target) strike(ctx, shot, side.target);
  }
  return !split;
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
  mark(ctx, shot, 'ring', { x: shot.x + shot.dx, z: shot.z + shot.dz }, shot.rules.width, 1);
  return true;
}

function rupture(ctx: CombatContext, shot: Shot<Bladder>) {
  const { radius, limit, damage } = shot.rules;
  const host = shot.host!;
  shot.x = host.x;
  shot.z = host.z;
  mark(ctx, shot, 'disk', host, radius, 8);
  ctx.signal('burst', host);
  const distance = (u: Enemy) => Math.hypot(u.x - host.x, u.z - host.z);
  const victims = ctx.units.filter((u) => u.hp > 0 && distance(u) <= radius && ctx.visible(host, u));
  victims.sort((a, b) => distance(a) - distance(b) || a.id - b.id);
  for (let i = 0; i < Math.min(limit, victims.length); i++) {
    strike(ctx, shot, victims[i], damage, victims[i] === host);
  }
  return false;
}

function charge(ctx: CombatContext, shot: Shot<Bladder>) {
  if (!shot.host) {
    const { target, blocked } = flight(ctx, shot);
    if (!target) {
      if (blocked || !shot.left) return false;
      mark(ctx, shot, 'disk', shot, shot.rules.width, 1);
      return true;
    }
    if (!('kind' in target)) {
      strike(ctx, shot, target);
      return false;
    }
    shot.host = target;
    shot.expiry = ctx.tick + shot.rules.fuse;
    ctx.signal('latch', target);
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
      'Release between rows for two side jets. An early hit spends the capsule.',
      'Отпустите огонь между рядами, чтобы ударить в обе стороны. При столкновении капсула лопнет.',
    ),
    tuning: {
      ...launch(11, 54, 7, 10, 18),
      jet: knob(t('Side jet length', 'Длина боковой струи'), 'tiles', 2, 0.1, 10, 0.1),
      timeout: knob(t('Release window', 'Время до раскрытия'), 'ticks', 42, 1),
    },
    behavior: weapon<Capsule>('W04', (ctx): Capsule => ctx.rules.mechanic.W04, crosscut),
  },
  W05: {
    label: t('Return Main', 'Обратная магистраль'),
    description: t(
      'Graze one bot, then slam the second or return toward your position at the turn. Walls burst the hoop.',
      'Кольцо задевает первого бота и бьёт второго. Если второго нет, оно летит к вашей позиции в момент разворота. Стены гасят удар.',
    ),
    tuning: {
      ...launch(12, 60, 8, 44, 18),
      graze: knob(t('Graze damage', 'Урон по касательной'), 'HP', 6, 0, 120, 0.1),
      returnRange: knob(t('Return range', 'Обратный путь'), 'tiles', 8, 0.1, 20, 0.1),
    },
    behavior: weapon<Hoop>('W05', (ctx): Hoop => ctx.rules.mechanic.W05, hoop),
  },
  W06: {
    label: t('Cistern Charge', 'Водяной заряд'),
    description: t(
      'Attach to a leader. Release to soak nearby bots, or wait for the fuse or its destruction.',
      'Закрепите заряд на ведущем боте. Отпустите огонь, чтобы намочить соседей, или дождитесь таймера либо гибели носителя.',
    ),
    tuning: {
      ...launch(13, 72, 5, 44, 6),
      fuse: knob(t('Fuse after attachment', 'Задержка после захвата'), 'ticks', 60, 1),
      radius: knob(t('Rupture radius', 'Радиус разрыва'), 'tiles', 1.5, 0.1, 10, 0.1),
      limit: knob(t('Target limit', 'Число целей'), 'bots', 3, 1, 12),
    },
    behavior: weapon<Bladder>('W06', (ctx): Bladder => ctx.rules.mechanic.W06, charge, rupture),
  },
} satisfies Family<Source>;
