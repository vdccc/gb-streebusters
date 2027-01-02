import { impulse, kickMech, projectileMass } from '../flight';
import { cellAt } from '../grid';
import { t } from '../i18n';
import { canal, rimDistance } from '../island';
import type { Enemy, Point } from '../model';
import { knob, type Family, type Mechanic } from './behavior';
import type { CombatContext, Device, Footprint, Status } from './contracts';
import type { Strip } from './intents';

type Kind = 'A06' | 'A07' | 'A08' | 'A09' | 'A10';
type Action = (ctx: CombatContext, actor: Enemy, age: number) => boolean;
type Start = (ctx: CombatContext, actor: Enemy, hit: number) => Action | undefined;

function position({ x, z }: Point) {
  return { x, z };
}
function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
function along(a: Point, b: Point, length: number) {
  const scale = length / (distance(a, b) || 1);
  return { x: a.x + (b.x - a.x) * scale, z: a.z + (b.z - a.z) * scale };
}
function reserve(
  ctx: CombatContext,
  actor: Enemy,
  kind: Kind,
  delay: number,
  strips: Strip[],
  duration = 1,
) {
  const strike = ctx.tick + delay;
  return ctx.reserve({ actorId: actor.id, kind, strike, end: strike + duration, strips });
}
function mark(
  ctx: CombatContext,
  actor: Enemy,
  source: Kind,
  ordinal: number,
  from: Point,
  end: Point,
  radius: number,
  duration: number,
) {
  const cue: Footprint = {
    id: actor.id * 1000 + ordinal,
    source,
    shape: from === end ? 'disk' : 'line',
    ...position(from),
    end: position(end),
    radius,
    duration,
    remaining: duration,
  };
  ctx.intent(cue);
  return cue;
}
function device(
  ctx: CombatContext,
  actor: Enemy,
  source: Kind,
  at: Point,
  radius: number,
  hp: number,
  remaining: number,
) {
  const part: Device = {
    id: actor.id * 1000 + 1,
    source,
    owner: actor.id,
    ...position(at),
    radius,
    hp,
    remaining,
  };
  ctx.devices.push(part);
  return part;
}

function attack(kind: Kind, start: Start) {
  return {
    create(): Mechanic {
      let run: Action | undefined;
      let started = 0,
        ready = 0,
        recovery = 0;
      let owner: Enemy | undefined;
      let status: Status | undefined;
      function stop(ctx: CombatContext) {
        run = undefined;
        ready = 0;
        if (!owner) return;
        for (const device of ctx.devices) {
          if (device.owner !== owner.id) continue;
          device.hp = 0;
          device.remaining = 0;
        }
        ctx.release(owner.id);
        if (!status) return;
        status.attacking = false;
        status.phase = 'recovery';
        status.remaining = 0;
      }
      return {
        intent(ctx, { actor }) {
          if (!actor) return;
          owner = actor;
          status = ctx.status(actor);
          if (actor.hp <= 0) {
            stop(ctx);
            return;
          }
          if (!run && ctx.tick >= ready) {
            status.attacking = false;
            status.phase = undefined;
            status.remaining = 0;
            const cfg = ctx.rules.mechanic[kind];
            if (actor.stun || distance(actor, ctx.player) > cfg.range) return;
            const damage = ctx.rules.enemy[kind].hit * (1 + ctx.game.pressure * 0.07);
            run = start(ctx, actor, damage);
            if (!run) return;
            started = ctx.tick;
            recovery = cfg.recovery;
            status.commitTick = started;
            actor.facing = Math.atan2(ctx.player.x - actor.x, ctx.player.z - actor.z);
            ctx.signal('clack', actor);
          }
          status.attacking = true;
          if (run) {
            if (!run(ctx, actor, ctx.tick - started)) return;
            ready = ctx.tick + recovery;
            run = undefined;
          }
          status.phase = 'recovery';
          status.remaining = ready - ctx.tick;
        },
        wreck(ctx, unit) {
          if (owner === unit) stop(ctx);
        },
        endWave(ctx) {
          stop(ctx);
        },
      };
    },
  };
}

const jack: Start = (ctx, actor, hit) => {
  const { delay, radius } = ctx.rules.mechanic.A06;
  const stop = position(ctx.player);
  if (
    !ctx.visible(actor, stop) ||
    !reserve(ctx, actor, 'A06', delay, [{ from: stop, to: stop, radius }])
  )
    return;
  const step = distance(actor, stop) / delay;
  const hull = ctx.rules.enemy.A06.radius;
  mark(ctx, actor, 'A06', 1, stop, stop, radius, delay);
  mark(ctx, actor, 'A06', 2, actor, stop, 0.12, delay);
  return (ctx, actor, age) => {
    const status = ctx.status(actor);
    status.phase = 'lid';
    status.remaining = delay - age;
    if (age) {
      const ratio = Math.min(1, step / (distance(actor, stop) || 1));
      ctx.move(actor, (stop.x - actor.x) * ratio, (stop.z - actor.z) * ratio, hull);
    }
    if (age < delay) return false;
    if (distance(actor, stop) <= hull && ctx.visible(actor, stop)) {
      ctx.signal('crash', stop);
      if (distance(ctx.player, stop) <= radius && ctx.visible(stop, ctx.player)) ctx.hurt(hit, 'A06');
    }
    return true;
  };
};

function gateSector(origin: Point, heading: number, reach: number) {
  const fan: Strip[] = [];
  for (let i = -4; i <= 4; i++) {
    const angle = heading + (i * Math.PI) / 16;
    const to = { x: origin.x + Math.sin(angle) * reach, z: origin.z + Math.cos(angle) * reach };
    fan.push({ from: origin, to, radius: reach * Math.sin(Math.PI / 32) });
  }
  return fan;
}

const tollgate: Start = (ctx, actor, hit) => {
  const { reach, delay, timeout, health } = ctx.rules.mechanic.A07;
  const origin = position(actor);
  const gap = distance(origin, ctx.player);
  if (gap < 0.5 || !ctx.visible(origin, ctx.player)) return;
  const dx = (ctx.player.x - origin.x) / gap,
    dz = (ctx.player.z - origin.z) / gap;
  const depth = Math.min(gap * 0.8, reach * 0.65);
  const edge = (side: number) => ({
    x: origin.x + depth * (dx - side * dz),
    z: origin.z + depth * (dz + side * dx),
  });
  const stripe = mark(ctx, actor, 'A07', 2, edge(-1), edge(1), 0.09, timeout);
  const hinge = device(
    ctx,
    actor,
    'A07',
    along(origin, ctx.player, 0.5),
    0.34,
    health,
    timeout + delay + 1,
  );
  const fan = gateSector(origin, Math.atan2(dx, dz), reach);
  const forward = (p: Point) => (p.x - origin.x) * dx + (p.z - origin.z) * dz;
  const cues = fan.map(({ from, to }, i) => {
    const length = ctx.clip(from, to);
    return mark(ctx, actor, 'A07', 3 + i, from, along(from, to, length), 0.055, timeout);
  });
  const lateral = (p: Point) => (p.z - origin.z) * dx - (p.x - origin.x) * dz;
  const inside = (p: Point) =>
    Math.abs(lateral(p)) <= forward(p) && distance(origin, p) <= reach && ctx.visible(origin, p);
  let last = gap,
    side = 0,
    swing = -1;
  return (ctx, actor, age) => {
    const status = ctx.status(actor);
    if (hinge.hp <= 0 || (swing < 0 && age >= timeout)) {
      ctx.release(actor.id);
      hinge.remaining = stripe.remaining = 0;
      for (const cue of cues) cue.remaining = 0;
      return true;
    }
    if (swing < 0) {
      status.phase = 'trip';
      status.remaining = timeout - age;
      const next = forward(ctx.player),
        across = lateral(ctx.player);
      const f = (depth - last) / (next - last);
      const crossed = f >= 0 && f <= 1 && Math.abs(side + f * (across - side)) <= depth;
      last = next;
      side = across;
      if (!crossed || !reserve(ctx, actor, 'A07', delay, fan)) return false;
      swing = age + delay;
      stripe.remaining = 0;
      for (const cue of cues) cue.duration = cue.remaining = delay;
      ctx.signal('latch', origin);
    }
    status.phase = 'swing';
    status.remaining = swing - age;
    if (age < swing) return false;
    hinge.remaining = 0;
    ctx.signal('ram', origin);
    if (inside(ctx.player)) ctx.hurt(hit, 'A07');
    for (const light of ctx.lights) if (inside(light)) ctx.hit(light, hit, 'A07');
    return true;
  };
};

// Solve |offset + v*t| = speed*t after the sighting delay, not just at launch.
function intercept(actor: Point, player: Point, v: Point, delay: number, speed: number) {
  const x = player.x - actor.x + (v.x * delay) / 60,
    z = player.z - actor.z + (v.z * delay) / 60;
  const a = speed * speed - v.x * v.x - v.z * v.z;
  const b = x * v.x + z * v.z;
  const c = x * x + z * z;
  const root = Math.sqrt(b * b + a * c);
  const flight = c / (root - b);
  if (!(flight > 0 && flight < 3)) return;
  return { x: actor.x + x + v.x * flight, z: actor.z + z + v.z * flight };
}

// Reflect the target across each possible grid plane. Only the tile under
// the specular contact needs inspecting; props, rail and freight never bank.
function bankPoint(ctx: CombatContext, origin: Point, target: Point, range: number) {
  let best: Point | undefined;
  for (const axis of ['x', 'z'] as const) {
    const other = axis === 'x' ? 'z' : 'x';
    const limit = origin[axis] + range;
    for (let face = Math.ceil(origin[axis] - range); face <= limit; face++) {
      const a = face - origin[axis],
        b = face - target[axis];
      if (a * b <= 0 || Math.abs(a + b) > range) continue;
      const length = Math.hypot(a + b, target[other] - origin[other]);
      if (length > range) continue;
      const point = position(origin);
      point[axis] = face + Math.sign(a) * 0.0001;
      point[other] += ((target[other] - origin[other]) * a) / (a + b);
      const tile = ctx.game.map.tiles[cellAt(point.x, point.z)];
      const { district } = ctx.game.map;
      if (!tile?.solid || tile.shotTransparent || rimDistance(tile, district) < 0) continue;
      if (district === 'europe' && canal(tile) === 'water') continue;
      point[axis] = face - Math.sign(a) * 0.0001;
      if (ctx.game.blocked(cellAt(point.x, point.z))) continue;
      if (
        ctx.clip(origin, point) + 1e-6 < distance(origin, point) ||
        ctx.clip(point, target) + 1e-6 < distance(point, target)
      )
        continue;
      best = point;
      range = length;
    }
  }
  return best;
}

function marksman(kind: 'A08' | 'A09'): Start {
  return (ctx, actor, hit) => {
    const { delay, speed, range } = ctx.rules.mechanic[kind];
    const origin = position(actor);
    const target =
      kind === 'A08'
        ? intercept(origin, ctx.player, ctx.player.glideVelocity, delay, speed)
        : position(ctx.player);
    if (!target) return;
    const bank = kind === 'A09' ? bankPoint(ctx, origin, target, range) : undefined;
    if (kind === 'A09' ? !bank : !ctx.visible(origin, target)) return;
    const legs: Strip[] = [{ from: origin, to: bank ?? target, radius: 0.18 }];
    if (bank) legs.push({ from: bank, to: target, radius: 0.18 });
    const length = legs.reduce((sum, leg) => sum + distance(leg.from, leg.to), 0);
    if (!reserve(ctx, actor, kind, delay, legs, Math.ceil((length * 60) / speed))) return;
    legs.forEach(({ from, to, radius }, i) => mark(ctx, actor, kind, i + 1, from, to, radius, delay));
    mark(ctx, actor, kind, 3, target, target, 0.35, delay);
    return (ctx, actor, age) => {
      const status = ctx.status(actor);
      status.phase = bank ? 'bank' : 'sight';
      status.remaining = delay - age;
      actor.facing = Math.atan2(legs[0].to.x - origin.x, legs[0].to.z - origin.z);
      if (age < delay) return false;
      ctx.shoot(actor, origin, target, hit, speed, bank);
      ctx.signal('volley', origin);
      return true;
    };
  };
}

const seed: Start = (ctx, actor, hit) => {
  const { delay, duration, radius, health, throwDistance } = ctx.rules.mechanic.A10;
  const gap = distance(actor, ctx.player);
  if (gap < 0.1) return;
  const stop = along(actor, ctx.player, Math.min(throwDistance, gap));
  if (ctx.game.blocked(cellAt(stop.x, stop.z)) || !ctx.visible(actor, stop)) return;
  for (const tap of ctx.game.map.taps) if (tap.active && distance(stop, tap) < radius + 2) return;
  const flight = Math.ceil(distance(actor, stop) * 12);
  const arm = Math.max(flight, delay);
  if (!reserve(ctx, actor, 'A10', arm, [{ from: stop, to: stop, radius }], duration)) return;
  const { speed, radius: hull } = ctx.rules.enemy.A10;
  const retreat = along(actor, ctx.player, -speed / 60);
  const dx = retreat.x - actor.x,
    dz = retreat.z - actor.z;
  const puck = device(ctx, actor, 'A10', actor, 0.32, health, arm + duration);
  let circle = mark(ctx, actor, 'A10', 2, stop, stop, radius, arm);
  const trail = mark(ctx, actor, 'A10', 3, actor, stop, 0.12, flight);
  const next = position(actor);
  const ux = (stop.x - actor.x) / flight;
  const uz = (stop.z - actor.z) / flight;
  return (ctx, actor, age) => {
    const status = ctx.status(actor);
    actor.facing = Math.atan2(dx, dz);
    if (puck.hp <= 0 || age >= arm + duration) {
      trail.remaining = 0;
      circle.remaining = 0;
      ctx.release(actor.id);
      return true;
    }
    if (age < flight) {
      next.x = puck.x + ux;
      next.z = puck.z + uz;
      if (
        ctx.game.blocked(cellAt(next.x, next.z)) ||
        ctx.clip(puck, next, puck.radius, true) < distance(puck, next)
      ) {
        trail.remaining = circle.remaining = puck.remaining = 0;
        ctx.release(actor.id);
        return true;
      }
      trail.x = puck.x = next.x;
      trail.z = puck.z = next.z;
    }
    if (age < arm) {
      status.phase = 'retreat';
      status.remaining = arm - age;
      ctx.move(actor, dx, dz, hull);
      return false;
    }
    if (age === arm) {
      ctx.signal('latch', puck);
      circle = mark(ctx, actor, 'A10', 4, stop, stop, radius, duration);
    }
    status.phase = 'armed';
    status.remaining = arm + duration - age;
    if (distance(puck, ctx.player) > radius || !ctx.visible(puck, ctx.player)) return false;
    ctx.hurt(hit, 'A10');
    const gap = distance(puck, ctx.player);
    const kick = impulse(projectileMass(1.5, 5), Math.hypot(ux, uz) * 60, 1);
    if (gap) kickMech(ctx.player, (ctx.player.x - puck.x) / gap, (ctx.player.z - puck.z) / gap, kick);
    ctx.signal('burst', puck);
    circle.remaining = 0;
    puck.remaining = 0;
    ctx.release(actor.id);
    return true;
  };
};

function timing(range: number, delay: number, recovery = 90) {
  return {
    range: knob(t('Acquisition range', 'Дальность обнаружения'), 'tiles', range, 1, 24, 0.5),
    delay: knob(t('Warning', 'Предупреждение'), 'ticks', delay, 1, 240),
    recovery: knob(t('Recovery', 'Восстановление'), 'ticks', recovery, 1, 360),
  };
}
const speed = knob(t('Bolt speed', 'Скорость снаряда'), 'tiles/s', 16, 4, 48, 0.5);
export const entries = {
  A06: {
    label: t('Manhole Jack', 'Подкопщик'),
    description: t(
      'The moving lid erupts at the circle. Walk past it, then fire during the pause.',
      'На месте круга выскочит бур. Пройди дальше и стреляй, пока он остывает.',
    ),
    tuning: {
      ...timing(6, 60, 72),
      radius: knob(t('Eruption radius', 'Радиус прорыва'), 'tiles', 1.2, 0.25, 3, 0.05),
    },
    behavior: attack('A06', jack),
  },
  A07: {
    label: t('Tollgate', 'Шлагбаум'),
    description: t(
      'Cross the stripe to trip the beam. Step back or break the hinge before it swings.',
      'Пересеки полосу и отступи до удара шлагбаума или разбей шарнир.',
    ),
    tuning: {
      ...timing(6, 48),
      reach: knob(t('Beam length', 'Длина стрелы'), 'tiles', 4, 1, 8, 0.5),
      timeout: knob(t('Trip window', 'Ожидание наезда'), 'ticks', 180, 1, 480),
      health: knob(t('Hinge strength', 'Прочность шарнира'), 'HP', 12, 1, 60),
    },
    behavior: attack('A07', tollgate),
  },
  A08: {
    label: t('Surveyor', 'Геодезист'),
    description: t(
      'The sights lead your movement. Brake or reverse to leave the target.',
      'Прицел берёт упреждение. Тормози или дай задний ход.',
    ),
    tuning: { ...timing(10, 42), speed },
    behavior: attack('A08', marksman('A08')),
  },
  A09: {
    label: t('Angle Grinder', 'Болгарка'),
    description: t(
      'The disk ricochets off one fixed wall. Step between the lines or use Counterjet.',
      'Диск один раз отскакивает от стены. Шагни между линиями или включи контрструю.',
    ),
    tuning: { ...timing(14, 60), speed },
    behavior: attack('A09', marksman('A09')),
  },
  A10: {
    label: t('Seed Drill', 'Сеялка'),
    description: t(
      'A retreating drill drops a toothed mine. Shoot it or stop chasing.',
      'Отступая, сеялка оставляет зубчатую мину. Сбей её струёй или прекрати погоню.',
    ),
    tuning: {
      ...timing(5, 54),
      duration: knob(t('Armed lifetime', 'Время действия мины'), 'ticks', 120, 1, 360),
      radius: knob(t('Trigger radius', 'Радиус срабатывания'), 'tiles', 0.7, 0.2, 2, 0.05),
      health: knob(t('Puck strength', 'Прочность мины'), 'HP', 6, 1, 60),
      throwDistance: knob(t('Drop distance', 'Дальность броска'), 'tiles', 1, 0.25, 3, 0.25),
    },
    behavior: attack('A10', seed),
  },
} satisfies Family<Kind>;
